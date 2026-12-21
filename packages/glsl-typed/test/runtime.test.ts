import { describe, expect, it, vi } from "vitest";
import { compile, link } from "../src/index.ts";
import { CONST as C, FakeBuffer, createGL } from "./gl-mock.ts";

const src = { vertex: "VERT", fragment: "FRAG" };

describe("compile", () => {
  it("compiles, attaches and links both stages", () => {
    const gl = createGL();
    const p = compile(gl, src);
    expect(gl.shaderSource).toHaveBeenCalledWith(expect.anything(), "VERT");
    expect(gl.shaderSource).toHaveBeenCalledWith(expect.anything(), "FRAG");
    expect(gl.attachShader).toHaveBeenCalledTimes(2);
    expect(gl.linkProgram).toHaveBeenCalled();
    expect(p.gl).toBe(gl);
    expect(p.handle).toEqual({ prog: true });
  });

  it("throws with the info log when a shader fails to compile", () => {
    expect(() => compile(createGL({ compileOk: false }), src)).toThrow(
      /Vertex shader error:\nBAD SHADER/,
    );
  });

  it("throws with the info log when linking fails", () => {
    expect(() => compile(createGL({ linkOk: false }), src)).toThrow(
      /Program link error:\nBAD LINK/,
    );
  });
});

function make(uniforms: { name: string; type: number; size?: number }[], webgl2 = false) {
  const gl = createGL({ uniforms, webgl2 });
  return { gl, p: compile(gl, src) };
}

describe("uniform upload", () => {
  it("uploads floats and vectors with uniform{n}fv", () => {
    const { gl, p } = make([
      { name: "a", type: C.FLOAT_VEC2 },
      { name: "b", type: C.FLOAT_VEC3 },
      { name: "c", type: C.FLOAT_VEC4 },
    ]);
    p.set({ a: [1, 2], b: [1, 2, 3], c: [1, 2, 3, 4] });
    expect(gl.uniform2fv).toHaveBeenCalledWith({ loc: "a" }, new Float32Array([1, 2]));
    expect(gl.uniform3fv).toHaveBeenCalledWith({ loc: "b" }, new Float32Array([1, 2, 3]));
    expect(gl.uniform4fv).toHaveBeenCalledWith({ loc: "c" }, new Float32Array([1, 2, 3, 4]));
  });

  it("uploads a scalar float", () => {
    const { gl, p } = make([{ name: "t", type: C.FLOAT }]);
    p.set({ t: 0.5 });
    expect(gl.uniform1fv).toHaveBeenCalledWith({ loc: "t" }, new Float32Array([0.5]));
  });

  it("uploads ints and booleans via uniform{n}iv", () => {
    const { gl, p } = make([
      { name: "i", type: C.INT },
      { name: "b", type: C.BOOL_VEC2 },
    ]);
    p.set({ i: 3, b: [true, false] });
    expect(gl.uniform1iv).toHaveBeenCalledWith({ loc: "i" }, new Int32Array([3]));
    expect(gl.uniform2iv).toHaveBeenCalledWith({ loc: "b" }, new Int32Array([1, 0]));
  });

  it("uploads matrices from nested arrays or Float32Array without transposing", () => {
    const { gl, p } = make([{ name: "m", type: C.FLOAT_MAT2 }]);
    p.set({ m: [1, 2, 3, 4] });
    expect(gl.uniformMatrix2fv).toHaveBeenLastCalledWith(
      { loc: "m" },
      false,
      new Float32Array([1, 2, 3, 4]),
    );
    const f = new Float32Array([5, 6, 7, 8]);
    p.set({ m: f });
    expect(vi.mocked(gl.uniformMatrix2fv).mock.lastCall![2]).toBe(f);
  });

  it("flattens arrays of vectors and strips the [0] suffix from active names", () => {
    const { gl, p } = make([{ name: "pal[0]", type: C.FLOAT_VEC3, size: 3 }]);
    p.set({
      pal: [
        [1, 2, 3],
        [4, 5, 6],
        [7, 8, 9],
      ],
    });
    expect(gl.getUniformLocation).toHaveBeenCalledWith(expect.anything(), "pal[0]");
    expect(gl.uniform3fv).toHaveBeenCalledWith(
      { loc: "pal[0]" },
      new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]),
    );
  });

  it("walks struct members using dotted names", () => {
    const { gl, p } = make([
      { name: "uLight.color", type: C.FLOAT_VEC3 },
      { name: "uLight.intensity", type: C.FLOAT },
    ]);
    p.set({ uLight: { color: [1, 1, 1], intensity: 2 } });
    expect(gl.uniform3fv).toHaveBeenCalledWith(
      { loc: "uLight.color" },
      new Float32Array([1, 1, 1]),
    );
    expect(gl.uniform1fv).toHaveBeenCalledWith({ loc: "uLight.intensity" }, new Float32Array([2]));
  });

  it("supports partial struct updates", () => {
    const { gl, p } = make([
      { name: "L.color", type: C.FLOAT_VEC3 },
      { name: "L.intensity", type: C.FLOAT },
    ]);
    p.set({ L: { intensity: 3 } });
    expect(gl.uniform3fv).not.toHaveBeenCalled();
    expect(gl.uniform1fv).toHaveBeenCalledTimes(1);
  });

  it("walks arrays of structs with indexed names", () => {
    const { gl, p } = make([
      { name: "ls[0].k", type: C.FLOAT },
      { name: "ls[1].k", type: C.FLOAT },
    ]);
    p.set({ ls: [{ k: 1 }, { k: 2 }] });
    expect(gl.uniform1fv).toHaveBeenCalledWith({ loc: "ls[0].k" }, new Float32Array([1]));
    expect(gl.uniform1fv).toHaveBeenCalledWith({ loc: "ls[1].k" }, new Float32Array([2]));
  });

  it("only uploads the uniforms that were provided, leaving shader defaults alone", () => {
    const { gl, p } = make([
      { name: "uGain", type: C.FLOAT },
      { name: "uTint", type: C.FLOAT_VEC3 },
    ]);
    p.render({ uniforms: { uTint: [1, 0, 0] }, attributes: {}, count: 3 });
    expect(gl.uniform3fv).toHaveBeenCalledTimes(1);
    expect(gl.uniform1fv).not.toHaveBeenCalled();
  });

  it("treats an optional uniform explicitly set to undefined as not provided", () => {
    const { gl, p } = make([{ name: "uGain", type: C.FLOAT }]);
    expect(() => p.set({ uGain: undefined })).not.toThrow();
    expect(gl.uniform1fv).not.toHaveBeenCalled();
  });

  it("silently ignores uniforms the driver optimised away", () => {
    const { gl, p } = make([]);
    expect(() => p.set({ gone: 1, alsoGone: { x: [1, 2] } })).not.toThrow();
    expect(gl.uniform1fv).not.toHaveBeenCalled();
  });

  it("assigns texture units automatically, in declaration order", () => {
    const { gl, p } = make([
      { name: "a", type: C.SAMPLER_2D },
      { name: "b", type: C.SAMPLER_CUBE },
    ]);
    const ta = { tex: "a" },
      tb = { tex: "b" };
    p.set({ a: ta, b: tb });
    expect(gl.activeTexture).toHaveBeenCalledWith(C.TEXTURE0 + 0);
    expect(gl.bindTexture).toHaveBeenCalledWith(C.TEXTURE_2D, ta);
    expect(gl.uniform1i).toHaveBeenCalledWith({ loc: "a" }, 0);
    expect(gl.activeTexture).toHaveBeenCalledWith(C.TEXTURE0 + 1);
    expect(gl.bindTexture).toHaveBeenCalledWith(C.TEXTURE_CUBE_MAP, tb);
    expect(gl.uniform1i).toHaveBeenCalledWith({ loc: "b" }, 1);
  });

  it("set() uses the program and is chainable", () => {
    const { gl, p } = make([]);
    expect(p.set({})).toBe(p);
    expect(gl.useProgram).toHaveBeenCalledWith({ prog: true });
    expect(p.use()).toBe(p);
  });
});

describe("WebGL 2 uniform types", () => {
  it("uploads uint and uvec uniforms as unsigned integers", () => {
    const { gl, p } = make(
      [
        { name: "n", type: C.UNSIGNED_INT },
        { name: "v", type: C.UNSIGNED_INT_VEC3 },
      ],
      true,
    );
    p.set({ n: 7, v: [1, 2, 3] });
    expect(gl.uniform1uiv).toHaveBeenCalledWith({ loc: "n" }, new Uint32Array([7]));
    expect(gl.uniform3uiv).toHaveBeenCalledWith({ loc: "v" }, new Uint32Array([1, 2, 3]));
  });

  it.each([
    ["FLOAT_MAT2x3", "uniformMatrix2x3fv", 6],
    ["FLOAT_MAT2x4", "uniformMatrix2x4fv", 8],
    ["FLOAT_MAT3x2", "uniformMatrix3x2fv", 6],
    ["FLOAT_MAT3x4", "uniformMatrix3x4fv", 12],
    ["FLOAT_MAT4x2", "uniformMatrix4x2fv", 8],
    ["FLOAT_MAT4x3", "uniformMatrix4x3fv", 12],
  ] as const)("uploads %s with %s", (glType, method, length) => {
    const { gl, p } = make([{ name: "m", type: C[glType] }], true);
    const values = Array.from({ length }, (_, i) => i);
    p.set({ m: values });
    expect(vi.mocked(gl[method]).mock.lastCall).toEqual([
      { loc: "m" },
      false,
      new Float32Array(values),
    ]);
  });

  it("binds 3D and 2D array textures to their own targets", () => {
    const { gl, p } = make(
      [
        { name: "vol", type: C.SAMPLER_3D },
        { name: "layers", type: C.SAMPLER_2D_ARRAY },
      ],
      true,
    );
    const volume = { tex: "vol" };
    const layers = { tex: "layers" };
    p.set({ vol: volume, layers });
    expect(gl.bindTexture).toHaveBeenCalledWith(C.TEXTURE_3D, volume);
    expect(gl.bindTexture).toHaveBeenCalledWith(C.TEXTURE_2D_ARRAY, layers);
    expect(gl.uniform1i).toHaveBeenCalledWith({ loc: "vol" }, 0);
    expect(gl.uniform1i).toHaveBeenCalledWith({ loc: "layers" }, 1);
  });

  it("ignores WebGL 2 uniform types on a WebGL 1 context (no such constants or functions)", () => {
    const { gl, p } = make([{ name: "n", type: C.UNSIGNED_INT }]);
    expect(() => p.set({ n: 1 })).not.toThrow();
    expect(gl.uniform1uiv).toBeUndefined();
  });
});

describe("sampler arrays", () => {
  it("gives each element its own texture unit and uploads the unit list", () => {
    const { gl, p } = make([
      { name: "a[0]", type: C.SAMPLER_2D, size: 3 },
      { name: "b", type: C.SAMPLER_2D },
    ]);
    const [t0, t1, t2] = [{ t: 0 }, { t: 1 }, { t: 2 }];
    const single = { t: "b" };
    p.set({ a: [t0, t1, t2], b: single });
    expect(gl.bindTexture).toHaveBeenCalledWith(C.TEXTURE_2D, t0);
    expect(gl.bindTexture).toHaveBeenCalledWith(C.TEXTURE_2D, t2);
    expect(gl.activeTexture).toHaveBeenCalledWith(C.TEXTURE0 + 2);
    expect(gl.uniform1iv).toHaveBeenCalledWith({ loc: "a[0]" }, [0, 1, 2]);
    // the next sampler continues after the array's units
    expect(gl.uniform1i).toHaveBeenCalledWith({ loc: "b" }, 3);
  });
});

describe("integer attributes", () => {
  const ints = [
    { name: "aIndex", type: C.INT },
    { name: "aIds", type: C.UNSIGNED_INT_VEC2 },
    { name: "aPos", type: C.FLOAT_VEC2 },
  ];

  it("binds int and uint attributes with vertexAttribIPointer", () => {
    const gl = createGL({ attribs: ints, webgl2: true });
    const buffer = new FakeBuffer();
    compile(gl, src).render({
      uniforms: {},
      attributes: { aIndex: buffer, aIds: { buffer, stride: 8, offset: 4 }, aPos: buffer },
      count: 3,
    });
    expect(gl.vertexAttribIPointer).toHaveBeenCalledWith(0, 1, C.INT, 0, 0);
    expect(gl.vertexAttribIPointer).toHaveBeenCalledWith(1, 2, C.UNSIGNED_INT, 8, 4);
    // floats still go through vertexAttribPointer, with their default type
    expect(gl.vertexAttribPointer).toHaveBeenCalledTimes(1);
    expect(gl.vertexAttribPointer).toHaveBeenCalledWith(2, 2, C.FLOAT, false, 0, 0);
  });

  it("lets the caller choose the integer component type", () => {
    const gl = createGL({ attribs: [{ name: "aIndex", type: C.INT }], webgl2: true });
    compile(gl, src).render({
      uniforms: {},
      attributes: { aIndex: { buffer: new FakeBuffer(), type: 5121 } },
      count: 1,
    });
    expect(gl.vertexAttribIPointer).toHaveBeenCalledWith(0, 1, 5121, 0, 0);
  });

  it("does not bind attributes of types it cannot drive (e.g. matrices) instead of guessing", () => {
    const gl = createGL({ attribs: [{ name: "aMat", type: 999 }] });
    compile(gl, src).render({ uniforms: {}, attributes: { aMat: new FakeBuffer() }, count: 1 });
    expect(gl.enableVertexAttribArray).not.toHaveBeenCalled();
  });
});

describe("render", () => {
  const attribs = [
    { name: "aPos", type: C.FLOAT_VEC2 },
    { name: "aCol", type: C.FLOAT_VEC4 },
  ];

  it("uploads uniforms, binds attributes and draws", () => {
    const gl = createGL({ uniforms: [{ name: "t", type: C.FLOAT }], attribs });
    const p = compile(gl, src);
    const buf = new FakeBuffer();
    p.render({ uniforms: { t: 1 }, attributes: { aPos: buf }, count: 3 });
    expect(gl.uniform1fv).toHaveBeenCalled();
    expect(gl.bindBuffer).toHaveBeenCalledWith(C.ARRAY_BUFFER, buf);
    expect(gl.enableVertexAttribArray).toHaveBeenCalledWith(0);
    expect(gl.vertexAttribPointer).toHaveBeenCalledWith(0, 2, C.FLOAT, false, 0, 0);
    expect(gl.drawArrays).toHaveBeenCalledWith(C.TRIANGLES, 0, 3);
  });

  it("takes component count from the GLSL attribute type", () => {
    const gl = createGL({ attribs });
    compile(gl, src).render({ uniforms: {}, attributes: { aCol: new FakeBuffer() }, count: 1 });
    expect(gl.vertexAttribPointer).toHaveBeenCalledWith(1, 4, C.FLOAT, false, 0, 0);
  });

  it("honours AttributeOptions, mode and first", () => {
    const gl = createGL({ attribs });
    const buffer = new FakeBuffer();
    compile(gl, src).render({
      uniforms: {},
      count: 6,
      first: 2,
      mode: 5,
      attributes: { aPos: { buffer, stride: 16, offset: 8, normalized: true, type: 1234 } },
    });
    expect(gl.vertexAttribPointer).toHaveBeenCalledWith(0, 2, 1234, true, 16, 8);
    expect(gl.drawArrays).toHaveBeenCalledWith(5, 2, 6);
  });

  it("skips attributes that are not active in the program", () => {
    const gl = createGL({ attribs });
    compile(gl, src).render({ uniforms: {}, attributes: { unused: new FakeBuffer() }, count: 1 });
    expect(gl.enableVertexAttribArray).not.toHaveBeenCalled();
    expect(gl.drawArrays).toHaveBeenCalled();
  });
});

describe("link", () => {
  it("combines stage sources into a shader with compile()", () => {
    const shader = link({ stage: "vertex", source: "V" }, { stage: "fragment", source: "F" });
    expect(shader.vertex).toBe("V");
    expect(shader.fragment).toBe("F");
    const gl = createGL();
    expect(shader.compile(gl).handle).toEqual({ prog: true });
    expect(gl.shaderSource).toHaveBeenCalledWith(expect.anything(), "V");
  });
});
