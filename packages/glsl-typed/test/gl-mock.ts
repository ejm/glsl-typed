// Minimal fake WebGL context that records calls. Enough for index.js to compile/link/draw.
import { vi } from "vitest";

export const CONST = {
  VERTEX_SHADER: 1,
  FRAGMENT_SHADER: 2,
  COMPILE_STATUS: 3,
  LINK_STATUS: 4,
  ACTIVE_UNIFORMS: 5,
  ACTIVE_ATTRIBUTES: 6,
  ARRAY_BUFFER: 7,
  TRIANGLES: 8,
  FLOAT: 9,
  TEXTURE0: 100,
  TEXTURE_2D: 101,
  TEXTURE_CUBE_MAP: 102,
  FLOAT_VEC2: 11,
  FLOAT_VEC3: 12,
  FLOAT_VEC4: 13,
  INT: 14,
  INT_VEC2: 15,
  INT_VEC3: 16,
  INT_VEC4: 17,
  BOOL: 18,
  BOOL_VEC2: 19,
  BOOL_VEC3: 20,
  BOOL_VEC4: 21,
  FLOAT_MAT2: 22,
  FLOAT_MAT3: 23,
  FLOAT_MAT4: 24,
  SAMPLER_2D: 25,
  SAMPLER_CUBE: 26,
  // WebGL 2 only in a real context; the mock always has the constants but only registers
  // the WebGL 2 functions when `webgl2: true`, which is what the runtime keys off.
  UNSIGNED_INT: 30,
  UNSIGNED_INT_VEC2: 31,
  UNSIGNED_INT_VEC3: 32,
  UNSIGNED_INT_VEC4: 33,
  FLOAT_MAT2x3: 34,
  FLOAT_MAT2x4: 35,
  FLOAT_MAT3x2: 36,
  FLOAT_MAT3x4: 37,
  FLOAT_MAT4x2: 38,
  FLOAT_MAT4x3: 39,
  SAMPLER_3D: 40,
  SAMPLER_2D_ARRAY: 41,
  TEXTURE_3D: 103,
  TEXTURE_2D_ARRAY: 104,
};
// `FLOAT` clashes between the "type enum for float uniform" and "vertex attrib type"; both are 9 here.

// Stand-in for the global WebGLBuffer, so `instanceof WebGLBuffer` works in the runtime.
// oxlint-disable-next-line typescript/no-extraneous-class
export class FakeBuffer {}

interface Cfg {
  uniforms?: { name: string; type: number; size?: number }[];
  attribs?: { name: string; type: number }[];
  compileOk?: boolean;
  linkOk?: boolean;
  /** Register the WebGL 2 only functions (uint uniforms, non-square matrices, integer attributes). */
  webgl2?: boolean;
}

export function createGL({
  uniforms = [],
  attribs = [],
  compileOk = true,
  linkOk = true,
  webgl2 = false,
}: Cfg = {}): WebGL2RenderingContext {
  (globalThis as any).WebGLBuffer = FakeBuffer;
  const gl: Record<string, unknown> = {
    ...CONST,
    // What the runtime keys off to tell WebGL 2 from WebGL 1 (see isWebGL2 in src/gl-types.ts).
    [Symbol.toStringTag]: webgl2 ? "WebGL2RenderingContext" : "WebGLRenderingContext",
  };
  const fn = (name: string, impl: (...a: any[]) => unknown = () => undefined) =>
    (gl[name] = vi.fn<(...a: any[]) => unknown>(impl));
  fn("createShader", (t) => ({ t }));
  fn("shaderSource");
  fn("compileShader");
  fn("deleteShader");
  fn("getShaderParameter", () => compileOk);
  fn("getShaderInfoLog", () => "BAD SHADER");
  fn("createProgram", () => ({ prog: true }));
  fn("attachShader");
  fn("linkProgram");
  fn("getProgramParameter", (_p, what) =>
    what === CONST.LINK_STATUS
      ? linkOk
      : what === CONST.ACTIVE_UNIFORMS
        ? uniforms.length
        : attribs.length,
  );
  fn("getProgramInfoLog", () => "BAD LINK");
  fn("getActiveUniform", (_p, i) => ({ size: 1, ...uniforms[i] }));
  fn("getUniformLocation", (_p, name) => ({ loc: name }));
  fn("getActiveAttrib", (_p, i) => attribs[i]);
  fn("getAttribLocation", (_p, name) => attribs.findIndex((a) => a.name === name));
  fn("useProgram");
  fn("activeTexture");
  fn("bindTexture");
  fn("bindBuffer");
  fn("enableVertexAttribArray");
  fn("vertexAttribPointer");
  fn("drawArrays");
  for (const n of [1, 2, 3, 4]) {
    fn(`uniform${n}fv`);
    fn(`uniform${n}iv`);
  }
  for (const n of [2, 3, 4]) {
    fn(`uniformMatrix${n}fv`);
  }
  fn("uniform1i");
  if (webgl2) {
    for (const n of [1, 2, 3, 4]) {
      fn(`uniform${n}uiv`);
    }
    for (const shape of ["2x3", "2x4", "3x2", "3x4", "4x2", "4x3"]) {
      fn(`uniformMatrix${shape}fv`);
    }
    fn("vertexAttribIPointer");
  }
  // Typed as the superset so tests can assert on WebGL 2 methods; WebGL 1 mocks simply lack them.
  return gl as unknown as WebGL2RenderingContext;
}
