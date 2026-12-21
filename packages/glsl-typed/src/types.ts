// Types shared by the generated virtual modules (see mapper.ts) and the runtime.

/** Fixed-length readonly tuple: Tuple<number, 3> = readonly [number, number, number] */
export type Tuple<T, N extends number, R extends readonly T[] = []> = R["length"] extends N
  ? R
  : Tuple<T, N, readonly [...R, T]>;

export type Vec2 = Tuple<number, 2>;
export type Vec3 = Tuple<number, 3>;
export type Vec4 = Tuple<number, 4>;
export type IVec2 = Vec2;
export type IVec3 = Vec3;
export type IVec4 = Vec4;
export type BVec2 = Tuple<boolean, 2>;
export type BVec3 = Tuple<boolean, 3>;
export type BVec4 = Tuple<boolean, 4>;

export type Mat2 = Float32Array | Tuple<number, 4>;
export type Mat3 = Float32Array | Tuple<number, 9>;
export type Mat4 = Float32Array | Tuple<number, 16>;
export type Mat2x3 = Float32Array | Tuple<number, 6>;
export type Mat2x4 = Float32Array | Tuple<number, 8>;
export type Mat3x2 = Float32Array | Tuple<number, 6>;
export type Mat3x4 = Float32Array | Tuple<number, 12>;
export type Mat4x2 = Float32Array | Tuple<number, 8>;
export type Mat4x3 = Float32Array | Tuple<number, 12>;

/** Texture units are assigned automatically; just pass the texture. */
export type Sampler = WebGLTexture & object; // `& object` because WebGLTexture is empty and accepts numbers

/** Numbers and booleans, in any nesting of arrays/typed arrays: what `vecN`, `matN`, `T[]` etc. accept at runtime. */
export type NumericValue = number | boolean | Float32Array | Int32Array | readonly NumericValue[];

/** Everything a uniform (or a struct / array of structs of uniforms) can be set to at runtime. */
export type UniformValue = NumericValue | Sampler | UniformFields | readonly UniformValue[];
export interface UniformFields {
  readonly [field: string]: UniformValue;
}

export type AttributeType =
  | "float"
  | "vec2"
  | "vec3"
  | "vec4"
  | "int"
  | "ivec2"
  | "ivec3"
  | "ivec4"
  | "uint"
  | "uvec2"
  | "uvec3"
  | "uvec4";
export type AttributeTypes = { readonly [name: string]: AttributeType };

/** What `import shader from "./x.glsl"` gives you. Generics are phantom: types only. */
export interface ShaderSource<A extends AttributeTypes = AttributeTypes, U = unknown> {
  readonly vertex: string;
  readonly fragment: string;
  /** @internal phantom field so A and U survive inference */
  readonly __types?: { attributes: A; uniforms: U };
}

export type GL = WebGLRenderingContext | WebGL2RenderingContext;

/** A complete program: what a `.glsl` file with both pragmas (or `link(vert, frag)`) gives you. */
export type Shader<A extends AttributeTypes, U> = ShaderSource<A, U> & {
  compile(gl: GL): Program<A, U>;
};

/** One stage: what a `.vert` or `.frag` file gives you. */
export interface StageSource<S extends "vertex" | "fragment", A extends AttributeTypes, U> {
  readonly stage: S;
  readonly source: string;
  /** @internal phantom field so A and U survive inference */
  readonly __types?: { attributes: A; uniforms: U };
}

export type UniformsOf<S> = S extends ShaderSource<AttributeTypes, infer U> ? U : never;
export type AttributesOf<S> = S extends ShaderSource<infer A, unknown> ? A : never;

export interface AttributeOptions {
  buffer: WebGLBuffer;
  /** bytes between consecutive vertices (default 0 = tightly packed) */
  stride?: number;
  /** byte offset of the first element (default 0) */
  offset?: number;
  /** Float attributes only; integer attributes are never normalized. */
  normalized?: boolean;
  /**
   * GL component type. Default: gl.FLOAT for float attributes, gl.INT / gl.UNSIGNED_INT for
   * int / uint attributes.
   */
  type?: GLenum;
}
export type AttributeBinding = WebGLBuffer | AttributeOptions;

export interface RenderArgs<A extends AttributeTypes, U> {
  /** Every uniform the shader declares must be supplied. */
  uniforms: U;
  /** Every vertex attribute the shader declares must be bound. */
  attributes: { [K in keyof A]: AttributeBinding };
  /** default: gl.TRIANGLES */
  mode?: GLenum;
  first?: number;
  count: number;
}

export interface Program<A extends AttributeTypes, U> {
  readonly gl: WebGLRenderingContext | WebGL2RenderingContext;
  readonly handle: WebGLProgram;
  use(): this;
  /** Set a subset of uniforms (struct members may be partial too). */
  set(values: DeepPartial<U>): this;
  /** Set uniforms + bind attributes + draw, all checked against the shader. */
  render(args: RenderArgs<A, U>): void;
}

// WebGLTexture is an empty interface in lib.dom, so everything "extends" it.
// Treat anything with no keys (textures) as a leaf instead.
export type DeepPartial<T> = T extends readonly unknown[] | Float32Array
  ? T
  : T extends object
    ? keyof T extends never
      ? T
      : { [K in keyof T]?: DeepPartial<T[K]> }
    : T;
