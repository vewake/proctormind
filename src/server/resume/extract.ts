import "server-only";
import { HttpError, badRequest } from "../http";
import { assertSafeDocx, assertSafePdf } from "./guard";
import { cleanText, letterCount } from "./text";

/**
 * Uploaded file → plain text (PDF via unpdf, DOCX via mammoth, TXT/MD as UTF-8) or an image data
 * URL for vision parsing. Throws HttpError with a user-facing message on anything unusable.
 */

export const MAX_RESUME_BYTES = 5 * 1024 * 1024;
/** Images go to the vision model as a base64 data URL (~4/3 of this). */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_DATA_URL_CHARS = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 64;
const MAX_TEXT_CHARS = 60_000;
/** A resume is a few pages; anything longer is refused before pdf.js walks it. */
const MAX_PDF_PAGES = 20;
const PDF_TIMEOUT_MS = 20_000;
/** below this many letters an extraction is treated as "no text" (scanned PDF, empty doc) */
const MIN_LETTERS = 80;

export type ResumeFileKind = "pdf" | "docx" | "text" | "image";

export type ExtractedResume =
  | { kind: "pdf" | "docx" | "text"; fileName: string; text: string }
  | { kind: "image"; fileName: string; imageDataUrl: string; mime: string };

const IMAGE_MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

function sniff(bytes: Uint8Array, fileName: string, mime: string): ResumeFileKind | "doc" | null {
  const b = (i: number) => bytes[i] ?? -1;
  if (b(0) === 0x25 && b(1) === 0x50 && b(2) === 0x44 && b(3) === 0x46) return "pdf"; // %PDF
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return "image"; // PNG
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return "image"; // JPEG
  if (b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45) return "image"; // RIFF….WEBP
  if (b(0) === 0xd0 && b(1) === 0xcf && b(2) === 0x11 && b(3) === 0xe0) return "doc"; // legacy OLE .doc
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  if (b(0) === 0x50 && b(1) === 0x4b) return ext === "docx" || mime.includes("wordprocessingml") ? "docx" : null; // zip
  if (["txt", "md", "markdown", "text"].includes(ext) || mime.startsWith("text/")) return "text";
  return null;
}

function imageMime(bytes: Uint8Array, fileName: string): string {
  if (bytes[0] === 0x89) return "image/png";
  if (bytes[0] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x52) return "image/webp";
  return IMAGE_MIME[fileName.toLowerCase().split(".").pop() ?? ""] ?? "image/png";
}

/**
 * pdf.js options for untrusted files. pdf.js ≥ 4.2.67 (unpdf 1.8.1 bundles 6.1.200) no longer compiles fonts
 * with eval (CVE-2024-4367) and has dropped `isEvalSupported`; it is still passed (a no-op there) so an old
 * pdf.js swapped in later stays safe. No font loading, no system fonts, no XFA forms.
 */
const PDF_OPTIONS = {
  isEvalSupported: false,
  disableFontFace: true,
  useSystemFonts: false,
  enableXfa: false,
  isOffscreenCanvasSupported: false,
  stopAtErrors: false,
} as const;

function timeout<T>(ms: number, work: Promise<T>, onTimeout: () => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        onTimeout();
        reject(new HttpError(422, "This PDF took too long to read. Export it again as a normal text PDF, or upload a DOCX."));
      }, ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

async function pdfText(bytes: Uint8Array): Promise<string> {
  await assertSafePdf(bytes);
  const { extractText, getDocumentProxy } = await import("unpdf");
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    // copy: pdf.js may transfer (detach) the buffer it is given
    pdf = await timeout(PDF_TIMEOUT_MS, getDocumentProxy(bytes.slice(), PDF_OPTIONS as Parameters<typeof getDocumentProxy>[1]), () => undefined);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(422, "We couldn't open this PDF. It may be damaged or password-protected — try exporting it again.");
  }
  try {
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new HttpError(422, `This PDF has ${pdf.numPages} pages. Upload your resume on its own (at most ${MAX_PDF_PAGES} pages).`);
    }
    const { text } = await timeout(PDF_TIMEOUT_MS, extractText(pdf, { mergePages: true }), () => void pdf.loadingTask.destroy());
    return text;
  } finally {
    // caller-owned proxies are never destroyed by unpdf: free the document (and its worker state) here
    await pdf.loadingTask.destroy().catch(() => undefined);
  }
}

async function docxText(bytes: Uint8Array): Promise<string> {
  await assertSafeDocx(bytes);
  const mammoth = await import("mammoth");
  try {
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
    return value.slice(0, MAX_TEXT_CHARS * 4);
  } catch {
    throw new HttpError(422, "We couldn't read this Word document. Try saving it again as .docx or exporting a PDF.");
  }
}

function decodeText(bytes: Uint8Array): string {
  // UTF-16 BOMs (Windows Notepad), else UTF-8
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  return new TextDecoder("utf-8").decode(bytes);
}

/** Read and validate an uploaded resume. */
export async function extractText(file: File): Promise<ExtractedResume> {
  const fileName = (file.name || "resume").slice(0, 200);
  if (file.size === 0) throw badRequest("That file is empty.");
  if (file.size > MAX_RESUME_BYTES) throw new HttpError(413, "That file is larger than 5 MB. Please upload a smaller file.");

  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniff(bytes, fileName, file.type || "");
  if (kind === "doc") {
    throw new HttpError(415, "Legacy .doc files aren't supported. Save it as .docx or export a PDF, then upload again.");
  }
  if (!kind) {
    throw new HttpError(415, "Unsupported file type. Upload a PDF, DOCX, TXT or Markdown file, or a PNG/JPG/WebP image.");
  }

  if (kind === "image") {
    if (bytes.byteLength > MAX_IMAGE_BYTES) {
      throw new HttpError(413, "That image is larger than 5 MB. Take a screenshot or compress the photo, then try again.");
    }
    const mime = imageMime(bytes, fileName);
    const imageDataUrl = `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
    if (imageDataUrl.length > MAX_IMAGE_DATA_URL_CHARS) throw new HttpError(413, "That image is too large.");
    return { kind: "image", fileName, imageDataUrl, mime };
  }

  const raw = kind === "pdf" ? await pdfText(bytes) : kind === "docx" ? await docxText(bytes) : decodeText(bytes);
  const text = cleanText(raw).slice(0, MAX_TEXT_CHARS);
  if (letterCount(text) < MIN_LETTERS) {
    throw new HttpError(
      422,
      kind === "pdf"
        ? "This PDF has no selectable text — it looks scanned. Export your resume as a text-based PDF or DOCX, or upload a clear photo or screenshot (PNG/JPG) instead."
        : "We couldn't find any text in this file. Check that it's your resume, or try a PDF or DOCX export.",
    );
  }
  return { kind, fileName, text };
}
