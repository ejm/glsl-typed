// Runtime half: the content mapper only does *types*. This Vite plugin produces the
// values that mapper.ts declares:
//   .glsl        -> Shader      { vertex, fragment, compile(gl) }
//   .vert/.frag  -> StageSource { stage, source }  (combine with link(vert, frag))
import type { Plugin } from "vite";
import { splitSections } from "./parse.ts";

const STAGE_BY_EXT = { vert: "vertex", frag: "fragment" } as const;
const isStageExt = (ext: string): ext is keyof typeof STAGE_BY_EXT => ext in STAGE_BY_EXT;

export default function glslTyped(): Plugin {
  return {
    name: "glsl-typed",
    enforce: "pre",
    transform(code, id) {
      const file = id.split("?")[0];
      const ext = file.slice(file.lastIndexOf(".") + 1).toLowerCase();
      if (ext !== "glsl" && !isStageExt(ext)) {
        return null;
      }
      // leave `?raw` imports to Vite
      if (/[?&](raw|url)\b/.test(id)) {
        return null;
      }

      if (isStageExt(ext)) {
        return {
          code: `export default ${JSON.stringify({ stage: STAGE_BY_EXT[ext], source: code })};`,
          map: null,
        };
      }

      const { vertex, fragment } = splitSections(code);
      if (vertex == null || fragment == null) {
        this.error(`${id}: expected both "#pragma vertex" and "#pragma fragment" sections`);
      }
      const source = JSON.stringify({ vertex, fragment });
      return {
        code: [
          `import { compile } from "glsl-typed";`,
          `const source = ${source};`,
          `export default { ...source, compile: (gl) => compile(gl, source) };`,
        ].join("\n"),
        map: null,
      };
    },
  };
}
