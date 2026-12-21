// Every marked line below should be a type error. Run: npm run typecheck:errors
import plasma from "./plasma.glsl";

declare const gl: WebGLRenderingContext;
declare const tex: WebGLTexture;
declare const buf: WebGLBuffer;
const program = plasma.compile(gl);

program.set({ uTimee: 1 }); // typo in uniform name
program.set({ uTime: "fast" }); // float expects number
program.set({ uResolution: [800] }); // vec2 expects 2 numbers
program.set({ uPalette: [[0, 0, 0]] }); // vec3[3] expects exactly 3 colors
program.set({ uLight: { colour: [1, 1, 1] } }); // typo inside a struct
program.set({ uNoise: 5 }); // sampler2D expects a WebGLTexture

program.render({
  uniforms: { uTime: 0 }, // missing uniforms
  attributes: { aPosition: buf },
  count: 3,
});

program.render({
  uniforms: {
    uTime: 0,
    uResolution: [1, 1],
    uMouse: [0, 0],
    uPalette: [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ],
    uLight: { position: [0, 0, 0], color: [1, 1, 1], intensity: 1 },
    uNoise: tex,
  },
  attributes: {}, // missing aPosition
  count: 3,
});
