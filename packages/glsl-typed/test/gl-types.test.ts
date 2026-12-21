import { afterEach, describe, expect, it, vi } from "vitest";
import { isWebGL2 } from "../src/gl-types.ts";
import type { GL } from "../src/types.ts";
import { createGL } from "./gl-mock.ts";

const withTag = (tag: string) => ({ [Symbol.toStringTag]: tag }) as unknown as GL;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isWebGL2", () => {
  it("is true for a WebGL 2 context and false for WebGL 1", () => {
    expect(isWebGL2(createGL({ webgl2: true }))).toBe(true);
    expect(isWebGL2(createGL())).toBe(false);
  });

  it("does not depend on the WebGL2RenderingContext global existing", () => {
    vi.stubGlobal("WebGL2RenderingContext", undefined);
    expect(isWebGL2(withTag("WebGL2RenderingContext"))).toBe(true);
  });

  it("recognises a context from another realm, which is not an instanceof this realm's class", () => {
    class ThisRealmsWebGL2 {
      readonly realm = "this";
    }
    vi.stubGlobal("WebGL2RenderingContext", ThisRealmsWebGL2);
    // Same interface, different realm: a different prototype chain with the same spec'd tag.
    class OtherRealmsWebGL2 {
      get [Symbol.toStringTag]() {
        return "WebGL2RenderingContext";
      }
    }
    const foreign = new OtherRealmsWebGL2() as unknown as GL;
    expect(foreign instanceof (ThisRealmsWebGL2 as never)).toBe(false);
    expect(isWebGL2(foreign)).toBe(true);
  });

  it("is false for anything tagged as something else", () => {
    expect(isWebGL2(withTag("WebGLRenderingContext"))).toBe(false);
    expect(isWebGL2({} as GL)).toBe(false);
  });
});
