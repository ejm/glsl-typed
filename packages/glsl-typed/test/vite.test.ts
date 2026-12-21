import { describe, expect, it } from "vitest";
import glslTyped from "../src/vite.ts";

const plugin = glslTyped();
const run = (code: string, id: string) => {
  const errors: string[] = [];
  const out = (plugin.transform as any).call(
    {
      error: (m: string) => {
        errors.push(m);
        throw new Error(m);
      },
    },
    code,
    id,
  );
  return { out, errors };
};

describe("vite plugin", () => {
  it("runs before other plugins", () => {
    expect(plugin.name).toBe("glsl-typed");
    expect(plugin.enforce).toBe("pre");
  });

  it("ignores other file types", () => {
    expect(run("x", "/a/b.ts").out).toBeNull();
    expect(run("x", "/a/b.glslx").out).toBeNull();
  });

  it("leaves ?raw and ?url imports alone", () => {
    expect(run("x", "/a/b.glsl?raw").out).toBeNull();
    expect(run("x", "/a/b.frag?url").out).toBeNull();
  });

  it("turns .vert/.frag into stage objects", () => {
    const v = run("void main(){}", "/a/b.vert").out.code;
    expect(v).toBe(
      `export default ${JSON.stringify({ stage: "vertex", source: "void main(){}" })};`,
    );
    expect(run("x", "/a/b.FRAG").out.code).toContain('"stage":"fragment"');
  });

  it("turns .glsl into a compilable shader with both stages", () => {
    const { code } = run(
      "precision highp float;\n#pragma vertex\nV\n#pragma fragment\nF",
      "/a/b.glsl",
    ).out;
    expect(code).toContain('import { compile } from "glsl-typed";');
    expect(code).toContain("compile: (gl) => compile(gl, source)");
    const source = JSON.parse(/const source = (.*);/.exec(code)![1]);
    expect(source.vertex).toContain("precision highp float;");
    expect(source.vertex).toContain("V");
    expect(source.fragment).toContain("F");
  });

  it("errors when a pragma section is missing", () => {
    const { errors } = (() => {
      try {
        return run("#pragma vertex\nV", "/a/b.glsl");
      } catch {
        return { errors: ["thrown"] };
      }
    })();
    expect(errors.length).toBe(1);
  });

  it("strips query strings when detecting the extension", () => {
    expect(run("x", "/a/b.vert?v=123").out.code).toContain('"stage":"vertex"');
  });
});
