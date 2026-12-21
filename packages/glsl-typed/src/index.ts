// Thin WebGL program mapper. Types come from the content mapper; this reflects on the
// linked program (getActiveUniform/getActiveAttrib) to upload values by name.
import type {
  AttributeBinding,
  AttributeOptions,
  AttributeTypes,
  GL,
  Program,
  RenderArgs,
  Shader,
  ShaderSource,
  StageSource,
  NumericValue,
  UniformFields,
  UniformValue,
} from "./types.ts";
import {
  attributeKinds,
  isWebGL2,
  uniformKinds,
  type AttributeKind,
  type UniformKind,
} from "./gl-types.ts";

export type * from "./types.ts";

function build(gl: GL, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`${type === gl.VERTEX_SHADER ? "Vertex" : "Fragment"} shader error:\n${log}`);
  }
  return sh;
}

function flatten(v: NumericValue, out: number[] = []): number[] {
  if (typeof v === "number") {
    out.push(v);
  } else if (typeof v === "boolean") {
    out.push(v ? 1 : 0);
  } else {
    for (const x of v) {
      flatten(x, out);
    }
  }
  return out;
}

interface UniformInfo {
  loc: WebGLUniformLocation | null;
  type: UniformKind;
  /** Texture units owned by a sampler uniform: one per array element. */
  units: number[];
}

type Loc = WebGLUniformLocation | null;

export function compile<A extends AttributeTypes, U>(
  gl: GL,
  source: ShaderSource<A, U>,
): Program<A, U> {
  const prog = gl.createProgram()!;
  const vs = build(gl, gl.VERTEX_SHADER, source.vertex);
  const fs = build(gl, gl.FRAGMENT_SHADER, source.fragment);
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error("Program link error:\n" + gl.getProgramInfoLog(prog));
  }

  const gl2 = isWebGL2(gl) ? gl : null;

  const uniformTypes = uniformKinds(gl);
  const uniforms = new Map<string, UniformInfo>(); // "uLight.color" | "uPalette" -> info
  let nextUnit = 0;
  const uniformCount = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < uniformCount; i++) {
    const info = gl.getActiveUniform(prog, i)!;
    const type = uniformTypes.get(info.type);
    if (!type) {
      continue;
    }
    // A sampler array needs one texture unit per element.
    const units =
      type.kind === "sampler" ? Array.from({ length: info.size }, () => nextUnit++) : [];
    uniforms.set(info.name.replace(/\[0\]$/, ""), {
      loc: gl.getUniformLocation(prog, info.name),
      type,
      units,
    });
  }

  const attributeTypes = attributeKinds(gl);
  const attribs = new Map<string, AttributeKind & { loc: number }>();
  const attribCount = gl.getProgramParameter(prog, gl.ACTIVE_ATTRIBUTES) as number;
  for (let i = 0; i < attribCount; i++) {
    const info = gl.getActiveAttrib(prog, i)!;
    const kind = attributeTypes.get(info.type);
    if (kind) {
      attribs.set(info.name, { ...kind, loc: gl.getAttribLocation(prog, info.name) });
    }
  }

  // One typed uploader per component count, instead of indexing gl[`uniform${n}fv`] by string.
  const uploadFloats: Record<number, (loc: Loc, v: Float32Array) => void> = {
    1: (loc, v) => gl.uniform1fv(loc, v),
    2: (loc, v) => gl.uniform2fv(loc, v),
    3: (loc, v) => gl.uniform3fv(loc, v),
    4: (loc, v) => gl.uniform4fv(loc, v),
  };
  const uploadInts: Record<number, (loc: Loc, v: Int32Array) => void> = {
    1: (loc, v) => gl.uniform1iv(loc, v),
    2: (loc, v) => gl.uniform2iv(loc, v),
    3: (loc, v) => gl.uniform3iv(loc, v),
    4: (loc, v) => gl.uniform4iv(loc, v),
  };
  const uploadMatrices: Record<string, (loc: Loc, v: Float32Array) => void> = {
    "2x2": (loc, v) => gl.uniformMatrix2fv(loc, false, v),
    "3x3": (loc, v) => gl.uniformMatrix3fv(loc, false, v),
    "4x4": (loc, v) => gl.uniformMatrix4fv(loc, false, v),
  };

  // WebGL2 only: upload unsigned integer vectors and non-square matrices.
  const uploadUints: Record<number, (loc: Loc, v: Uint32Array) => void> = {};
  if (gl2) {
    uploadUints[1] = (loc, v) => gl2.uniform1uiv(loc, v);
    uploadUints[2] = (loc, v) => gl2.uniform2uiv(loc, v);
    uploadUints[3] = (loc, v) => gl2.uniform3uiv(loc, v);
    uploadUints[4] = (loc, v) => gl2.uniform4uiv(loc, v);
    uploadMatrices["2x3"] = (loc, v) => gl2.uniformMatrix2x3fv(loc, false, v);
    uploadMatrices["2x4"] = (loc, v) => gl2.uniformMatrix2x4fv(loc, false, v);
    uploadMatrices["3x2"] = (loc, v) => gl2.uniformMatrix3x2fv(loc, false, v);
    uploadMatrices["3x4"] = (loc, v) => gl2.uniformMatrix3x4fv(loc, false, v);
    uploadMatrices["4x2"] = (loc, v) => gl2.uniformMatrix4x2fv(loc, false, v);
    uploadMatrices["4x3"] = (loc, v) => gl2.uniformMatrix4x3fv(loc, false, v);
  }

  function upload(u: UniformInfo, value: UniformValue): void {
    const type = u.type;
    switch (type.kind) {
      case "float":
        uploadFloats[type.size](u.loc, new Float32Array(flatten(value as NumericValue)));
        break;
      case "int":
        uploadInts[type.size](u.loc, new Int32Array(flatten(value as NumericValue)));
        break;
      case "uint":
        uploadUints[type.size](u.loc, new Uint32Array(flatten(value as NumericValue)));
        break;
      case "matrix": {
        const data =
          value instanceof Float32Array ? value : new Float32Array(flatten(value as NumericValue));
        uploadMatrices[type.shape](u.loc, data);
        break;
      }
      case "sampler": {
        // A single texture, or an array of textures for `sampler2D t[N]`.
        const textures = (Array.isArray(value) ? value : [value]) as WebGLTexture[];
        textures.forEach((texture, i) => {
          gl.activeTexture(gl.TEXTURE0 + u.units[i]);
          gl.bindTexture(type.target, texture);
        });
        if (Array.isArray(value)) {
          gl.uniform1iv(u.loc, u.units.slice(0, textures.length));
        } else {
          gl.uniform1i(u.loc, u.units[0]);
        }
        break;
      }
    }
  }

  function walk(path: string, value: UniformValue | null | undefined): void {
    // e.g. an optional key explicitly set to undefined
    if (value == null) {
      return;
    }
    const leaf = uniforms.get(path);
    // known uniform
    if (leaf) {
      return upload(leaf, value);
    }
    if (Array.isArray(value)) {
      // array of structs
      (value as readonly UniformValue[]).forEach((v, i) => walk(`${path}[${i}]`, v));
    } else if (typeof value === "object") {
      const fields = value as UniformFields;
      for (const k in fields) {
        walk(`${path}.${k}`, fields[k]);
      }
    }
    // unknown names are ignored on purpose: "inactive" uniforms (declared but unused) are removed by the driver at link time
  }

  const program: Program<A, U> = {
    gl,
    handle: prog,
    use() {
      gl.useProgram(prog);
      return this;
    },
    set(values) {
      gl.useProgram(prog);
      for (const k in values) {
        walk(k, (values as UniformFields)[k]);
      }
      return this;
    },
    render({ uniforms: u, attributes, mode = gl.TRIANGLES, first = 0, count }: RenderArgs<A, U>) {
      gl.useProgram(prog);
      for (const k in u) {
        walk(k, (u as UniformFields)[k]);
      }
      for (const name in attributes) {
        const a = attribs.get(name);
        if (!a) {
          continue;
        }
        const b: AttributeBinding = attributes[name];
        const o: AttributeOptions = b instanceof WebGLBuffer ? { buffer: b } : b;
        gl.bindBuffer(gl.ARRAY_BUFFER, o.buffer);
        gl.enableVertexAttribArray(a.loc);
        if (a.kind === "float") {
          gl.vertexAttribPointer(
            a.loc,
            a.size,
            o.type ?? gl.FLOAT,
            !!o.normalized,
            o.stride ?? 0,
            o.offset ?? 0,
          );
        } else {
          // Integer attributes keep their integer values, so they can't go through vertexAttribPointer.
          const defaultType = a.kind === "int" ? gl.INT : gl.UNSIGNED_INT;
          gl2!.vertexAttribIPointer(
            a.loc,
            a.size,
            o.type ?? defaultType,
            o.stride ?? 0,
            o.offset ?? 0,
          );
        }
      }
      gl.drawArrays(mode, first, count);
    },
  };
  return program;
}

/**
 * Combine a vertex and a fragment stage. Attributes come from the vertex stage;
 * uniforms are the intersection, so a uniform declared in both stages with
 * different types becomes unusable (`never`) instead of silently picking one.
 */
export function link<A extends AttributeTypes, UV, UF>(
  vertex: StageSource<"vertex", A, UV>,
  fragment: StageSource<"fragment", AttributeTypes, UF>,
): Shader<A, UV & UF> {
  const source = { vertex: vertex.source, fragment: fragment.source };
  return { ...source, compile: (gl: GL) => compile(gl, source) };
}
