import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vite-plus/test";

// Reanimated's plugin captures a worklet's closure when the module evaluates, so a worklet
// that calls a function declared further down the file sees undefined on the UI thread.
// Unit tests run without the plugin and cannot catch it.
it("declares every function a top-level worklet calls before that worklet", () => {
  const dir = import.meta.dirname;
  const forwardCalls: string[] = [];
  for (const file of readdirSync(dir)) {
    if (!/\.tsx?$/.test(file) || file.includes(".test.")) continue;
    const source = readFileSync(join(dir, file), "utf8");
    const declarations = new Map<string, number>();
    for (const match of source.matchAll(/^(?:export )?(?:function|const)\s+(\w+)/gm)) {
      if (!declarations.has(match[1]!)) declarations.set(match[1]!, match.index);
    }
    const functions = [...source.matchAll(/^(?:export )?function\s+(\w+)\s*\(/gm)];
    functions.forEach((match, index) => {
      const end = functions[index + 1]?.index ?? source.length;
      const body = source.slice(match.index + match[0].length, end);
      if (!body.slice(0, 400).includes('"worklet"')) return;
      for (const call of new Set([...body.matchAll(/\b(\w+)\s*\(/g)].map((call) => call[1]!))) {
        const declaredAt = declarations.get(call);
        if (call !== match[1] && declaredAt !== undefined && declaredAt > match.index) {
          forwardCalls.push(`${file}: ${match[1]} -> ${call}`);
        }
      }
    });
  }
  expect(forwardCalls).toEqual([]);
});
