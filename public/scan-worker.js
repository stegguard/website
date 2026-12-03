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

def scan(text):
    result = analyze_text(text, ScanLimits(max_file_bytes=32768, max_findings=100))
    findings = []
    for category in ("zero_width", "homoglyphs", "other_suspicious"):
        for item in result[category]:
            findings.append(f"Line {item.line}, column {item.col}: U+{ord(item.char):04X} ({category.replace('_', ' ')}).")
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
