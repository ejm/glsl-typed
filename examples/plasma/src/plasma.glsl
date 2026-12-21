precision highp float;

// Everything before the first `#pragma` is shared between vertex and fragment shaders.
struct Light {
  vec3 position;
  vec3 color;
  float intensity;
};

uniform float uTime;
uniform vec2 uResolution;
uniform vec2 uMouse;        // 0..1
uniform vec3 uPalette[3];
uniform Light uLight;
uniform sampler2D uNoise;

#pragma vertex
attribute vec2 aPosition;
varying vec2 vUv;

void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}

#pragma fragment
varying vec2 vUv;

float field(vec2 p, vec2 m) {
  float t = uTime;
  return sin(p.x * 3.0 + t)
       + sin(p.y * 4.0 - t * 1.3)
       + sin((p.x + p.y) * 5.0 + t * 0.7)
       + sin(length(p - m) * 9.0 - t * 2.0);
}

void main() {
  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.0);
  vec2 p = (vUv - 0.5) * aspect * 2.0;
  vec2 m = (uMouse - 0.5) * aspect * 2.0;

  float h = field(p, m);
  float e = 0.01;
  vec2 grad = vec2(field(p + vec2(e, 0.0), m) - field(p - vec2(e, 0.0), m),
                   field(p + vec2(0.0, e), m) - field(p - vec2(0.0, e), m)) / (2.0 * e);
  vec3 n = normalize(vec3(-grad * 0.12, 1.0));

  float t = clamp(h * 0.125 + 0.5, 0.0, 1.0);
  vec3 base = t < 0.5 ? mix(uPalette[0], uPalette[1], t * 2.0)
                      : mix(uPalette[1], uPalette[2], (t - 0.5) * 2.0);

  vec3 L = normalize(uLight.position - vec3(p, 0.0));
  float diff = max(dot(n, L), 0.0);
  float spec = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 40.0);
  vec3 lit = uLight.color * uLight.intensity;

  vec3 col = base * (0.3 + diff * lit) + spec * lit;
  col += (texture2D(uNoise, vUv * uResolution / 64.0).r - 0.5) * 0.06;
  gl_FragColor = vec4(col, 1.0);
}
