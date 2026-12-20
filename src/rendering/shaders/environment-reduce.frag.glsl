#version 300 es
precision highp float;
precision highp int;

uniform highp sampler2D uInputTexture;
uniform ivec2 uInputSize;
uniform int uInputOffsetY;
layout(location = 0) out vec4 outWeights;

float leaf(ivec2 pixel) {
  if (any(greaterThanEqual(pixel, uInputSize))) return 0.0;
  return texelFetch(uInputTexture, pixel, 0).a;
}

float quadrant(ivec2 cell) {
  if (uInputOffsetY < 0) {
    // First pass reads the four leaf masses directly from the radiance bake.
    ivec2 p = cell * 2;
    return (leaf(p) + leaf(p + ivec2(1, 0))) +
           (leaf(p + ivec2(0, 1)) + leaf(p + ivec2(1, 1)));
  }
  if (any(greaterThanEqual(cell, uInputSize))) return 0.0;
  vec4 w = texelFetch(uInputTexture, cell + ivec2(0, uInputOffsetY), 0);
  return (w.x + w.y) + (w.z + w.w);
}

vec4 children(ivec2 cell) {
  return vec4(quadrant(cell), quadrant(cell + ivec2(1, 0)),
              quadrant(cell + ivec2(0, 1)), quadrant(cell + ivec2(1, 1)));
}

void main() {
  outWeights = children(ivec2(gl_FragCoord.xy) * 2);
}
