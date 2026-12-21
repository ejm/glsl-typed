// GLSL -> virtual TS module transform.
import { analyze, type Decl, type Stage } from "./parse.ts";
import path from "node:path";
import { debuglog } from "node:util";

const debug = debuglog("glsl-typed:transform");

// ---------- GLSL type -> TS type ----------
type TsType =
  | { text: string; struct?: undefined }
  | { struct: Decl[]; name: string; seen: Set<string>; text?: undefined };
type Structs = Map<string, Decl[]>;
type Mapping = [genAt: number, genLen: number, srcAt: number, srcLen: number, flags: number];

interface Builder {
  text: string;
  mappings: Mapping[];
}

function glslToTs(type: string, structs: Structs, seen: Set<string> = new Set()): TsType {
  if (type === "float" || type === "int" || type === "uint") {
    return { text: "number" };
  }
  if (type === "bool") {
    return { text: "boolean" };
  }

  const vec = /^(vec|ivec|uvec|bvec)([234])$/.exec(type);
  if (vec) {
    const [, prefix, size] = vec;
    const name = prefix === "bvec" ? "BVec" : prefix === "vec" ? "Vec" : "IVec";
    return { text: `G.${name}${size}` };
  }

  const mat = /^mat([234])(?:x([234]))?$/.exec(type);
  if (mat) {
    const [, cols, rows] = mat;
    const suffix = rows && rows !== cols ? `x${rows}` : ""; // matNxN is just matN
    return { text: `G.Mat${cols}${suffix}` };
  }

  if (/^sampler(2D|Cube|3D|2DArray)$/.test(type)) {
    return { text: "G.Sampler" };
  }

  const struct = structs.get(type);
  if (struct && !seen.has(type)) {
    return { struct, name: type, seen: new Set(seen).add(type) };
  }
  return { text: "unknown" };
}

/**
 * Emit `{ name: Type; ... }` with span mappings back to the original names.
 * `out` is a builder: { text, mappings }.
 */
function emitObject(
  out: Builder,
  decls: Decl[],
  structs: Structs,
  indent: number,
  seen: Set<string>,
  readonly: boolean,
): void {
  out.text += "{\n";
  const pad = "  ".repeat(indent + 1);
  for (const d of decls) {
    out.text += pad + (readonly ? "readonly " : "");
    // Map the property name verbatim back to its declaration in the .glsl file.
    out.mappings.push([out.text.length, d.name.length, d.nameAt, d.name.length, 0]);
    // Uniforms with an initializer already have a value, so setting them is optional.
    out.text += d.name + (d.hasInitializer ? "?: " : ": ");
    emitType(out, d, structs, indent + 1, seen);
    out.text += ";\n";
  }
  out.text += "  ".repeat(indent) + "}";
}

function emitType(
  out: Builder,
  d: Decl,
  structs: Structs,
  indent: number,
  seen: Set<string>,
): void {
  const t = glslToTs(d.type, structs, seen);
  const emitElement = () => {
    if (t.struct) {
      emitObject(out, t.struct, structs, indent, t.seen, false);
    } else {
      out.text += t.text;
    }
  };

  if (d.array === undefined) {
    emitElement();
    return;
  }

  const isFixedSize = typeof d.array === "number" && d.array > 0 && d.array <= 64;
  if (isFixedSize) {
    out.text += "G.Tuple<";
    emitElement();
    out.text += `, ${d.array}>`;
  } else {
    out.text += "readonly (";
    emitElement();
    out.text += ")[]";
  }
}

const STAGE_BY_EXT: Record<string, Stage> = {
  ".vert": "vertex",
  ".frag": "fragment",
};

export interface TransformResult {
  text: string;
  extension: ".ts";
  mappings: Mapping[];
}

export function transform(content: string, fileName?: string): TransformResult {
  const stage = STAGE_BY_EXT[path.extname(fileName ?? "").toLowerCase()]; // undefined for .glsl programs
  const { structs, uniforms, attributes, problems } = analyze(content, stage);
  const out: Builder = { text: `import type * as G from "glsl-typed";\n\n`, mappings: [] };

  out.text += "export type Attributes = {\n";
  for (const a of attributes) {
    out.text += "  readonly ";
    out.mappings.push([out.text.length, a.name.length, a.nameAt, a.name.length, 0]);
    out.text += `${a.name}: ${JSON.stringify(a.type)};\n`;
  }
  out.text += "};\n\n";

  out.text += "export type Uniforms = ";
  emitObject(out, uniforms, structs, 0, new Set(), true);
  out.text += ";\n\n";

  for (const p of problems) {
    debug("problem", p);
  }
  const shaderType = stage
    ? `G.StageSource<${JSON.stringify(stage)}, Attributes, Uniforms>`
    : "G.Shader<Attributes, Uniforms>";
  out.text += `declare const shader: ${shaderType};\nexport default shader;\n`;
  return { text: out.text, extension: ".ts", mappings: out.mappings };
}
