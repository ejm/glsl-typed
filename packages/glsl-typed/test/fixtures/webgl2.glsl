#version 300 es
precision highp float;

uniform uint uCount;
uniform uvec2 uCell;
uniform mat2x3 uShear;
uniform mat4x3 uBones[2];
uniform sampler3D uVolume;
uniform sampler2DArray uLayers;
uniform sampler2D uPalette[3];

#pragma vertex
in vec2 aPosition;
in int aIndex;
in uvec2 aIds;
void main() {
  gl_Position = vec4(aPosition, float(aIndex), float(aIds.x));
}

#pragma fragment
out vec4 color;
void main() {
  color = vec4(float(uCount + uCell.x), uShear[0][0], uBones[0][0][0], 1.0);
}
