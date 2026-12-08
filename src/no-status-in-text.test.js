/**
 * No source reads an HTTP status or a sign-in failure out of text.
 *
 * Text a client receives quotes what the person sent: a progress line carries
 * the file's name, an error can carry a value. `message.includes("401")` signed
 * out whoever uploaded IMG_5401.jpeg (thetahealth/mirobody-web#44). A status
 * is a field (`error.response.status`, a WebSocket close code); a sign-in
 * failure is that status, handled in one place, the HTTP client's interceptor.
 *
 * This is a textual check, not a parser: it flags a string or regex literal
 * holding 401, 403 or a sign-in phrase where it is matched against something
 * (`.includes`, `.indexOf`, `.startsWith`, `.endsWith`, `.match`, `.search`,
 * `.test`).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = new URL(".", import.meta.url).pathname;

const sourceFiles = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(js|jsx)$/.test(path) && !/\.test\.(js|jsx)$/.test(path) ? [path] : [];
  });

const stripComments = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");

const WORDS = String.raw`40[13]|unauthori[sz]ed|forbidden|token expired|invalid token|authentication failed`;
// "401" handed to a string method.
const STRING_ARG = new RegExp(
  String.raw`\.(includes|indexOf|startsWith|endsWith|match|search)\(\s*(["'\x60])[^"'\x60]*(${WORDS})`,
  "i",
);
// /\b401\b/.test(message), /unauthorized/i.test(text).
const REGEX_LITERAL = new RegExp(String.raw`\/[^/\n]*(${WORDS})[^/\n]*\/[a-z]*\.(test|exec)\(`, "i");

describe("status codes are fields, not text", () => {
  it.each(sourceFiles(SRC).map((path) => [path.slice(SRC.length), path]))("%s", (_, path) => {
    const source = stripComments(readFileSync(path, "utf8"));
    const lines = source
      .split("\n")
      .filter((line) => STRING_ARG.test(line) || REGEX_LITERAL.test(line));
    expect(lines).toEqual([]);
  });

  it("would catch the line that caused #44", () => {
    expect(STRING_ARG.test('errorMessage.includes("401") ||')).toBe(true);
    expect(REGEX_LITERAL.test("/\\b401\\b/.test(msg) ||")).toBe(true);
    expect(STRING_ARG.test('msg.includes("Token expired")')).toBe(true);
  });
});
