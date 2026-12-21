// Vertex stage of the split demo (see plasma.vert).

attribute vec2 aPosition;
uniform vec2 uResolution;   // also declared in the fragment stage: types must agree
varying vec2 vUv;

void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
