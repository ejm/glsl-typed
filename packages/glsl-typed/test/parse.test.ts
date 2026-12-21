import { describe, expect, it } from "vitest";
import { analyze, splitSections, type Decl } from "../src/parse.ts";

const names = (ds: Decl[]) => ds.map((d) => d.name);

describe("splitSections", () => {
  const src =
    "precision highp float;\nuniform float a;\n#pragma vertex\nVERT\n#pragma fragment\nFRAG\n";

  it("prepends the shared prelude to both stages", () => {
    const { vertex, fragment } = splitSections(src);
    expect(vertex).toContain("uniform float a;");
    expect(vertex).toContain("VERT");
    expect(vertex).not.toContain("FRAG");
    expect(fragment).toContain("uniform float a;");
    expect(fragment).toContain("FRAG");
    expect(fragment).not.toContain("VERT");
  });

  it("returns null for a missing stage", () => {
    const { vertex, fragment } = splitSections("#pragma vertex\nvoid main(){}");
    expect(vertex).not.toBeNull();
    expect(fragment).toBeNull();
  });

  it("treats a forced stage as one whole-file section", () => {
    const r = splitSections("void main(){}", "fragment");
    expect(r.fragment).toBe("void main(){}");
    expect(r.vertex).toBeNull();
    expect(r.sections).toEqual([{ stage: "fragment", start: 0, end: 13 }]);
  });

  it("ignores pragmas that are not alone on their line", () => {
    const { vertex } = splitSections("// #pragma vertex\nx");
    expect(vertex).toBeNull();
  });
});

describe("analyze: uniforms", () => {
  it("finds scalar, vector, matrix and sampler uniforms", () => {
    const { uniforms } = analyze(
      "uniform float a;\nuniform vec3 b;\nuniform mat4 c;\nuniform sampler2D d;",
      "fragment",
    );
    expect(uniforms.map((u) => [u.name, u.type])).toEqual([
      ["a", "float"],
      ["b", "vec3"],
      ["c", "mat4"],
      ["d", "sampler2D"],
    ]);
  });

  it("handles precision qualifiers and comma-separated declarators", () => {
    const { uniforms } = analyze("uniform highp float a, b;", "fragment");
    expect(uniforms.map((u) => [u.name, u.type])).toEqual([
      ["a", "float"],
      ["b", "float"],
    ]);
  });

  it("records array lengths: sized, unsized and non-arrays", () => {
    const { uniforms } = analyze(
      "uniform vec3 p[3];\nuniform vec3 q[];\nuniform vec3 r;",
      "fragment",
    );
    expect(uniforms.map((u) => u.array)).toEqual([3, null, undefined]);
  });

  it("strips layout qualifiers", () => {
    const { uniforms } = analyze("layout(std140) uniform float a;", "fragment");
    expect(names(uniforms)).toEqual(["a"]);
  });

  it("ignores declarations in comments and preprocessor lines", () => {
    const src =
      "// uniform float no1;\n/* uniform float no2; */\n#define X uniform float no3;\nuniform float yes;";
    expect(names(analyze(src, "fragment").uniforms)).toEqual(["yes"]);
  });

  it("does not pick up variables inside function bodies", () => {
    const src = "uniform float a;\nvoid main() { uniform float nope; float x = 1.0; }";
    expect(names(analyze(src, "fragment").uniforms)).toEqual(["a"]);
  });

  it("dedupes a uniform declared in both stages", () => {
    const src = "#pragma vertex\nuniform float t;\n#pragma fragment\nuniform float t;";
    expect(names(analyze(src).uniforms)).toEqual(["t"]);
  });

  it("maps nameAt to the offset of the name in the source", () => {
    const src = "precision highp float;\nuniform float uTime;";
    const [u] = analyze(src, "fragment").uniforms;
    expect(src.slice(u.nameAt, u.nameAt + u.name.length)).toBe("uTime");
  });

  it("keeps nameAt correct inside a pragma section", () => {
    const src = "#pragma vertex\nuniform vec2 uA;\n#pragma fragment\nuniform float uB;";
    for (const u of analyze(src).uniforms) {
      expect(src.slice(u.nameAt, u.nameAt + u.name.length)).toBe(u.name);
    }
  });
});

describe("analyze: initializers", () => {
  it("parses uniforms with inline initializers and flags them", () => {
    const { uniforms } = analyze("uniform float a = 1.0;\nuniform float b;", "fragment");
    expect(uniforms.map((u) => [u.name, u.hasInitializer])).toEqual([
      ["a", true],
      ["b", false],
    ]);
  });

  it("does not mistake identifiers inside an initializer for declarators", () => {
    const { uniforms } = analyze("uniform vec3 a = vec3(1.0, 0.5, 0.0), b;", "fragment");
    expect(uniforms.map((u) => [u.name, u.type, u.hasInitializer])).toEqual([
      ["a", "vec3", true],
      ["b", "vec3", false],
    ]);
  });

  it("handles array initializers", () => {
    const src = "uniform float a[2] = float[2](1.0, 2.0), b[] = float[](3.0);";
    const { uniforms } = analyze(src, "fragment");
    expect(uniforms.map((u) => [u.name, u.array, u.hasInitializer])).toEqual([
      ["a", 2, true],
      ["b", null, true],
    ]);
  });

  it("keeps nameAt correct with initializers and several declarators", () => {
    const src = "uniform vec2 first = vec2(1.0, 2.0), second, third = vec2(0.0);";
    for (const u of analyze(src, "fragment").uniforms) {
      expect(src.slice(u.nameAt, u.nameAt + u.name.length)).toBe(u.name);
    }
  });

  it("handles several initialized declarators in one statement", () => {
    const { uniforms } = analyze("uniform float a = 1.0, b = 2.0, c;", "fragment");
    expect(uniforms.map((u) => [u.name, u.hasInitializer])).toEqual([
      ["a", true],
      ["b", true],
      ["c", false],
    ]);
  });

  it("handles initializers spanning lines and containing comments", () => {
    const src = [
      "uniform vec3 a = vec3(",
      "  1.0, // red",
      "  /* green, with a comma, */ 0.5,",
      "  0.0",
      "), b;",
    ].join("\n");
    const { uniforms } = analyze(src, "fragment");
    expect(uniforms.map((u) => [u.name, u.hasInitializer])).toEqual([
      ["a", true],
      ["b", false],
    ]);
  });

  it("handles struct-typed uniforms with a constructor initializer", () => {
    const src = "struct L { float k; };\nuniform L uL = L(1.0);";
    const { uniforms } = analyze(src, "fragment");
    expect(uniforms.map((u) => [u.name, u.type, u.hasInitializer])).toEqual([["uL", "L", true]]);
  });

  it("keeps precision qualifiers working with initializers", () => {
    const { uniforms } = analyze("uniform highp float a = 1.0;", "fragment");
    expect(uniforms.map((u) => [u.name, u.type, u.hasInitializer])).toEqual([["a", "float", true]]);
  });

  it("does not report a problem for valid initializers", () => {
    const { problems } = analyze("uniform float a = 1.0, b[2] = float[2](1.0, 2.0);", "fragment");
    expect(problems).toEqual([]);
  });

  it("allows initializers in nested calls and whitespace around `=`", () => {
    const { uniforms } = analyze("uniform float a   =   max(min(1.0, 2.0), 0.5)  ;", "fragment");
    expect(uniforms.map((u) => u.name)).toEqual(["a"]);
  });
});

describe("analyze: attributes", () => {
  it("reads `attribute` and `in` in the vertex stage", () => {
    const { attributes } = analyze("attribute vec2 a;\nin vec3 b;", "vertex");
    expect(attributes.map((a) => [a.name, a.type])).toEqual([
      ["a", "vec2"],
      ["b", "vec3"],
    ]);
  });

  it("ignores attributes (and `in`) in the fragment stage", () => {
    expect(analyze("in vec2 vUv;", "fragment").attributes).toEqual([]);
  });

  it("only takes attributes from the vertex section of a .glsl file", () => {
    const src = "#pragma vertex\nattribute vec2 aPos;\n#pragma fragment\nvarying vec2 v;";
    expect(names(analyze(src).attributes)).toEqual(["aPos"]);
  });

  it("does not treat varyings as attributes", () => {
    expect(analyze("varying vec2 vUv;", "vertex").attributes).toEqual([]);
  });
});

describe("analyze: structs", () => {
  it("collects struct members", () => {
    const { structs } = analyze(
      "struct Light { vec3 position; vec3 color; float intensity; };",
      "fragment",
    );
    expect(structs.get("Light")!.map((m) => [m.name, m.type])).toEqual([
      ["position", "vec3"],
      ["color", "vec3"],
      ["intensity", "float"],
    ]);
  });

  it("supports array members and precision qualifiers", () => {
    const { structs } = analyze("struct S { highp float w[4]; vec2 a, b; };", "fragment");
    expect(structs.get("S")!.map((m) => [m.name, m.type, m.array])).toEqual([
      ["w", "float", 4],
      ["a", "vec2", undefined],
      ["b", "vec2", undefined],
    ]);
  });

  it("does not register a struct-typed uniform as a struct", () => {
    const { structs, uniforms } = analyze("struct L { float x; };\nuniform L uL;", "fragment");
    expect([...structs.keys()]).toEqual(["L"]);
    expect(uniforms.map((u) => [u.name, u.type])).toEqual([["uL", "L"]]);
  });

  it("records struct member offsets", () => {
    const src = "struct L {\n  vec3 color;\n};";
    const m = analyze(src, "fragment").structs.get("L")![0];
    expect(src.slice(m.nameAt, m.nameAt + 5)).toBe("color");
  });
});
