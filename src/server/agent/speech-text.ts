import "server-only";

/**
 * Streaming sanitizer for Mira's replies: strips markdown (bold, headings, backticks, bullets), a leading
 * "Mira:" label and wrapping quotes, flattens newlines, and enforces a soft word cap (cuts at the next
 * sentence end once exceeded, hard-stops 25 words later). The text stays in natural written form — digits,
 * "O(n log n)", "10^5", "n * m" — because it is also the caption/transcript; the client's TTS path
 * normalises it for speech. Works delta-by-delta so the first words still go out immediately.
 */
export class SpeechTextFilter {
  private prefix = "";
  private prefixDone = false;
  private startedWithQuote = false;
  /** a trailing quote is held back: it may be the closing half of a wrapping pair */
  private heldQuote = false;
  private words = 0;
  done = false;
  text = "";

  constructor(private readonly softCap: number) {}

  /** cleaned text to emit for this delta ("" = nothing yet) */
  push(delta: string): string {
    if (this.done) return "";
    if (this.prefixDone) return this.emit(delta);
    this.prefix += delta;
    // hold the first few characters to recognise a "Mira:" label or an opening quote
    if (this.prefix.length < 24 && !/[.?!]/.test(this.prefix)) return "";
    return this.emit(this.takePrefix());
  }

  /** flush what's held back at the end of the stream */
  end(): string {
    if (this.done) return "";
    let out = this.prefixDone ? "" : this.emit(this.takePrefix());
    if (this.heldQuote && !this.startedWithQuote && !this.done) {
      this.heldQuote = false;
      out += this.append('"');
    }
    this.done = true;
    return out;
  }

  private takePrefix(): string {
    this.prefixDone = true;
    let s = this.prefix
      .replace(/^\s*[*_]*(?:mira|interviewer|assistant)[*_]*\s*:\s*/i, "")
      // stock openers the persona forbids ("Great question —", "Excellent!")
      .replace(/^\s*(?:(?:great|good|excellent|awesome|nice|fantastic) (?:question|point|catch)|excellent|absolutely|awesome)\s*[,.!—–-]*\s*/i, "");
    if (s && /^[a-z]/.test(s) && s !== this.prefix) s = s[0].toUpperCase() + s.slice(1);
    const q = s.match(/^\s*["“]/);
    if (q) {
      this.startedWithQuote = true;
      s = s.slice(q[0].length);
    }
    return s;
  }

  private emit(raw: string): string {
    let s = (this.heldQuote ? '"' : "") + raw;
    this.heldQuote = false;
    if (/["”]\s*$/.test(s)) {
      this.heldQuote = true;
      s = s.replace(/["”]\s*$/, "");
    }
    s = s
      .replace(/\*\*|__|`/g, "")
      // single-asterisk emphasis ("*really*"), not multiplication ("n * m", "n*m")
      .replace(/(^|[\s(“"'])\*(?=[A-Za-z0-9])/g, "$1")
      .replace(/([A-Za-z0-9.,!?;:])\*(?=$|[\s)”"'.,!?;:])/g, "$1")
      // headings ("## Approach") — not "C#" or "#1"
      .replace(/(^|\n)[ \t]*#{1,6}[ \t]+/g, "$1")
      .replace(/\s*\n+\s*(?:[-•*]\s+|\d+[.)]\s+)?/g, " ")
      .replace(/[ \t]{2,}/g, " ");
    if (this.text.length === 0 || /\s$/.test(this.text)) s = s.replace(/^\s+/, "");
    if (!s) return "";

    const count = wordCount(s);
    if (this.words + count > this.softCap) {
      // over the cap: end at the first sentence boundary in this delta, if any
      const m = s.match(/^[\s\S]*?[.?!…](?=\s|$)/);
      if (m) {
        this.done = true;
        return this.append(m[0]);
      }
      if (this.words + count > this.softCap + 25) {
        this.done = true;
        return this.append(s.replace(/\s*\S*$/, "") + "…");
      }
    }
    return this.append(s);
  }

  private append(s: string): string {
    this.words += wordCount(s);
    this.text += s;
    return s;
  }
}

function wordCount(s: string): number {
  return (s.match(/\S+/g) ?? []).length;
}

export type ReplyMarker = "ADVANCE" | "CONFIRM" | "OFFER_NEXT";
const MARKER_RE = /(?:<{1,2}|\[)\s*(ADVANCE|CONFIRM|OFFER[_ ]?NEXT)\s*(?:>{1,2}|\])/gi;
const MARKER_FORMS = ["ADVANCE", "CONFIRM", "OFFER_NEXT", "OFFERNEXT"].flatMap((m) => [`<<${m}>>`, `<${m}>`, `[${m}]`]);

/**
 * Strips the interviewer's control markers from the streamed reply: <<ADVANCE>> (this question is done →
 * move on), <<CONFIRM>> (she asked "skip this one?" / "end the interview?"), <<OFFER_NEXT>> (she asked
 * "ready for the next one?"). A possible partial marker at the end of a delta ("<<ADV") is held back until
 * it resolves, so markers never reach captions or TTS. `found` lists the markers the model used. A marker
 * cut off by the token limit is dropped, and does NOT count.
 */
export class MarkerStripper {
  private buf = "";
  readonly found = new Set<ReplyMarker>();

  push(delta: string): string {
    this.buf += delta;
    this.buf = this.buf.replace(MARKER_RE, (_m, name: string) => {
      const n = name.toUpperCase().replace(/[_ ]/g, "");
      this.found.add(n === "OFFERNEXT" ? "OFFER_NEXT" : (n as ReplyMarker));
      return "";
    });
    const hold = this.partialStart();
    const out = hold < 0 ? this.buf : this.buf.slice(0, hold);
    this.buf = hold < 0 ? "" : this.buf.slice(hold);
    return out;
  }

  end(): string {
    const hold = this.partialStart();
    const rest = hold < 0 ? this.buf : this.buf.slice(0, hold);
    this.buf = "";
    return rest;
  }

  /** index where a still-possible marker prefix begins (-1 = none) */
  private partialStart(): number {
    const from = Math.max(0, this.buf.length - 16);
    for (let i = from; i < this.buf.length; i++) {
      const c = this.buf[i];
      if (c !== "<" && c !== "[") continue;
      const tail = this.buf.slice(i).replace(/\s+/g, "").toUpperCase();
      if (MARKER_FORMS.some((m) => m.startsWith(tail))) return i;
    }
    return -1;
  }
}

// ───────────────────────────── "let's move on" without moving on ─────────────────────────────

/** a sentence that SAYS Mira is moving on / wrapping up (questions like "Ready for the next one?" don't count) */
const MOVE_CLAIM = [
  /\b(?:move|moving|go|going|head|heading|jump|jumping|switch|switching|skip|skipping|get|getting)\s+(?:on\s+|ahead\s+|over\s+|straight\s+)?(?:to|onto)\s+(?:the\s+|your\s+)?next\b/i,
  /\bon\s+to\s+the\s+next\b/i,
  /\b(?:let'?s|we'?ll|i'?ll|we\s+can|time\s+to)\s+move\s+on\b/i,
  /\bmoving\s+on\b/i,
  /\bhere'?s\s+the\s+next\s+(?:one|question|problem)\b/i,
  /\bleave\s+(?:it|this|that)(?:\s+one)?\s+there\b/i,
  /\b(?:skipping|we'?ll\s+skip|i'?ll\s+skip)\s+(?:this|that|it)\b/i,
  /\b(?:let'?s|we'?ll|i'?ll)\s+(?:wrap(?:\s+it)?\s+up|stop\s+(?:here|there)|end\s+(?:it\s+)?(?:here|there|the\s+(?:interview|session)))\b/i,
];
/** words that may start such a claim — a sentence containing one is held until it's complete */
const SUSPECT = /\b(?:let'?s|let\s+us|we'?ll|i'?ll|we\s+can|move|moving|go|going|head|heading|jump|switch|skip|skipping|next|onto|wrap|stop|end|leave|here'?s)\b/i;
const SENTENCE_END = /[.?!…]+["”')\]]?(?=\s)/;

export function isMoveClaim(sentence: string): boolean {
  const s = sentence.trim();
  return !/\?["”')\]]?$/.test(s) && MOVE_CLAIM.some((re) => re.test(s));
}

/**
 * Holds back sentences in which Mira says she's moving on ("Let's move to the next one.") until the end of
 * the reply, when turn.ts knows whether the room really moves on. If it doesn't (the model forgot the
 * marker, or the policy refused), the claim is dropped so she never announces a transition that doesn't
 * happen. Other sentences stream through; a sentence is only held from the first word that could start a
 * claim, so first-audio latency is unchanged for ordinary replies.
 */
export class MoveClaimFilter {
  /** everything pushed (markers already stripped) — what Mira would say if nothing were dropped */
  full = "";
  /** a claim sentence was dropped at end() */
  dropped = false;
  /** everything that went out */
  shown = "";
  /** text of the current sentence that is not yet emitted */
  private pending = "";
  /** the current sentence has already started going out */
  private sentenceStarted = false;
  /** the first claim sentence (and everything after it), waiting for end() */
  private claim = "";
  private after = "";
  private claimStartedSentence = false;
  private holding = false;

  constructor(private readonly enabled: boolean) {}

  push(delta: string): string {
    const out = this.take(delta);
    this.shown += out;
    return out;
  }

  /** flush at the end of the reply; `allowClaim` = the room really moves on / ends */
  end(allowClaim: boolean): string {
    const out = this.finish(allowClaim);
    this.shown += out;
    return out;
  }

  private take(delta: string): string {
    this.full += delta;
    if (!this.enabled) return delta;
    if (this.holding) {
      this.after += delta;
      return "";
    }
    this.pending += delta;
    let out = "";
    for (;;) {
      const m = SENTENCE_END.exec(this.pending);
      if (!m) break;
      const end = m.index + m[0].length;
      const piece = this.pending.slice(0, end);
      this.pending = this.pending.slice(end);
      if (isMoveClaim(piece)) {
        this.holding = true;
        this.claim = piece;
        this.claimStartedSentence = this.sentenceStarted;
        this.after = this.pending;
        this.pending = "";
        this.sentenceStarted = false;
        return out;
      }
      out += piece;
      this.sentenceStarted = false;
    }
    // the unfinished sentence: stream it unless it might turn into a claim; keep a trailing partial word and
    // clause punctuation back (", " before "let's move on" must be droppable)
    if (this.pending && !SUSPECT.test(this.pending)) {
      const keep = this.pending.match(/(?:[,;:—–-]\s*)?\S*$/)?.[0] ?? "";
      const send = this.pending.slice(0, this.pending.length - keep.length);
      if (send) {
        out += send;
        this.pending = keep;
        this.sentenceStarted = true;
      }
    }
    return out;
  }

  private finish(allowClaim: boolean): string {
    if (!this.enabled) return "";
    if (this.holding) {
      if (allowClaim) return this.claim + this.after;
      this.dropped = true;
      // close a sentence whose first half already went out ("Good, that covers it" + ".")
      return (this.claimStartedSentence ? "." : "") + (this.after.trim() ? ` ${this.after.trimStart()}` : "");
    }
    const rest = this.pending;
    this.pending = "";
    if (rest.trim() && isMoveClaim(rest) && !allowClaim) {
      this.dropped = true;
      return this.sentenceStarted ? "." : "";
    }
    return rest;
  }
}

// ───────────────────────────── internal notes leaking into the reply ─────────────────────────────

/** words that carry no information on their own — an n-gram needs a few others to count as a leak */
const FILLER = new Set(
  "the and for with that this you your are was were its from into each then than when what which how can not but all any one two use uses using their they them have has had will would should could there here about over only also just more most some such very both same other like way it's is be of to in on at by or an as if so do we our".split(
    " ",
  ),
);

function normWord(raw: string): string {
  return raw.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

/**
 * Output guard for timed sessions: cuts the reply when it starts reproducing the INTERNAL notes (optimal
 * approach, rubric key points, later hints) — e.g. after a prompt-injection attempt — and ends it with a neutral
 * line instead. A leak is any run of `n` consecutive words (case and punctuation ignored) that also appears in
 * a secret and has at least 3 informative words. Words that could still grow into such a run are held back
 * (a few at most), so the leaked phrase never reaches captions or TTS; everything else streams through as is.
 */
export class SecretGuard {
  private readonly grams = new Set<string>();
  private readonly prefixes = new Set<string>();
  /** the last `n` normalized words of the reply */
  private window: string[] = [];
  /** complete tokens (word + trailing whitespace) not yet released */
  private held: { raw: string; norm: string }[] = [];
  private partial = "";
  private emitted = "";
  /** false → pass-through (e.g. the scripted interviewer, which never sees the notes verbatim) */
  enabled: boolean;
  tripped = false;

  constructor(
    secrets: string[],
    private readonly neutral: string,
    private readonly n = 6,
  ) {
    for (const secret of secrets) {
      const words = secret.split(/\s+/).map(normWord).filter(Boolean);
      for (let i = 0; i + n <= words.length; i++) {
        const gram = words.slice(i, i + n);
        if (gram.filter((w) => w.length >= 3 && !FILLER.has(w)).length < 3) continue;
        this.grams.add(gram.join(" "));
        for (let k = 1; k < n; k++) this.prefixes.add(gram.slice(0, k).join(" "));
      }
    }
    this.enabled = this.grams.size > 0;
  }

  push(delta: string): string {
    if (this.tripped) return "";
    if (!this.enabled) return delta;
    const buf = this.partial + delta;
    const complete = buf.match(/^[\s\S]*\s/)?.[0] ?? "";
    this.partial = buf.slice(complete.length);
    let out = "";
    for (const tok of complete.match(/\s*\S+\s+|\s+/g) ?? []) {
      out += this.token(tok);
      if (this.tripped) break;
    }
    return this.out(out);
  }

  end(): string {
    if (this.tripped || !this.enabled) return "";
    let out = this.partial ? this.token(this.partial) : "";
    this.partial = "";
    if (!this.tripped) out += this.release(0);
    return this.out(out);
  }

  private out(s: string): string {
    this.emitted += s;
    return s;
  }

  private token(tok: string): string {
    const norm = normWord(tok);
    if (!norm) {
      if (this.held.length) {
        this.held.push({ raw: tok, norm: "" });
        return "";
      }
      return tok;
    }
    this.window.push(norm);
    if (this.window.length > this.n) this.window.shift();
    this.held.push({ raw: tok, norm });
    if (this.window.length === this.n && this.grams.has(this.window.join(" "))) return this.trip();
    let keep = 0;
    for (let k = Math.min(this.n - 1, this.window.length); k >= 1; k--) {
      if (this.prefixes.has(this.window.slice(-k).join(" "))) {
        keep = k;
        break;
      }
    }
    return this.release(keep);
  }

  /** release held tokens until only the last `keep` words remain held */
  private release(keep: number): string {
    let words = this.held.filter((h) => h.norm).length;
    let out = "";
    while (this.held.length > 0) {
      const h = this.held[0];
      if (h.norm && words <= keep) break;
      this.held.shift();
      if (h.norm) words--;
      out += h.raw;
    }
    return out;
  }

  private trip(): string {
    this.tripped = true;
    const before = this.release(this.n);
    this.held = [];
    this.partial = "";
    const said = (this.emitted + before).trimEnd();
    const joint = !said ? "" : /[.?!…]["”')\]]?$/.test(said) ? " " : "… ";
    return `${before.trimEnd()}${joint}${this.neutral}`;
  }
}
