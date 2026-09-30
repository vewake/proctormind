import "server-only";
import { promisify } from "node:util";
import zlib from "node:zlib";
import { HttpError } from "../http";

/**
 * Decompression-bomb guards for uploaded documents, run BEFORE the real parsers (mammoth / pdf.js) see the
 * bytes. Both parsers inflate everything they are given in-process with no output limit, so a 5 MB upload
 * could otherwise expand to gigabytes. Here every compressed part is inflated with zlib's
 * `maxOutputLength` against a shared budget — the real sizes are measured, not the (forgeable) headers.
 * Inflation runs on the libuv pool, so the event loop stays free.
 */

const inflateRaw = promisify(zlib.inflateRaw) as (buf: Uint8Array, opts: zlib.ZlibOptions) => Promise<Buffer>;
const inflate = promisify(zlib.inflate) as (buf: Uint8Array, opts: zlib.ZlibOptions) => Promise<Buffer>;

/** Everything a DOCX may expand to (XML + media). Real resumes are a few MB. */
export const MAX_DOCX_INFLATED = 48 * 1024 * 1024;
const MAX_DOCX_ENTRIES = 2000;
/** Non-image streams of a PDF (content streams, fonts, object streams). */
export const MAX_PDF_INFLATED = 96 * 1024 * 1024;
const MAX_PDF_STREAMS = 20_000;

const tooBig = () =>
  new HttpError(422, "This file expands to far more data than a resume should. Export it again as a normal PDF or DOCX.");
const unreadable = () =>
  new HttpError(422, "We couldn't read this Word document. Try saving it again as .docx or exporting a PDF.");

function isOutputLimit(err: unknown): boolean {
  return err instanceof RangeError || (err as { code?: string })?.code === "ERR_BUFFER_TOO_LARGE";
}

// ───────────────────────────── DOCX (zip) ─────────────────────────────

/**
 * Walk the zip central directory the way JSZip (mammoth's unzipper) does — entry → local header → data of
 * `compressedSize` bytes — and inflate every entry against the budget. Throws 422 on a bomb, an encrypted
 * or ZIP64 archive, or an unknown compression method (none of which a real .docx uses).
 */
export async function assertSafeDocx(bytes: Uint8Array): Promise<void> {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // End of central directory: last "PK\x05\x06" within the final 64 KB + 22 bytes.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw unreadable();
  const entries = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  let at = buf.readUInt32LE(eocd + 16);
  if (entries === 0xffff || cdSize === 0xffffffff || at === 0xffffffff) throw unreadable(); // ZIP64
  if (entries > MAX_DOCX_ENTRIES) throw tooBig();
  if (at + cdSize > buf.length) throw unreadable();

  let budget = MAX_DOCX_INFLATED;
  for (let n = 0; n < entries; n++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) throw unreadable();
    const flags = buf.readUInt16LE(at + 8);
    const method = buf.readUInt16LE(at + 10);
    const compressed = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    at += 46 + nameLen + extraLen + commentLen;

    if (flags & 0x1) throw unreadable(); // encrypted entry
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw unreadable();
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    if (start + compressed > buf.length) throw unreadable();
    const data = buf.subarray(start, start + compressed);

    if (method === 0) {
      budget -= data.length;
    } else if (method === 8) {
      let out: Buffer;
      try {
        out = await inflateRaw(data, { maxOutputLength: Math.max(1, budget + 1) });
      } catch (err) {
        if (isOutputLimit(err)) throw tooBig();
        throw unreadable();
      }
      budget -= out.length;
    } else {
      throw unreadable();
    }
    if (budget < 0) throw tooBig();
  }
}

// ───────────────────────────── PDF ─────────────────────────────

/** zlib stream header check (CMF/FLG): deflate, window ≤ 32 KB, checksum ok. */
function looksZlib(data: Buffer): boolean {
  if (data.length < 2) return false;
  const cmf = data[0];
  const flg = data[1];
  return (cmf & 0x0f) === 8 && cmf >> 4 <= 7 && ((cmf << 8) | flg) % 31 === 0;
}

/**
 * Inflate every FlateDecode-looking stream of the PDF (except images, which text extraction never decodes)
 * against a budget. pdf.js has no output cap of its own. Encrypted PDFs can't be pre-checked (their streams
 * are ciphertext); they are still bounded by the page cap and the parse timeout in extract.ts.
 */
export async function assertSafePdf(bytes: Uint8Array): Promise<void> {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let budget = MAX_PDF_INFLATED;
  let pos = 0;
  let streams = 0;
  for (;;) {
    const kw = buf.indexOf("stream", pos, "latin1");
    if (kw < 0) break;
    // "endstream" contains "stream": skip it
    if (kw >= 3 && buf.toString("latin1", kw - 3, kw) === "end") {
      pos = kw + 6;
      continue;
    }
    let start = kw + 6;
    if (buf[start] === 0x0d) start++;
    if (buf[start] === 0x0a) start++;
    const end = buf.indexOf("endstream", start, "latin1");
    if (end < 0) break;
    pos = end + 9;
    if (++streams > MAX_PDF_STREAMS) throw tooBig();

    const dict = buf.toString("latin1", Math.max(0, kw - 2048), kw);
    const lastDict = dict.slice(dict.lastIndexOf("obj") + 1);
    if (/\/Subtype\s*\/Image/.test(lastDict)) continue;
    const data = buf.subarray(start, end);
    if (!looksZlib(data)) continue;
    let out: Buffer;
    try {
      out = await inflate(data, { maxOutputLength: Math.max(1, budget + 1), finishFlush: zlib.constants.Z_SYNC_FLUSH });
    } catch (err) {
      if (isOutputLimit(err)) throw tooBig();
      continue; // corrupt stream: pdf.js stops at the same point
    }
    budget -= out.length;
    if (budget < 0) throw tooBig();
  }
}
