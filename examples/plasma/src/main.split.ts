import { link } from "glsl-typed";
import vert from "./plasma.vert";
import frag from "./plasma.frag";

// Two stage files, linked: attributes come from the vertex stage, uniforms from both.
const plasma = link(vert, frag);

const canvas = document.querySelector<HTMLCanvasElement>("#c")!;
const gl = canvas.getContext("webgl")!;

const program = plasma.compile(gl);

// Partial updates are checked too (struct members may be set individually).
program.set({ uLight: { intensity: 1.1 }, uMouse: [0.5, 0.5] });

// Full-screen triangle
const quad = gl.createBuffer()!;
gl.bindBuffer(gl.ARRAY_BUFFER, quad);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

// Noise texture
const noise = gl.createTexture()!;
{
  const px = new Uint8Array(64 * 64 * 4).map(() => Math.random() * 255);
  gl.bindTexture(gl.TEXTURE_2D, noise);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 64, 64, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
}

let mouse: [number, number] = [0.5, 0.5];
addEventListener("pointermove", (e) => {
  mouse = [e.clientX / innerWidth, 1 - e.clientY / innerHeight];
});

function frame(ms: number) {
  const dpr = devicePixelRatio;
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  gl.viewport(0, 0, canvas.width, canvas.height);

  program.render({
    // Hover `uniforms` / `attributes`: every key and its type comes from plasma.glsl.
    uniforms: {
      uTime: ms / 1000,
      uResolution: [canvas.width, canvas.height],
      uMouse: mouse,
      uPalette: [
        [0.05, 0.02, 0.25],
        [0.85, 0.15, 0.45],
        [1.0, 0.85, 0.35],
      ],
      uLight: {
        position: [mouse[0] * 2 - 1, mouse[1] * 2 - 1, 0.6],
        color: [1, 0.95, 0.9],
        intensity: 1.1,
      },
      uNoise: noise,
    },
    attributes: { aPosition: quad },
    count: 3,
  });
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
