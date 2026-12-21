struct Light {
  vec3 color;
  float intensity;
};

uniform float uGain = 1.0;
uniform vec3 uTint = vec3(1.0, 0.5, 0.0), uOffset;
uniform vec2 uSize;
uniform float uCurve[2] = float[2](0.0, 1.0);
uniform Light uLight = Light(vec3(1.0), 2.0);

#pragma vertex
attribute vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}

#pragma fragment
void main() {
  gl_FragColor = vec4(uTint * uGain + uOffset, uSize.x + uCurve[0] + uLight.intensity);
}
