// Type-level fixture, compiled by test/types.test.ts with the real content mapper.
// `@ts-expect-error` lines must error, and tsc itself fails if one of them does not.
import shader from "./initializers.glsl";

declare const gl: WebGLRenderingContext;
declare const buffer: WebGLBuffer;
const program = shader.compile(gl);
const attributes = { aPosition: buffer };

// Only the uniforms without initializers are required.
program.render({ uniforms: { uOffset: [0, 0, 0], uSize: [1, 1] }, attributes, count: 3 });

// Uniforms with initializers may still be set, including arrays and structs.
program.render({
  uniforms: {
    uGain: 2,
    uTint: [1, 1, 1],
    uOffset: [0, 0, 0],
    uSize: [1, 1],
    uCurve: [0.5, 0.5],
    uLight: { color: [1, 1, 1], intensity: 3 },
  },
  attributes,
  count: 3,
});

// Uniforms without an initializer stay required.
// @ts-expect-error uSize is missing
program.render({ uniforms: { uOffset: [0, 0, 0] }, attributes, count: 3 });

// Optional uniforms are still type-checked when they are provided.
// @ts-expect-error a string is not a float
program.set({ uGain: "loud" });
// @ts-expect-error vec3 needs three components
program.set({ uTint: [1, 0] });
// @ts-expect-error a fixed-size array of 2 floats
program.set({ uCurve: [1, 2, 3] });

// A declarator that follows an initialized one is parsed as its own uniform.
program.set({ uOffset: [1, 2, 3] });
// @ts-expect-error `vec3` and `float` inside initializers must not become uniforms
program.set({ vec3: [1, 2, 3] });
