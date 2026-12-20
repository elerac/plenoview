#version 300 es
precision highp float;
precision highp int;

uniform highp sampler2D uInputTexture;
uniform ivec2 uInputSize;
uniform ivec2 uSourceSize;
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

// One invocation per bake. Descend by integrated energy to a bright 2x2
// block. This only guides reflections; the radiance and full sampling tree
// remain unchanged even when the greedy search misses another light.
vec4 reflectionGuide() {
  const float PI = 3.141592653589793;
  vec4 weights = children(ivec2(0));
  float total = (weights.x + weights.y) + (weights.z + weights.w);
  if (!(total > 0.0)) return vec4(0.0);
  int twiceHeight = 2 * ((uSourceSize.y + 3) >> 2);
  int depth = 0;
  for (int n = (max(uSourceSize.x, uSourceSize.y) + 3) >> 2; n > 1; n = (n + 1) >> 1) ++depth;
  ivec2 cell = ivec2(0);
  float peak;
  for (int level = depth - 1; level >= -1; --level) {
    vec2 rows = max(weights.xz, weights.yw);
    bool bottom = rows.y > rows.x;
    bool right = bottom ? weights.w > weights.z : weights.y > weights.x;
    cell = 2 * cell + ivec2(right, bottom);
    peak = max(rows.x, rows.y);
    if (level < 0) break;
    int y = twiceHeight - (twiceHeight >> level) + level;
    weights = texelFetch(uInputTexture, cell + ivec2(0, y), 0);
  }
  if (!(peak > 0.0)) return vec4(0.0);
  vec2 center = min(vec2(cell * 2 + 1), vec2(uSourceSize) - 0.5);
  vec3 light;
  float area;
  if (uSourceSize.x * 3 == uSourceSize.y * 4) {
    float side = float(uSourceSize.x / 4);
    ivec2 face = ivec2(center / side);
    vec2 p = fract(center / side) * 2.0 - 1.0;
    float r = sqrt(1.0 + dot(p, p));
    area = 16.0 / (side * side * r * r * r);
    // Decode with the same cube orientation as the environment sampler.
    light = vec3(p, float(face.y == 1 ? face.x + 1 : (face.y == 0 ? 0 : 5)));
  } else {
    vec2 uv = center / vec2(uSourceSize);
    float phi = (uv.x - 0.5) * 2.0 * PI;
    float theta = uv.y * PI;
    light = vec3(sin(phi) * sin(theta), -cos(theta), cos(phi) * sin(theta));
    area = 8.0 * PI * PI * sin(theta) / float(uSourceSize.x * uSourceSize.y);
  }
  // Radius of an equivalent disk at the block's average brightness.
  // Broad illumination does not need a separate narrow proposal.
  float radius = sqrt((total / peak) * area / PI);
  return radius < 0.1 ? vec4(light, radius) : vec4(0.0);
}

void main() {
  ivec2 pixel = ivec2(gl_FragCoord.xy);
  if (uInputOffsetY >= 0 && all(lessThanEqual(uInputSize, ivec2(2))) && pixel.x == 1) {
    outWeights = reflectionGuide();
  } else {
    outWeights = children(pixel * 2);
  }
}
