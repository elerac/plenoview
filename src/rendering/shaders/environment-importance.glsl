// Split a cube texel along its diagonal. Both spherical triangles have
// |det(a,b,c)| = step^2. Avoid subtracting nearly equal corner angles in FP32.
float cubeTriangleAngle(vec3 a, vec3 b, vec3 c, float area) {
  float la = length(a), lb = length(b), lc = length(c);
  float denominator = la * lb * lc + dot(a, b) * lc + dot(b, c) * la + dot(c, a) * lb;
  return 2.0 * atan(area, denominator);
}

float environmentPixelMass(ivec2 pixel, ivec2 size, vec3 radiance) {
  float solidAngle;
  if (size.x * 3 == size.y * 4) {
    int faceSize = size.x / 4;
    ivec2 face = pixel / faceSize;
    if (face.x != 1 && face.y != 1) return 0.0;
    float dx = 2.0 / float(faceSize);
    vec3 a = vec3(vec2(pixel % faceSize) * dx - 1.0, 1.0);
    vec3 c = a + vec3(dx, dx, 0.0);
    solidAngle = cubeTriangleAngle(a, a + vec3(dx, 0.0, 0.0), c, dx * dx) +
                 cubeTriangleAngle(a, a + vec3(0.0, dx, 0.0), c, dx * dx);
  } else {
    // Exact integral over the latitude interval, stable even at the poles.
    float halfStep = (0.5 * PI) / float(size.y);
    int row = min(pixel.y, size.y - 1 - pixel.y);
    solidAngle = (4.0 * PI / float(size.x)) * sin(halfStep) * sin(float(2 * row + 1) * halfStep);
  }
  return dot(max(radiance, vec3(0.0)), vec3(0.2126, 0.7152, 0.0722)) * solidAngle;
}
