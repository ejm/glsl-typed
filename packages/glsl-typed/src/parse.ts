// Minimal GLSL declaration scanner. Shared by the content mapper (types)
// and the Vite plugin (runtime source). Not a full GLSL parser: it only
// understands top-level `uniform`, `attribute`/`in` and `struct` declarations.

const IDENT = "[A-Za-z_]\\w*";
const PRECISION = "(?:(?:highp|mediump|lowp)\\s+)?"; // optional precision qualifier

/** Block comments, line comments and preprocessor lines. */
const COMMENT_OR_PREPROCESSOR = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|^[ \t]*#[^\n]*/gm;

/** `#pragma vertex` / `#pragma fragment` alone on a line. Capture 1: the stage. */
const STAGE_PRAGMA = /^[ \t]*#pragma[ \t]+(vertex|fragment)[ \t]*$/gm;

/** Statement heads that continue to a trailing `;` after their closing brace. */
const STRUCT_HEAD = /^struct\b/;
const BLOCK_HEAD = /^(layout|uniform)\b/;

/**
 * One declarator: `name`, `name[3]`, `name[]`, optionally followed by `= initializer`.
 * Captures: 1 name, 2 array length text (may be empty), 3 the initializer (including `=`), if any.
 */
const DECLARATOR = new RegExp(
  `^\\s*(${IDENT})\\s*(?:\\[\\s*(\\w*)\\s*\\])?\\s*(=[\\s\\S]*)?$`,
  "d",
);
const INTEGER = /^\d+$/;
const WHITESPACE = /\s/;

/** `struct Name { ...members... } optionalInstance`. Captures: 1 name, 2 member body. */
const STRUCT = new RegExp(`^struct\\s+(${IDENT})\\s*\\{([\\s\\S]*)\\}\\s*[\\s\\S]*$`);

/** One struct member `[precision] type a, b[2]`. Captures: 1 type, 2 declarators. */
const STRUCT_MEMBER = new RegExp(`^\\s*${PRECISION}(${IDENT})\\s+([\\s\\S]+)$`, "d");

const LAYOUT_QUALIFIER = /^layout\s*\([^)]*\)\s*/;
const UNIFORM_START = /^\s*uniform\s/;
const ATTRIBUTE_START = /^\s*(attribute|in)\s/;

/** `uniform|attribute|in [precision] type declarators`. Captures: 1 type, 2 declarators. */
const GLOBAL_DECL = new RegExp(
  `^\\s*(?:uniform|attribute|in)\\s+${PRECISION}(${IDENT})\\s+([\\s\\S]+)$`,
  "d",
);

/** Replace comments and preprocessor lines with spaces, preserving offsets. */
function blank(src: string): string {
  const out = src.split("");
  const wipe = (from: number, to: number) => {
    for (let i = from; i < to; i++) {
      if (out[i] !== "\n") {
        out[i] = " ";
      }
    }
  };
  for (const m of src.matchAll(COMMENT_OR_PREPROCESSOR)) {
    wipe(m.index, m.index + m[0].length);
  }
  return out.join("");
}

export type Stage = "vertex" | "fragment";

export interface Section {
  stage: Stage | "shared";
  start: number;
  end: number;
}

export interface Sections {
  sections: Section[];
  vertex: string | null;
  fragment: string | null;
}

/**
 * Split a .glsl file into sections using `#pragma vertex` / `#pragma fragment`.
 * Text before the first pragma is a shared prelude prepended to both stages.
 * Returns the sources plus, per section, the [start,end) range in the original.
 */
export function splitSections(src: string, forcedStage?: Stage): Sections {
  if (forcedStage) {
    // .vert / .frag: the whole file is one stage, no pragmas
    return {
      sections: [{ stage: forcedStage, start: 0, end: src.length }],
      vertex: forcedStage === "vertex" ? src : null,
      fragment: forcedStage === "fragment" ? src : null,
    };
  }
  const marks: { stage: Stage; lineStart: number; bodyStart: number }[] = [];
  for (const m of src.matchAll(STAGE_PRAGMA)) {
    marks.push({ stage: m[1] as Stage, lineStart: m.index, bodyStart: m.index + m[0].length });
  }

  const firstPragma = marks.length ? marks[0].lineStart : src.length;
  const sections: Section[] = [{ stage: "shared", start: 0, end: firstPragma }];
  marks.forEach((mark, i) => {
    const next = marks[i + 1];
    sections.push({
      stage: mark.stage,
      start: mark.bodyStart,
      end: next ? next.lineStart : src.length,
    });
  });

  const text = (s: Section) => src.slice(s.start, s.end);
  const shared = sections[0];
  const build = (stage: Stage) => {
    const parts = sections.filter((s) => s.stage === stage);
    if (!parts.length) {
      return null;
    }
    return text(shared) + "\n" + parts.map(text).join("\n");
  };
  return { sections, vertex: build("vertex"), fragment: build("fragment") };
}

/** Scan one section's text into top-level statements, tracking original offsets. */
function* statements(blanked: string, base: number): Generator<{ text: string; at: number }> {
  let depth = 0;
  let start = -1;
  for (let i = 0; i < blanked.length; i++) {
    const c = blanked[i];
    if (start < 0 && !WHITESPACE.test(c)) {
      start = i;
    }

    if (c === "{") {
      depth++;
    } else if (c === "}") {
      depth--;
      if (depth === 0) {
        // A closing brace ends a function body (drop it); structs and uniform blocks continue to the `;`.
        const head = blanked.slice(start, i);
        const continuesToSemicolon = STRUCT_HEAD.test(head) || BLOCK_HEAD.test(head);
        if (!continuesToSemicolon) {
          start = -1;
        }
      }
    } else if (c === ";" && depth === 0 && start >= 0) {
      yield { text: blanked.slice(start, i), at: base + start };
      start = -1;
    }
  }
}

export interface Decl {
  name: string;
  nameAt: number;
  type: string;
  /** undefined = not an array, null = array of unknown length, number = length */
  array: number | null | undefined;
  /** Declared with an inline initializer (`uniform float x = 1.0;`), so it has a default value. */
  hasInitializer: boolean;
}

/** Split on commas that are not nested in (), [] or {} (so `a = vec2(1.0, 2.0), b` gives two pieces). */
function splitTopLevelCommas(text: string): { piece: string; at: number }[] {
  const pieces: { piece: string; at: number }[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (c === "(" || c === "[" || c === "{") {
      depth++;
    } else if (c === ")" || c === "]" || c === "}") {
      depth--;
    } else if ((c === "," && depth === 0) || i === text.length) {
      pieces.push({ piece: text.slice(from, i), at: from });
      from = i + 1;
    }
  }
  return pieces;
}

/** Parse declarators like `a, b[3], c = 1.0` appearing after a type. */
function declarators(text: string, textAt: number, type: string): Decl[] {
  const out: Decl[] = [];
  for (const { piece, at } of splitTopLevelCommas(text)) {
    const m = DECLARATOR.exec(piece);
    if (!m) {
      continue;
    }
    let array: Decl["array"];
    if (m[2] !== undefined) {
      array = INTEGER.test(m[2]) ? Number(m[2]) : null;
    }
    out.push({
      name: m[1],
      nameAt: textAt + at + m.indices![1]![0],
      type,
      array,
      hasInitializer: m[3] !== undefined,
    });
  }
  return out;
}

export interface Problem {
  at: number;
  length: number;
  message: string;
}

export interface Analysis {
  structs: Map<string, Decl[]>;
  uniforms: Decl[];
  attributes: Decl[];
  problems: Problem[];
}

export function analyze(src: string, forcedStage?: Stage): Analysis {
  const { sections } = splitSections(src, forcedStage);
  const structs = new Map<string, Decl[]>();
  const uniforms: Decl[] = [];
  const attributes: Decl[] = [];
  const problems: Problem[] = [];
  const seen = new Set<string>();

  for (const sec of sections) {
    const raw = src.slice(sec.start, sec.end);
    const blanked = blank(raw);
    for (const st of statements(blanked, sec.start)) {
      let t = st.text;

      const m = STRUCT.exec(t);
      if (m) {
        const bodyAt = st.at + t.indexOf("{") + 1;
        const members: Decl[] = [];
        let off = 0;
        for (const piece of m[2].split(";")) {
          const mm = STRUCT_MEMBER.exec(piece);
          if (mm) {
            const declsAt = bodyAt + off + mm.indices![2]![0];
            members.push(...declarators(mm[2], declsAt, mm[1]));
          }
          off += piece.length + 1;
        }
        structs.set(m[1], members);
        continue;
      }

      // strip layout(...) qualifier
      t = t.replace(LAYOUT_QUALIFIER, (s: string) => " ".repeat(s.length));
      const isUniform = UNIFORM_START.test(t);
      const isAttr = sec.stage === "vertex" && ATTRIBUTE_START.test(t);
      if (!isUniform && !isAttr) {
        continue;
      }

      const mm = GLOBAL_DECL.exec(t);
      if (!mm) {
        problems.push({
          at: st.at,
          length: t.trim().length,
          message: "Could not parse declaration",
        });
        continue;
      }
      const declAt = st.at + mm.indices![2]![0];
      const target = isUniform ? uniforms : attributes;
      for (const d of declarators(mm[2], declAt, mm[1])) {
        const key = (isUniform ? "u:" : "a:") + d.name;
        // same uniform declared in both stages
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        target.push(d);
      }
    }
  }
  return { structs, uniforms, attributes, problems };
}
