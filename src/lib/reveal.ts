// Splits a string into visible text and hidden-character runs for the hero
// specimen. Runs of the same hidden kind collapse into one segment so 16
// zero-width characters render as a single "16 zero-width" chip. Each hidden
// segment keeps its `raw` characters so the page can emit the real thing.

export type Segment =
  | { kind: "text"; text: string }
  | { kind: "zwc"; count: number; label: string; raw: string }
  | { kind: "vs"; count: number; label: string; raw: string }
  | { kind: "tag"; count: number; label: string; raw: string }
  | { kind: "bidi"; codepoint: string; label: string; raw: string }
  // A look-alike letter inside a Latin word; only produced with { homoglyphs: true }.
  | { kind: "glyph"; char: string; label: string };

const ZERO_WIDTH = new Set(["​", "‌", "‍", "⁠", "﻿"]);

const BIDI_NAMES: Record<string, string> = {
  "‪": "LRE",
  "‫": "RLE",
  "‬": "PDF",
  "‭": "LRO",
  "‮": "RLO",
  "⁦": "LRI",
  "⁧": "RLI",
  "⁨": "FSI",
  "⁩": "PDI",
};

const RGI_EMOJI_TAG_SEQUENCES = [
  "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}",
  "\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}",
  "\u{1F3F4}\u{E0067}\u{E0062}\u{E0077}\u{E006C}\u{E0073}\u{E007F}",
];

const EMOJI_VS_BASE_RANGES: readonly [number, number][] = [
  [0x00a9, 0x00a9],
  [0x00ae, 0x00ae],
  [0x203c, 0x203c],
  [0x2049, 0x2049],
  [0x2122, 0x2122],
  [0x2139, 0x2139],
  [0x2190, 0x2bff],
  [0x3030, 0x3030],
  [0x303d, 0x303d],
  [0x3297, 0x3297],
  [0x3299, 0x3299],
  [0x1f000, 0x1faff],
];

const CJK_IDEOGRAPH_RANGES: readonly [number, number][] = [
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xf900, 0xfaff],
  [0x20000, 0x2a6df],
  [0x2a700, 0x2b73f],
  [0x2b740, 0x2b81f],
  [0x2b820, 0x2ceaf],
  [0x2ceb0, 0x2ebef],
  [0x2ebf0, 0x2ee5f],
  [0x2f800, 0x2fa1f],
  [0x30000, 0x3134f],
  [0x31350, 0x323af],
];

const KEYCAP_BASES = new Set([..."#*0123456789"]);

const inRanges = (cp: number, ranges: readonly [number, number][]) =>
  ranges.some(([low, high]) => cp >= low && cp <= high);

const isVariationSelector = (cp: number) =>
  (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0100 && cp <= 0xe01ef);

const isUnicodeTag = (cp: number) => cp >= 0xe0000 && cp <= 0xe007f;

function isLegitimateVariationSelector(chars: string[], index: number): boolean {
  if (index === 0) return false;
  const ch = chars[index];
  const cp = ch.codePointAt(0)!;
  if (!isVariationSelector(cp)) return false;
  const before = chars[index - 1];
  const after = index + 1 < chars.length ? chars[index + 1] : "";
  if (isVariationSelector(before.codePointAt(0)!)) return false;
  if (after && isVariationSelector(after.codePointAt(0)!)) return false;
  if (cp === 0xfe0e || cp === 0xfe0f) {
    if (KEYCAP_BASES.has(before)) return after === "\u20e3";
    return inRanges(before.codePointAt(0)!, EMOJI_VS_BASE_RANGES);
  }
  if (cp >= 0xe0100 && cp <= 0xe01ef) {
    return inRanges(before.codePointAt(0)!, CJK_IDEOGRAPH_RANGES);
  }
  return false;
}

function rgiFlagTagIndices(chars: string[]): Set<number> {
  const allowed = new Set<number>();
  const rgiCodepoints = RGI_EMOJI_TAG_SEQUENCES.map((seq) => Array.from(seq));
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] !== "\u{1F3F4}") continue;
    for (const seq of rgiCodepoints) {
      if (i + seq.length > chars.length) continue;
      let match = true;
      for (let j = 0; j < seq.length; j++) {
        if (chars[i + j] !== seq[j]) {
          match = false;
          break;
        }
      }
      if (match) {
        for (let j = 1; j < seq.length; j++) allowed.add(i + j);
        break;
      }
    }
  }
  return allowed;
}

const hex = (ch: string) => "U+" + ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0");

export interface SegmentOptions {
  /** Also flag Cyrillic or Greek letters sitting inside words that contain Latin letters. */
  homoglyphs?: boolean;
}

export function segment(input: string, options: SegmentOptions = {}): Segment[] {
  const chars = Array.from(input);
  const allowedTags = rgiFlagTagIndices(chars);
  const out: Segment[] = [];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const cp = ch.codePointAt(0)!;
    const last = out[out.length - 1];
    if (ZERO_WIDTH.has(ch)) {
      if (last?.kind === "zwc") {
        last.count++;
        last.raw += ch;
        last.label = `${last.count} zero-width`;
      } else {
        out.push({ kind: "zwc", count: 1, label: "1 zero-width", raw: ch });
      }
    } else if (isVariationSelector(cp) && !isLegitimateVariationSelector(chars, i)) {
      if (last?.kind === "vs") {
        last.count++;
        last.raw += ch;
        last.label = `${last.count} variation selectors`;
      } else {
        out.push({ kind: "vs", count: 1, label: "1 variation selector", raw: ch });
      }
    } else if (isUnicodeTag(cp) && !allowedTags.has(i)) {
      if (last?.kind === "tag") {
        last.count++;
        last.raw += ch;
        last.label = `${last.count} Unicode tags`;
      } else {
        out.push({ kind: "tag", count: 1, label: "1 Unicode tag", raw: ch });
      }
    } else if (ch in BIDI_NAMES) {
      // Each override is its own segment: two in a row are two separate controls.
      out.push({ kind: "bidi", codepoint: hex(ch), label: `${hex(ch)} ${BIDI_NAMES[ch]}`, raw: ch });
    } else if (last?.kind === "text") {
      last.text += ch;
    } else {
      out.push({ kind: "text", text: ch });
    }
  }
  return options.homoglyphs ? out.flatMap(splitHomoglyphs) : out;
}

const LATIN = /[A-Za-zÀ-ɏ]/;
const lookalikeScript = (ch: string): string | null => {
  const cp = ch.codePointAt(0)!;
  if (cp >= 0x0400 && cp <= 0x04ff) return "Cyrillic";
  if (cp >= 0x0370 && cp <= 0x03ff) return "Greek";
  return null;
};

// Within a text segment, pull out Cyrillic/Greek letters that share a word with
// Latin letters. A word written entirely in one script is left alone.
function splitHomoglyphs(seg: Segment): Segment[] {
  if (seg.kind !== "text") return [seg];
  const out: Segment[] = [];
  const push = (text: string) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last?.kind === "text") last.text += text;
    else out.push({ kind: "text", text });
  };
  for (const part of seg.text.split(/([\p{L}\p{N}]+)/u)) {
    if (!LATIN.test(part)) {
      push(part);
      continue;
    }
    for (const ch of part) {
      const script = lookalikeScript(ch);
      if (script) out.push({ kind: "glyph", char: ch, label: `${script} ${hex(ch)}` });
      else push(ch);
    }
  }
  return out;
}

const ZERO = "​";
const ONE = "‌";

/**
 * Reverse of encodeZeroWidth. Returns null unless the run is only U+200B/U+200C,
 * its length is a multiple of 8, and every byte is printable ASCII.
 */
export function decodeZeroWidth(raw: string): string | null {
  if (raw.length === 0 || raw.length % 8 !== 0) return null;
  let out = "";
  for (let i = 0; i < raw.length; i += 8) {
    let byte = 0;
    for (const ch of raw.slice(i, i + 8)) {
      if (ch !== ZERO && ch !== ONE) return null;
      byte = (byte << 1) | (ch === ONE ? 1 : 0);
    }
    if (byte < 0x20 || byte > 0x7e) return null;
    out += String.fromCharCode(byte);
  }
  return out;
}

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

function isReadablePayload(text: string): boolean {
  if (!text) return false;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (ch === "\n" || ch === "\r" || ch === "\t") continue;
    if (cp < 0x20 || (cp >= 0x7f && cp <= 0x9f)) return false;
  }
  return true;
}

function vsCharToByte(ch: string): number | null {
  const cp = ch.codePointAt(0)!;
  if (cp >= 0xfe00 && cp <= 0xfe0f) return cp - 0xfe00;
  if (cp >= 0xe0100 && cp <= 0xe01ef) return cp - 0xe0100 + 16;
  return null;
}

function decodeVsChars(chars: string[]): string | null {
  if (chars.length === 0) return null;
  const bytes = new Uint8Array(chars.length);
  for (let i = 0; i < chars.length; i++) {
    const b = vsCharToByte(chars[i]);
    if (b === null) return null;
    bytes[i] = b;
  }
  try {
    const text = utf8Decoder.decode(bytes);
    return isReadablePayload(text) ? text : null;
  } catch {
    return null;
  }
}

/**
 * Decode Variation Selector smuggling (Paul Butler / Glassworm mapping:
 * U+FE00..U+FE0F -> 0x00..0x0F, U+E0100..U+E01EF -> 0x10..0xFF).
 */
export function decodeVariationSelectors(raw: string): string | null {
  const chars = Array.from(raw);
  if (chars.length === 0) return null;
  const direct = decodeVsChars(chars);
  if (direct !== null) return direct;
  if (
    chars.length >= 2 &&
    (chars[0] === "\ufe0e" || chars[0] === "\ufe0f") &&
    chars.slice(1).some((ch) => ch !== "\ufe0e" && ch !== "\ufe0f")
  ) {
    const trimmed = decodeVsChars(chars.slice(1));
    if (trimmed !== null) return trimmed;
  }
  return null;
}

/** Decode Unicode Tag smuggling (U+E0000..U+E007F -> ASCII). */
export function decodeUnicodeTags(raw: string): string | null {
  const chars = Array.from(raw);
  if (chars.length === 0) return null;
  const segments: string[] = [];
  let current = "";
  for (const ch of chars) {
    const cp = ch.codePointAt(0)!;
    if (cp === 0xe0001) continue;
    if (cp === 0xe007f) {
      if (current) {
        segments.push(current);
        current = "";
      }
      continue;
    }
    if ((cp >= 0xe0020 && cp <= 0xe007e) || cp === 0xe0009 || cp === 0xe000a || cp === 0xe000d) {
      current += String.fromCharCode(cp - 0xe0000);
    } else {
      return null;
    }
  }
  if (current) segments.push(current);
  const decoded = segments.join("\n");
  return isReadablePayload(decoded) ? decoded : null;
}

export interface Analysis {
  segments: Segment[];
  /** One plain-language sentence per hidden segment, in reading order. */
  findings: string[];
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Segments plus a sentence for each finding; shared by the page render and the live sandbox. */
export function analyze(input: string): Analysis {
  const segments = segment(input, { homoglyphs: true });
  const findings: string[] = [];
  for (const s of segments) {
    if (s.kind === "zwc") {
      const message = decodeZeroWidth(s.raw);
      const base = plural(s.count, "zero-width character", "zero-width characters");
      findings.push(
        message === null
          ? `${base}. They don't decode to a plain ASCII message, but invisible characters rarely belong in text.`
          : `${base} spell "${message}" in binary.`,
      );
    } else if (s.kind === "vs") {
      const message = decodeVariationSelectors(s.raw);
      const base = plural(s.count, "variation selector", "variation selectors");
      findings.push(
        message === null
          ? `${base}. Stacked or misplaced variation selectors can smuggle arbitrary bytes inside an emoji.`
          : `${base} hide "${message}" via emoji variation-selector smuggling.`,
      );
    } else if (s.kind === "tag") {
      const message = decodeUnicodeTags(s.raw);
      const base = plural(s.count, "Unicode tag character", "Unicode tag characters");
      findings.push(
        message === null
          ? `${base}. Unicode tag characters are invisible outside England, Scotland, and Wales flags.`
          : `${base} hide "${message}" in invisible tag ASCII.`,
      );
    } else if (s.kind === "bidi") {
      findings.push(
        s.codepoint === "U+202E"
          ? "A right-to-left override (U+202E) reverses how the text after it is drawn."
          : `A bidirectional control (${s.label}) changes the order text is drawn in.`,
      );
    } else if (s.kind === "glyph") {
      findings.push(`${s.label.split(" ")[0]} letter "${s.char}" (${s.label.split(" ")[1]}) inside a Latin word. It looks like a Latin letter but isn't one.`);
    }
  }
  return { segments, findings };
}

/** Encode ASCII text as zero-width characters, 8 bits per byte: U+200B is 0, U+200C is 1. */
export function encodeZeroWidth(message: string): string {
  let out = "";
  for (const ch of message) {
    const code = ch.charCodeAt(0);
    if (code > 0x7f) throw new Error(`encodeZeroWidth only takes ASCII, got ${JSON.stringify(ch)}`);
    for (const bit of code.toString(2).padStart(8, "0")) out += bit === "0" ? "​" : "‌";
  }
  return out;
}

/** Encode UTF-8 text as Variation Selectors (1 byte per selector, for emoji smuggling demos). */
export function encodeVariationSelectors(message: string): string {
  const bytes = utf8Encoder.encode(message);
  let out = "";
  for (const b of bytes) {
    out += String.fromCodePoint(b < 16 ? 0xfe00 + b : 0xe0100 + (b - 16));
  }
  return out;
}

/** Encode ASCII text as Unicode Tag characters (U+E0000..U+E007F). */
export function encodeUnicodeTags(message: string, cancelTag = true): string {
  let out = "";
  for (const ch of message) {
    const code = ch.charCodeAt(0);
    if (code > 0x7e) throw new Error(`encodeUnicodeTags only takes ASCII, got ${JSON.stringify(ch)}`);
    out += String.fromCodePoint(0xe0000 + code);
  }
  return cancelTag ? out + "\u{E007F}" : out;
}
