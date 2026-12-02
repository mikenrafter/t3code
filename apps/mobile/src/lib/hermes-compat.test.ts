import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

// Hermes, the app's JavaScript engine, has no Array.prototype.toSorted; calling it crashes the
// screen ("undefined is not a function"). Tests run in Node, which has it, so only this scan
// catches it.
const SRC = join(__dirname, "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("Hermes compatibility", () => {
  it("app code never calls toSorted", () => {
    const offenders = sourceFiles(SRC).filter((path) =>
      readFileSync(path, "utf8")
        .split("\n")
        .some((line) => /\.toSorted\(/.test(line) && !line.trim().startsWith("//")),
    );
    expect(offenders).toEqual([]);
  });
});
