// The content mapper as TypeScript really uses it: launched by the compiler itself.
// The protocol is covered in-process by server.test.ts; this proves the whole chain works.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";

const builtEntry = fileURLToPath(new URL("../dist/mapper.js", import.meta.url));
const fixtures = fileURLToPath(new URL("./fixtures", import.meta.url));

// TypeScript launches whatever "typescript.contentMapper.exec" in package.json says, which is the
// built dist/mapper.js, so this is the one test that needs `npm run build` first (`npm test` runs
// it via `pretest`).
//
// Each fixture marks its expected failures with `@ts-expect-error`, and tsc itself fails when one
// of those does not error. A clean exit therefore means both "valid code compiles" and "invalid
// code is rejected".
describe("types generated through the real compiler", () => {
  beforeAll(() => {
    if (!existsSync(builtEntry)) {
      throw new Error("dist/mapper.js is missing. Run `npm run build` first (`npm test` does).");
    }
  });

  it("type-checks the fixtures (initializers, WebGL 2 types)", { timeout: 60_000 }, () => {
    const result = spawnSync("npx", ["tsc", "--noEmit", "--runExternalCode", "-p", fixtures], {
      encoding: "utf8",
    });
    expect(result.stdout + result.stderr).toBe("");
    expect(result.status).toBe(0);
  });
});
