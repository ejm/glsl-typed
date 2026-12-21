// Type-level fixture: every WebGL 2 uniform and attribute type must map to a usable TS type,
// and the generated module itself must compile (AttributeTypes covers uint/uvec).
import shader from "./webgl2.glsl";

declare const gl: WebGL2RenderingContext;
declare const buffer: WebGLBuffer;
declare const texture: WebGLTexture & object;
const program = shader.compile(gl);

program.render({
  uniforms: {
    uCount: 4,
    uCell: [1, 2],
    uShear: [1, 0, 0, 0, 1, 0], // mat2x3: 6 floats
    uBones: [new Float32Array(12), new Float32Array(12)],
    uVolume: texture,
    uLayers: texture,
    uPalette: [texture, texture, texture],
  },
  attributes: { aPosition: buffer, aIndex: buffer, aIds: { buffer, stride: 8 } },
  count: 3,
});

// @ts-expect-error uvec2 needs two components
program.set({ uCell: [1] });
// @ts-expect-error a mat2x3 is 6 numbers, not 9
program.set({ uShear: [1, 2, 3, 4, 5, 6, 7, 8, 9] });
// @ts-expect-error sampler2D[3] needs three textures
program.set({ uPalette: [texture] });
// @ts-expect-error every vertex attribute must be bound
program.render({ uniforms: {} as never, attributes: { aPosition: buffer }, count: 3 });
