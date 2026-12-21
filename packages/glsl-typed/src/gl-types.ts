// Which GL "active uniform / active attribute" type enums the runtime knows how to drive.
// WebGL 2 only enums are registered only when the context really is WebGL 2, because the
// constants don't exist on a WebGL 1 context.
import type { GL } from "./types.ts";

/** How a uniform's value is uploaded. */
export type UniformKind =
  | { kind: "float" | "int" | "uint"; size: number }
  /** `shape` is "<columns>x<rows>", e.g. "4x4" for mat4, "2x3" for mat2x3. */
  | { kind: "matrix"; shape: string }
  | { kind: "sampler"; target: number };

/** How a vertex attribute is bound. Integer kinds need vertexAttribIPointer (WebGL 2). */
export interface AttributeKind {
  kind: "float" | "int" | "uint";
  size: number;
}

/**
 * Whether `gl` is a WebGL 2 context.
 *
 * This deliberately avoids `typeof WebGL2RenderingContext !== "undefined" && gl instanceof
 * WebGL2RenderingContext`. `typeof` only tells us the class exists in *this* realm, and
 * `instanceof` compares against this realm's copy of it. Every window, iframe and popup has its
 * own copy, so a genuine WebGL 2 context created by another realm's canvas is not an `instanceof`
 * ours. The check would then return `false` without any error, and every WebGL 2 type
 * (uint, non-square matrices, 3D samplers, integer attributes) would be silently skipped.
 *
 * The string tag comes from the WebIDL spec, not from object identity, so it is the same in
 * every realm. Headless GL libraries and test mocks only need to set `Symbol.toStringTag`.
 */
export function isWebGL2(gl: GL): gl is WebGL2RenderingContext {
  return Object.prototype.toString.call(gl) === "[object WebGL2RenderingContext]";
}

const float = (size: number): UniformKind => ({ kind: "float", size });
const int = (size: number): UniformKind => ({ kind: "int", size });
const uint = (size: number): UniformKind => ({ kind: "uint", size });
const matrix = (shape: string): UniformKind => ({ kind: "matrix", shape });
const sampler = (target: number): UniformKind => ({ kind: "sampler", target });

export function uniformKinds(gl: GL): Map<number, UniformKind> {
  // prettier-ignore
  const kinds = new Map<number, UniformKind>([
    [gl.FLOAT, float(1)], [gl.FLOAT_VEC2, float(2)], [gl.FLOAT_VEC3, float(3)], [gl.FLOAT_VEC4, float(4)],
    [gl.INT, int(1)], [gl.INT_VEC2, int(2)], [gl.INT_VEC3, int(3)], [gl.INT_VEC4, int(4)],
    [gl.BOOL, int(1)], [gl.BOOL_VEC2, int(2)], [gl.BOOL_VEC3, int(3)], [gl.BOOL_VEC4, int(4)],
    [gl.FLOAT_MAT2, matrix("2x2")], [gl.FLOAT_MAT3, matrix("3x3")], [gl.FLOAT_MAT4, matrix("4x4")],
    [gl.SAMPLER_2D, sampler(gl.TEXTURE_2D)], [gl.SAMPLER_CUBE, sampler(gl.TEXTURE_CUBE_MAP)],
  ]);

  if (isWebGL2(gl)) {
    // prettier-ignore
    const webgl2: [number, UniformKind][] = [
      [gl.UNSIGNED_INT, uint(1)], [gl.UNSIGNED_INT_VEC2, uint(2)],
      [gl.UNSIGNED_INT_VEC3, uint(3)], [gl.UNSIGNED_INT_VEC4, uint(4)],
      [gl.FLOAT_MAT2x3, matrix("2x3")], [gl.FLOAT_MAT2x4, matrix("2x4")],
      [gl.FLOAT_MAT3x2, matrix("3x2")], [gl.FLOAT_MAT3x4, matrix("3x4")],
      [gl.FLOAT_MAT4x2, matrix("4x2")], [gl.FLOAT_MAT4x3, matrix("4x3")],
      [gl.SAMPLER_3D, sampler(gl.TEXTURE_3D)], [gl.SAMPLER_2D_ARRAY, sampler(gl.TEXTURE_2D_ARRAY)],
    ];
    for (const [type, kind] of webgl2) {
      kinds.set(type, kind);
    }
  }
  return kinds;
}

export function attributeKinds(gl: GL): Map<number, AttributeKind> {
  // prettier-ignore
  const kinds = new Map<number, AttributeKind>([
    [gl.FLOAT, { kind: "float", size: 1 }], [gl.FLOAT_VEC2, { kind: "float", size: 2 }],
    [gl.FLOAT_VEC3, { kind: "float", size: 3 }], [gl.FLOAT_VEC4, { kind: "float", size: 4 }],
  ]);

  if (isWebGL2(gl)) {
    // prettier-ignore
    const webgl2: [number, AttributeKind][] = [
      [gl.INT, { kind: "int", size: 1 }], [gl.INT_VEC2, { kind: "int", size: 2 }],
      [gl.INT_VEC3, { kind: "int", size: 3 }], [gl.INT_VEC4, { kind: "int", size: 4 }],
      [gl.UNSIGNED_INT, { kind: "uint", size: 1 }], [gl.UNSIGNED_INT_VEC2, { kind: "uint", size: 2 }],
      [gl.UNSIGNED_INT_VEC3, { kind: "uint", size: 3 }], [gl.UNSIGNED_INT_VEC4, { kind: "uint", size: 4 }],
    ];
    for (const [type, kind] of webgl2) {
      kinds.set(type, kind);
    }
  }
  return kinds;
}
