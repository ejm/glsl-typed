/// <reference types="vite/client" />
// The same demo with plain WebGL: no glsl-typed, no content mapper, no types from the shader.
// The shader file is read as a raw string and split by hand.
import source from "./plasma.glsl?raw";

const canvas = document.querySelector<HTMLCanvasElement>("#c")!;
const gl = canvas.getContext("webgl")!;

// --- split the file into stages (the plugin did this for us) ---
const [prelude, rest] = source.split("#pragma vertex");
const [vertexBody, fragmentBody] = rest.split("#pragma fragment");

function compileShader(type: number, src: string) {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader)!);
  }
  return shader;
}

const program = gl.createProgram()!;
gl.attachShader(program, compileShader(gl.VERTEX_SHADER, prelude + vertexBody));
gl.attachShader(program, compileShader(gl.FRAGMENT_SHADER, prelude + fragmentBody));
gl.linkProgram(program);
if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
  throw new Error(gl.getProgramInfoLog(program)!);
}
gl.useProgram(program);

// --- look up every location by *string*. A typo gives null, and GL silently ignores null. ---
const loc = {
  uTime: gl.getUniformLocation(program, "uTime"),
  uResolution: gl.getUniformLocation(program, "uResolution"),
  uMouse: gl.getUniformLocation(program, "uMouse"),
  uPalette: gl.getUniformLocation(program, "uPalette"), // vec3[3]: one call, 9 floats
  uLightPosition: gl.getUniformLocation(program, "uLight.position"),
  uLightColor: gl.getUniformLocation(program, "uLight.color"),
  uLightIntensity: gl.getUniformLocation(program, "uLight.intensity"),
  uNoise: gl.getUniformLocation(program, "uNoise"),
  aPosition: gl.getAttribLocation(program, "aPosition"),
};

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

  // Nothing checks that these are the right uniforms, the right types, or all of them.
  gl.uniform1f(loc.uTime, ms / 1000);
  gl.uniform2f(loc.uResolution, canvas.width, canvas.height);
  gl.uniform2fv(loc.uMouse, mouse);
  gl.uniform3fv(loc.uPalette, [0.05, 0.02, 0.25, 0.85, 0.15, 0.45, 1.0, 0.85, 0.35]);
  gl.uniform3f(loc.uLightPosition, mouse[0] * 2 - 1, mouse[1] * 2 - 1, 0.6);
  gl.uniform3f(loc.uLightColor, 1, 0.95, 0.9);
  gl.uniform1f(loc.uLightIntensity, 1.1);

  // Sampler: pick a unit, bind the texture to it, tell the shader which unit.
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, noise);
  gl.uniform1i(loc.uNoise, 0);

  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.enableVertexAttribArray(loc.aPosition);
  gl.vertexAttribPointer(loc.aPosition, 2, gl.FLOAT, false, 0, 0);

  gl.drawArrays(gl.TRIANGLES, 0, 3);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
