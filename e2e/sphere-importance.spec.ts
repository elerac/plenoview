import { readFileSync } from 'node:fs';
import { expect, test } from './helpers/test';

const components = ['panorama-common', 'panorama-projection', 'panorama-lighting',
  'panorama-polarization', 'panorama-path-tracing'];
const source = ['#version 300 es', '#define PATH_TRACING_POLARIZED_ENVIRONMENT false',
  ...components.map(file => readFileSync(new URL(`../src/rendering/shaders/${file}.glsl`, import.meta.url), 'utf8')), `
uniform float uSize;
void main() {
  // From (1,1,1.5) the point (0,0,2.5) on the silver sphere has normal
  // (0,0,-1), reflecting the incident direction toward the floor exactly.
  vec3 origin = vec3(1,1,1.5), normal = vec3(0,-1,0);
  vec4 guide = vec4(normalize(vec3(-1,-1,-1)), 0.005);
  SphereProposal proposal = sphereReflectionProposal(origin, normal, guide);
  if (gl_FragCoord.y < 1.0) {
    if (gl_FragCoord.x < 1.0) outColor = vec4(proposal.axis, proposal.probability);
    else if (gl_FragCoord.x < 2.0) outColor = vec4(proposal.tangent, proposal.width.x);
    else outColor = vec4(proposal.width.y, sphereProposalPdf(proposal, -proposal.axis),
                         sphereReflectionProposal(origin, normal, vec4(0)).probability,
                         continuationPdf(proposal, proposal.axis, 0.3));
    return;
  }
  if (gl_FragCoord.x < uSize) {
    uint state = initializePathTracingRandomState(ivec2(gl_FragCoord.xy), 0);
    vec3 d = sampleSphereProposal(proposal, nextPathTracingRandom2(state));
    outColor = vec4(d, sphereProposalPdf(proposal, d));
  } else {
    // Widen the lobe for a well-resolved equal-area quadrature, including
    // grazing angles where the projection Jacobian matters most.
    proposal.width = vec2(0.42, 0.91);
    float z = (gl_FragCoord.y - 1.0) / uSize;
    float phi = 2.0 * PI * (gl_FragCoord.x - uSize) / uSize;
    vec3 d = z * proposal.axis + sqrt(1.0 - z*z) * (cos(phi) * proposal.tangent +
      sin(phi) * cross(proposal.axis, proposal.tangent));
    outColor = vec4(sphereProposalPdf(proposal, d), 0, 0, 0);
  }
}
`].join('\n');

test('silver sphere guide locates the mirror point and samples a normalized solid-angle PDF @smoke', async ({ page }) => {
  const result = await page.evaluate(({ fragment, size }) => {
    const gl = document.createElement('canvas').getContext('webgl2', { antialias: false })!;
    if (!gl?.getExtension('EXT_color_buffer_float')) throw new Error('Float rendering is unavailable');
    const vertex = `#version 300 es
      void main() {
        vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
        gl_Position = vec4(p * 2.0 - 1.0, 0, 1);
      }`;
    const program = gl.createProgram()!;
    for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader)!);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program)!);
    gl.useProgram(program);
    gl.uniform1f(gl.getUniformLocation(program, 'uSize'), size);
    gl.uniform1f(gl.getUniformLocation(program, 'uEnvironmentSphereAlpha'), 0.01);
    gl.uniform1i(gl.getUniformLocation(program, 'uEnvironmentSphereRoughSilver'), 1);
    const width = 2 * size, height = size + 1;
    const target = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, target);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
    gl.viewport(0, 0, width, height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const pixels = new Float32Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, pixels);
    if (gl.getError() !== gl.NO_ERROR) throw new Error('Sphere proposal readback failed');

    const [ax, ay, az, probability, tx, ty, tz, sx, sy, behind, disabled, mixedPdf] = pixels;
    const bins = Array(16).fill(0);
    let integral = 0, maxError = 0;
    for (let row = 1; row < height; row++) {
      for (let col = 0; col < size; col++) {
        const k = 4 * (row * width + col);
        integral += pixels[k + 4 * size] * (2 * Math.PI / (size * size));
        const x = pixels[k], y = pixels[k + 1], z = pixels[k + 2], pdf = pixels[k + 3];
        const cosine = ax * x + ay * y + az * z;
        if (!(cosine > 0 && Math.abs(Math.hypot(x, y, z) - 1) < 1e-5)) throw new Error('Invalid proposal direction');
        // In normalized slope space GGX has density 1 / (π (1+r²)²).
        // The radial CDF r²/(1+r²) and the azimuth are independent and uniform.
        const u = (tx * x + ty * y + tz * z) / (sx * cosine);
        const v = ((ay * tz - az * ty) * x + (az * tx - ax * tz) * y + (ax * ty - ay * tx) * z) / (sy * cosine);
        const r2 = u * u + v * v;
        const expected = 1 / (Math.PI * sx * sy * (1 + r2) ** 2 * cosine ** 3);
        maxError = Math.max(maxError, Math.abs(pdf / expected - 1));
        const quadrant = Number(u < 0) + 2 * Number(v < 0);
        bins[4 * Math.floor(4 * r2 / (1 + r2)) + quadrant] += 1 / (size * size);
      }
    }
    const ideal = 1 / Math.sqrt(3);
    return {
      axisError: Math.hypot(ax + ideal, ay + ideal, az - ideal),
      probability, disabled, behind, sx, sy, mixedPdf, integral, maxError, bins
    };
  }, { fragment: source, size: 192 });

  expect(result.probability).toBeGreaterThan(0);
  expect(result.probability).toBeLessThan(1);
  expect(result.disabled).toBe(0);
  expect(result.behind).toBe(0);
  expect(result.axisError).toBeLessThan(0.002);
  expect(Math.min(result.sx, result.sy)).toBeGreaterThan(0);
  const mixed = (1 - result.probability) * 0.3 + result.probability / (Math.PI * result.sx * result.sy);
  expect(result.mixedPdf / mixed).toBeCloseTo(1, 4);
  expect(result.integral).toBeCloseTo(1, 3);
  expect(result.maxError).toBeLessThan(0.001);
  for (const fraction of result.bins) expect(Math.abs(fraction - 1 / 16)).toBeLessThan(0.008);
});
