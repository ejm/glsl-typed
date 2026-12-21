import { describe, expect, it } from "vitest";
import { transform } from "../src/transform.ts";

const run = (src: string, file = "x.glsl") => transform(src, file);

describe("transform", () => {
  it("produces a .ts virtual module", () => {
    const r = run("uniform float a;", "x.frag");
    expect(r.extension).toBe(".ts");
    expect(r.text).toContain('import type * as G from "glsl-typed";');
  });

  it("maps scalar types", () => {
    const { text } = run(
      "uniform float a;\nuniform int b;\nuniform bool c;\nuniform uint d;",
      "x.frag",
    );
    expect(text).toMatch(/readonly a: number;/);
    expect(text).toMatch(/readonly b: number;/);
    expect(text).toMatch(/readonly c: boolean;/);
    expect(text).toMatch(/readonly d: number;/);
  });

  it("maps vector, matrix and sampler types", () => {
    const { text } = run(
      "uniform vec2 a;\nuniform ivec3 b;\nuniform bvec4 c;\nuniform mat3 d;\nuniform mat2x3 e;\nuniform mat4x4 f;\nuniform samplerCube g;",
      "x.frag",
    );
    expect(text).toMatch(/readonly a: G\.Vec2;/);
    expect(text).toMatch(/readonly b: G\.IVec3;/);
    expect(text).toMatch(/readonly c: G\.BVec4;/);
    expect(text).toMatch(/readonly d: G\.Mat3;/);
    expect(text).toMatch(/readonly e: G\.Mat2x3;/);
    expect(text).toMatch(/readonly f: G\.Mat4;/); // mat4x4 collapses to mat4
    expect(text).toMatch(/readonly g: G\.Sampler;/);
  });

  it("maps fixed-size arrays to tuples and unsized arrays to readonly arrays", () => {
    const { text } = run("uniform vec3 p[3];\nuniform float q[];", "x.frag");
    expect(text).toMatch(/readonly p: G\.Tuple<G\.Vec3, 3>;/);
    expect(text).toMatch(/readonly q: readonly \(number\)\[\];/);
  });

  it("inlines structs as nested object types", () => {
    const { text } = run("struct L { vec3 color; float k; };\nuniform L uL;", "x.frag");
    expect(text).toMatch(/readonly uL: \{\s+color: G\.Vec3;\s+k: number;\s+\}/);
  });

  it("handles arrays of structs", () => {
    const { text } = run("struct L { float k; };\nuniform L lights[2];", "x.frag");
    expect(text).toMatch(/readonly lights: G\.Tuple<\{\s+k: number;\s+\}, 2>;/);
  });

  it("does not recurse forever on self-referencing struct names", () => {
    const { text } = run("struct A { A a; float x; };\nuniform A u;", "x.frag");
    expect(text).toMatch(/a: unknown;/);
  });

  it("falls back to unknown for unrecognised types", () => {
    const { text } = run("uniform Mystery m;", "x.frag");
    expect(text).toMatch(/readonly m: unknown;/);
  });

  it("types .vert files as vertex StageSource with attributes", () => {
    const { text } = run("attribute vec2 aPos;\nuniform float t;", "a.vert");
    expect(text).toContain('readonly aPos: "vec2";');
    expect(text).toContain('G.StageSource<"vertex", Attributes, Uniforms>');
  });

  it("types .frag files as fragment StageSource", () => {
    expect(run("uniform float t;", "a.frag").text).toContain(
      'G.StageSource<"fragment", Attributes, Uniforms>',
    );
  });

  it("types .glsl files as a full Shader", () => {
    const src = "uniform float t;\n#pragma vertex\nattribute vec2 aPos;\n#pragma fragment\n";
    const { text } = run(src, "a.glsl");
    expect(text).toContain("G.Shader<Attributes, Uniforms>");
    expect(text).toMatch(/readonly aPos: "vec2";/);
  });

  it("is case-insensitive about file extensions", () => {
    expect(run("uniform float t;", "A.FRAG").text).toContain("StageSource");
  });

  it("emits mappings that point at the original names", () => {
    const src = "precision highp float;\nuniform float uTime;\nuniform vec2 uRes;";
    const { text, mappings } = run(src, "x.frag");
    expect(mappings.length).toBe(2);
    for (const [genAt, genLen, srcAt, srcLen] of mappings) {
      expect(genLen).toBe(srcLen);
      expect(text.slice(genAt, genAt + genLen)).toBe(src.slice(srcAt, srcAt + srcLen));
    }
  });

  it("maps struct members and attributes too", () => {
    const src = "struct L { vec3 color; };\nuniform L uL;\nattribute vec2 aPos;";
    const { text, mappings } = run(src, "x.vert");
    const mapped = mappings.map(([g, l]: number[]) => text.slice(g, g + l));
    expect(mapped).toEqual(expect.arrayContaining(["aPos", "uL", "color"]));
    for (const [genAt, genLen, srcAt, srcLen] of mappings) {
      expect(text.slice(genAt, genAt + genLen)).toBe(src.slice(srcAt, srcAt + srcLen));
    }
  });

  it("accepts uint/uvec attributes", () => {
    const { text } = run("in uint aId;\nin uvec3 aIds;", "x.vert");
    expect(text).toContain('readonly aId: "uint";');
    expect(text).toContain('readonly aIds: "uvec3";');
  });

  it("types non-square matrices, uint vectors and 3D / array samplers", () => {
    const { text } = run(
      "uniform mat2x3 a;\nuniform uvec4 b;\nuniform sampler3D c;\nuniform sampler2DArray d;",
      "x.frag",
    );
    expect(text).toMatch(/readonly a: G\.Mat2x3;/);
    expect(text).toMatch(/readonly b: G\.IVec4;/);
    expect(text).toMatch(/readonly c: G\.Sampler;/);
    expect(text).toMatch(/readonly d: G\.Sampler;/);
  });

  it("makes uniforms with an initializer optional", () => {
    const { text } = run(
      "uniform float a = 1.0;\nuniform float b;\nuniform vec2 c = vec2(1.0, 2.0);",
      "x.frag",
    );
    expect(text).toMatch(/readonly a\?: number;/);
    expect(text).toMatch(/readonly b: number;/);
    expect(text).toMatch(/readonly c\?: G\.Vec2;/);
  });

  it("makes struct and array uniforms with initializers optional", () => {
    const src =
      "struct L { float k; };\nuniform L uL = L(1.0);\nuniform float w[2] = float[2](1.0, 2.0);";
    const { text } = run(src, "x.frag");
    expect(text).toMatch(/readonly uL\?: \{\s+k: number;\s+\}/);
    expect(text).toMatch(/readonly w\?: G\.Tuple<number, 2>;/);
  });

  it("does not invent uniforms from identifiers inside initializers", () => {
    const { text } = run("uniform vec3 a = vec3(1.0, 0.5, 0.0), b;", "x.frag");
    expect(text).toMatch(/readonly a\?: G\.Vec3;/);
    expect(text).toMatch(/readonly b: G\.Vec3;/);
    expect(text).not.toMatch(/readonly vec3/);
  });

  it("keeps mappings on the name when the property is optional", () => {
    const src = "uniform float uA = 1.0;";
    const { text, mappings } = run(src, "x.frag");
    const [genAt, genLen, srcAt, srcLen] = mappings[0];
    expect(text.slice(genAt, genAt + genLen)).toBe("uA");
    expect(src.slice(srcAt, srcAt + srcLen)).toBe("uA");
  });

  it("does not make initializer-less uniforms or attributes optional", () => {
    const { text } = run("attribute vec2 aPos;\nuniform float t;", "x.vert");
    expect(text).not.toContain("?:");
  });

  it("handles an empty shader", () => {
    const { text } = run("", "x.frag");
    expect(text).toContain("export type Uniforms = {\n};");
  });
});
