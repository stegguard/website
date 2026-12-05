// Only fixed, same-origin assets are loaded. The Python function receives text as data.
const LIMIT = 32768;
const encoder = new TextEncoder();
let scannerPromise = null;

async function initScanner() {
  if (typeof self.loadPyodide !== "function") {
    importScripts("./scan-runtime/pyodide.js");
  }
  const runtime = await loadPyodide({ indexURL: "./scan-runtime/" });
  const bundle = await fetch("./scan-runtime/detector.zip");
  if (!bundle.ok) throw new Error("Detector unavailable");
  runtime.unpackArchive(await bundle.arrayBuffer(), "zip");
  return runtime.runPython(`
import json
from stegguard import analyze_text, ScanLimits
from stegguard.detector import (
    attempt_decode_unicode_tags,
    attempt_decode_variation_selectors,
    attempt_decode_zero_width,
)

def scan(text):
    result = analyze_text(text, ScanLimits(max_file_bytes=32768, max_findings=100))
    findings = []
    zw = result["zero_width"]
    vs_decoded = attempt_decode_variation_selectors(zw)
    tag_decoded = attempt_decode_unicode_tags(zw)
    zw_decoded = attempt_decode_zero_width(zw)
    if vs_decoded:
        findings.append(f'Decoded variation-selector payload: "{vs_decoded}"')
    if tag_decoded:
        findings.append(f'Decoded Unicode tag payload: "{tag_decoded}"')
    if zw_decoded and zw_decoded not in (vs_decoded, tag_decoded):
        findings.append(f'Decoded zero-width payload: "{zw_decoded}"')
    for category in ("zero_width", "homoglyphs", "other_suspicious"):
        for item in result[category]:
            detail = getattr(item, "name", None) or getattr(item, "description", None) or category.replace("_", " ")
            findings.append(f"Line {item.line}, column {item.col}: U+{ord(item.char):04X} ({detail}).")
    for item in result["trailing_whitespace_lines"]:
        count = item.trailing_count
        unit = "character" if count == 1 else "characters"
        findings.append(f"Line {item.line}: {count} trailing whitespace {unit}.")
    if result["mixed_line_endings"]:
        findings.append("Mixed line endings.")
    return json.dumps({
        "complete": not result.get("error"),
        "unsupported": bool(result.get("unsupported_reason")),
        "error": result.get("error"),
        "findings": findings,
    })

scan
`);
}

function getScanner() {
  if (!scannerPromise) {
    scannerPromise = initScanner().catch((error) => {
      scannerPromise = null;
      throw error;
    });
  }
  return scannerPromise;
}

self.onmessage = async ({ data }) => {
  const isObject = data !== null && typeof data === "object";
  const id = isObject ? data.id : undefined;
  const text = isObject ? data.text : data;
  try {
    if (typeof text !== "string" || text.length > LIMIT || encoder.encode(text).length > LIMIT) {
      throw new Error("Invalid scan input");
    }
    const scan = await getScanner();
    const result = JSON.parse(scan(text));
    self.postMessage({
      ...(id !== undefined ? { id } : {}),
      complete: result.complete,
      unsupported: result.unsupported,
      error: result.error,
      findings: result.findings,
    });
  } catch {
    self.postMessage({
      ...(id !== undefined ? { id } : {}),
      failed: true,
    });
  }
};
