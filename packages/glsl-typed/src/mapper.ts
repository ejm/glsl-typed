#!/usr/bin/env node
// TypeScript Content Mapper for .glsl/.vert/.frag files: the process TypeScript launches
// (see "typescript.contentMapper" in package.json). The protocol lives in server.ts.
import { createMapperServer } from "./server.ts";

createMapperServer({
  input: process.stdin,
  output: process.stdout,
  onEnd: () => process.exit(0),
});
