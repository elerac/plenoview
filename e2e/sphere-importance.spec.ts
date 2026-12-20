import { readFileSync } from 'node:fs';
import { expect, test, type Page } from './helpers/test';
import { environmentHierarchyLayout } from '../src/rendering/gl-image-renderer/environment-importance-texture';

const components = ['panorama-common', 'panorama-projection', 'panorama-lighting',
  'panorama-polarization', 'panorama-path-tracing'];
const source = ['#version 300 es', '#define PATH_TRACING_POLARIZED_ENVIRONMENT false',
  ...components.map(file => readFileSync(new URL(`../src/rendering/shaders/${file}.glsl`, import.meta.url), 'utf8'))
].join('\n');

const quadrature = source + `
uniform float uSize;
vec3 mirror(vec3 origin, vec3 direction) {
  direction = normalize(direction);
  float distanceToSphere = intersectEnvironmentSphere(origin, direction,
    ENVIRONMENT_SPHERE_CENTER, ENVIRONMENT_SPHERE_RADIUS);
  vec3 n = normalize(origin + distanceToSphere * direction - ENVIRONMENT_SPHERE_CENTER);
  return reflect(direction, n);
}
void main() {
  // From (1,1,1.5) the point (0,0,2.5) on the silver sphere has normal
  // (0,0,-1), reflecting the incident direction toward the floor exactly.
  vec3 origin = vec3(1,1,1.5);
  SphereProposal proposal = sphereReflectionProposal(origin, normalize(vec3(-1,-1,-1)));
  if (gl_FragCoord.y < 1.0) {
    if (gl_FragCoord.x < 1.0) outColor = vec4(proposal.axis, float(proposal.valid));
    else if (gl_FragCoord.x < 2.0) outColor = vec4(proposal.tangent, proposal.width.x);
    else {
      // A finite difference of the forward mirror map gives dΩ_light / dΩ_receiver.
      // The inverse used to sample the smooth path should cancel that factor.
      vec3 a = normalize(vec3(-1,-1,1));
      float h = 0.001;
      vec3 dx = h * proposal.tangent, dy = h * cross(a, proposal.tangent);
      vec3 du = (mirror(origin, a + dx) - mirror(origin, a - dx)) / (2.0 * h);
      vec3 dv = (mirror(origin, a + dy) - mirror(origin, a - dy)) / (2.0 * h);
      vec3 hidden = normalize(ENVIRONMENT_SPHERE_CENTER - origin);
      outColor = vec4(proposal.width.y, sphereProposalPdf(proposal, -proposal.axis),
                      float(sphereReflectionProposal(origin, hidden).valid),
                      sphereReflectionJacobianInverse(sqrt(3.0), inversesqrt(3.0)) * length(cross(du,dv)));
    }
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
`;

function createProbe(page: Page, fragment: string, width: number, height: number) {
  return page.evaluateHandle(({ fragment, width, height }) => {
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
    gl.uniform1f(gl.getUniformLocation(program, 'uEnvironmentSphereAlpha'), 0.01);
    gl.uniform1i(gl.getUniformLocation(program, 'uEnvironmentSphereRoughSilver'), 1);
    const target = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, target);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.viewport(0, 0, width, height);
    function draw() {
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const pixels = new Float32Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, pixels);
      if (gl.getError() !== gl.NO_ERROR) throw new Error('Sphere proposal readback failed');
      return pixels;
    }
    return { gl, program, draw, width, height };
  }, { fragment, width, height });
}

test('silver paths use a normalized conditional PDF and the inverse mirror Jacobian @smoke', async ({ page }) => {
  const size = 192;
  const probe = await createProbe(page, quadrature, 2 * size, size + 1);
  const result = await probe.evaluate(({ gl, program, draw, width, height }, size) => {
    gl.uniform1f(gl.getUniformLocation(program, 'uSize'), size);
    const pixels = draw();
    const [ax, ay, az, valid, tx, ty, tz, sx, sy, behind, hidden, jacobianProduct] = pixels;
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
      valid, hidden, behind, sx, sy, jacobianProduct, integral, maxError, bins
    };
  }, size);

  expect(result.valid).toBe(1);
  expect(result.hidden).toBe(0);
  expect(result.behind).toBe(0);
  expect(result.axisError).toBeLessThan(0.002);
  expect(Math.min(result.sx, result.sy)).toBeGreaterThan(0);
  expect(result.jacobianProduct).toBeCloseTo(1, 2);
  expect(result.integral).toBeCloseTo(1, 3);
  expect(result.maxError).toBeLessThan(0.001);
  for (const fraction of result.bins) expect(Math.abs(fraction - 1 / 16)).toBeLessThan(0.008);
});

test('two HDR lights retain their energy with less variance through rough and smooth silver @smoke', async ({ page }) => {
  // Set the connection probability to zero for the ordinary BSDF + NEE
  // reference, keeping geometry, BSDFs, random seeds and atlas identical.
  const fragment = source.replace(/const float SPHERE_PATH_PROBABILITY = ([^;]+);/,
    'uniform bool uReference;\n#define SPHERE_PATH_PROBABILITY (uReference ? 0.0 : $1)\n') + `
void main() {
  uint state = initializePathTracingRandomState(ivec2(gl_FragCoord.xy), 0);
  vec3 value = traceEnvironmentPath(vec3(0.0, 0.9, 2.8), vec3(0,1,0), state);
  outColor = vec4(value, 1.0);
}
`;
  const width = 64, height = 32, size = 512;
  const probe = await createProbe(page, fragment, size, size);
  const stats = await probe.evaluate(({ gl, program, draw }, { width, height, layout }) => {
    const uniform = (name: string) => gl.getUniformLocation(program, name);
    function upload(unit: number, name: string, w: number, h: number, values: Float32Array) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, values);
      gl.uniform1i(uniform(name), unit);
    }

    // Equal-luminance red and green texels just below the horizon cannot
    // directly illuminate the floor. Their silver reflections clear its edge.
    // Store the two unit masses in each corresponding branch of the quadtree.
    const hdr = new Float32Array(width * height * 4);
    const atlas = new Float32Array(layout.width * layout.height * 4);
    for (const [x, r, g] of [[2, 7152, 0], [61, 0, 2126]]) {
      const y = height / 2;
      hdr.set([r, g, 0, 1], 4 * (y * width + x));
      layout.levels.forEach(({ y: offset }, level) => {
        const a = x >> (level + 1), b = y >> (level + 1);
        const node = (offset + (b >> 1)) * layout.width + (a >> 1);
        atlas[4 * node + (a & 1) + 2 * (b & 1)]++;
      });
    }
    upload(0, 'uEnvironmentRadianceTexture', width, height, hdr);
    upload(1, 'uEnvironmentImportanceTexture', layout.width, layout.height, atlas);
    gl.uniform2f(uniform('uImageSize'), width, height);
    gl.uniform2i(uniform('uEnvironmentImportanceGridSize'), width, height);
    gl.uniform1i(uniform('uEnvironmentImportanceEntryCount'), layout.levels.length);
    gl.uniform3f(uniform('uConductorEta'), 0.15, 0.15, 0.15);
    gl.uniform3f(uniform('uConductorK'), 3, 3, 3);
    // Index-matched receiver with unit transmission and zero internal reflection.
    gl.uniform1f(uniform('uEnvironmentSphereIntIor'), 1);
    gl.uniform1f(uniform('uEnvironmentSphereExtIor'), 1);
    const lookup = new Float32Array(2 * 8 * 4);
    for (let i = 0; i < lookup.length; i += 4) lookup[i] = 1;
    upload(2, 'uRoughPlasticTransmittanceTexture', 2, 8, lookup);

    function measure(reference: boolean, bounces: number) {
      gl.uniform1i(uniform('uReference'), Number(reference));
      gl.uniform1i(uniform('uPathTracingMaxBounces'), bounces);
      const pixels = draw(), count = pixels.length / 4;
      return [0, 1].map(channel => {
        let sum = 0, squares = 0;
        for (let i = channel; i < pixels.length; i += 4) {
          const value = pixels[i];
          if (!(value >= 0 && Number.isFinite(value))) throw new Error('Invalid indirect radiance');
          sum += value;
          squares += value * value;
        }
        const mean = sum / count;
        return { mean, variance: squares / count - mean * mean };
      });
    }
    const direct = measure(false, 1);
    const indirect = ['smooth', 'Beckmann', 'GGX'].map(material => {
      const rough = material !== 'smooth';
      gl.uniform1i(uniform('uEnvironmentSphereRoughSilver'), Number(rough));
      gl.uniform1i(uniform('uEnvironmentSphereSmoothSilver'), Number(!rough));
      gl.uniform1i(uniform('uEnvironmentSphereDistribution'), Number(material === 'GGX'));
      return { material, reference: measure(true, 2), joint: measure(false, 2) };
    });
    return { direct, indirect };
  }, { width, height, layout: environmentHierarchyLayout(width, height) });

  for (const channel of stats.direct) expect(channel.mean).toBe(0);
  for (const { material, reference, joint } of stats.indirect) {
    for (let i = 0; i < 2; i++) {
      const label = `${material} silver, light ${i}`;
      const baseline = reference[i], guided = joint[i];
      expect(baseline.mean, label).toBeGreaterThan(0);
      // Only a few hundred reference paths reach either bright texel. Allow
      // for this uncertainty while rejecting lost or double-counted energy.
      const error = Math.sqrt(baseline.variance + guided.variance) / size;
      expect(Math.abs(guided.mean - baseline.mean), label).toBeLessThan(4 * error);
      expect(guided.variance, label).toBeLessThan(0.25 * baseline.variance);
    }
  }
});
