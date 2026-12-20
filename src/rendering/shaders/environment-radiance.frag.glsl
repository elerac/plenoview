void main() {
  ivec2 pixel = ivec2(gl_FragCoord.xy);
  DisplaySample displaySample = readDisplaySample(pixel);
  // Lighting reads linear RGB only. Use the spare alpha channel for the leaf
  // weight so the hierarchy needs no additional full-resolution texture.
  vec3 radiance = sanitizeDisplayColor(displaySample.linear);
  outColor = vec4(radiance, environmentPixelMass(pixel, ivec2(uImageSize), radiance));
}
