import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMarkdownTable, extractCodeBlock, readDoc } from "./markdown.ts";

test("parseMarkdownTable parses a standard markdown table under a matching heading", () => {
  const md = [
    "# Limits",
    "",
    "Defaults used during scanning.",
    "",
    "| Flag | Default | Scope |",
    "| --- | --- | --- |",
    "| --max-file-bytes | 16777216 | per file |",
    "| --max-depth | 5 | archive nesting |",
    "",
    "Trailing note.",
  ].join("\n");

  assert.deepEqual(parseMarkdownTable(md, "Limits"), [
    { Flag: "--max-file-bytes", Default: "16777216", Scope: "per file" },
    { Flag: "--max-depth", Default: "5", Scope: "archive nesting" },
  ]);
});

test("parseMarkdownTable strips backticks from headers and cells", () => {
  const md = [
    "## CLI options",
    "| `Flag` | `Example` |",
    "| :--- | :--- |",
    "| `--in-place` | `stegguard sanitize file.txt --in-place` |",
  ].join("\n");

  assert.deepEqual(parseMarkdownTable(md, "CLI options"), [
    { Flag: "--in-place", Example: "stegguard sanitize file.txt --in-place" },
  ]);
});

test("parseMarkdownTable picks the table under the named heading when multiple headings and tables exist", () => {
  const md = [
    "# Overview",
    "| A | B |",
    "| - | - |",
    "| 1 | 2 |",
    "",
    "### Platform support",
    "| OS | Status |",
    "| --- | --- |",
    "| Linux | Supported |",
    "| macOS | Supported |",
    "",
    "## Notes",
    "| C | D |",
    "| - | - |",
    "| 3 | 4 |",
  ].join("\n");

  assert.deepEqual(parseMarkdownTable(md, "Platform support"), [
    { OS: "Linux", Status: "Supported" },
    { OS: "macOS", Status: "Supported" },
  ]);
});

test("parseMarkdownTable fills missing trailing cells with an empty string", () => {
  const md = [
    "## Formats",
    "| Format | Extra | Notes |",
    "| --- | --- | --- |",
    "| TXT |",
  ].join("\n");

  assert.deepEqual(parseMarkdownTable(md, "Formats"), [
    { Format: "TXT", Extra: "", Notes: "" },
  ]);
});

test("parseMarkdownTable throws when the heading is missing", () => {
  const md = "## Other heading\n| A |\n| - |\n| 1 |\n";
  assert.throws(
    () => parseMarkdownTable(md, "Resource limits"),
    /Heading not found in markdown: "Resource limits"/,
  );
});

test("parseMarkdownTable throws when no table appears before the next heading", () => {
  const md = [
    "## Resource limits",
    "Just prose here.",
    "## Next section",
    "| A |",
    "| - |",
    "| 1 |",
  ].join("\n");

  assert.throws(
    () => parseMarkdownTable(md, "Resource limits"),
    /No table under heading: "Resource limits"/,
  );
});

test("parseMarkdownTable throws when the heading is followed only by prose until EOF", () => {
  const md = "## Resource limits\nNo table at all.\n";
  assert.throws(
    () => parseMarkdownTable(md, "Resource limits"),
    /No table under heading: "Resource limits"/,
  );
});

test("parseMarkdownTable throws when the table has no data rows", () => {
  const md = [
    "## Empty",
    "| Col A | Col B |",
    "| --- | --- |",
    "",
    "Nothing below.",
  ].join("\n");

  assert.throws(
    () => parseMarkdownTable(md, "Empty"),
    /Empty table under heading: "Empty"/,
  );
});

test("extractCodeBlock extracts the first fenced code block for the requested language", () => {
  const md = [
    "Intro text.",
    "",
    "```python",
    "from stegguard import analyze_text",
    "print(analyze_text('hello'))",
    "```",
    "",
    "```bash",
    "stegguard detect upload.zip \\",
    "  --max-file-bytes 16777216",
    "```",
    "",
    "```bash",
    "stegguard detect second.txt",
    "```",
  ].join("\n");

  assert.equal(
    extractCodeBlock(md, "python"),
    "from stegguard import analyze_text\nprint(analyze_text('hello'))",
  );
  assert.equal(
    extractCodeBlock(md, "bash"),
    "stegguard detect upload.zip \\\n  --max-file-bytes 16777216",
  );
});

test("extractCodeBlock throws when no fenced block matches the requested language", () => {
  const md = "```json\n{\"ok\": true}\n```\n";
  assert.throws(
    () => extractCodeBlock(md, "bash"),
    /No ```bash code block found in markdown/,
  );
});

test("readDoc throws a clear error mentioning Docs source missing and STEGGUARD_DOCS_DIR for a missing file", () => {
  assert.throws(
    () => readDoc("definitely-does-not-exist-in-stegguard-docs.md"),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /Docs source missing/);
      assert.match(err.message, /definitely-does-not-exist-in-stegguard-docs\.md/);
      assert.match(err.message, /STEGGUARD_DOCS_DIR/);
      return true;
    },
  );
});
