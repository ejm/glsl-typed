// Runs tsc over src/errors.example.ts and asserts it reports exactly the expected errors.
import { spawnSync } from "node:child_process";

const EXPECTED = 8;
const r = spawnSync("npx", ["tsc", "--noEmit", "--runExternalCode", "-p", "tsconfig.errors.json"], {
  encoding: "utf8",
});
const out = r.stdout + r.stderr;
const errors = out.split("\n").filter((l) => /error TS\d+/.test(l));
console.log(errors.join("\n"));
if (errors.length !== EXPECTED) {
  console.error(`\nExpected ${EXPECTED} type errors, got ${errors.length}.`);
  process.exit(1);
}
console.log(`\nOK: ${EXPECTED} expected type errors.`);
