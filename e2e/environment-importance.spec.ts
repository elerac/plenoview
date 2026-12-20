import { readFileSync } from 'node:fs';
import { expect, test } from './helpers/test';
import { environmentHierarchyLayout } from '../src/rendering/gl-image-renderer/environment-importance-texture';

function shader(file: string): string {
  return readFileSync(new URL(`../src/rendering/shaders/${file}.glsl`, import.meta.url), 'utf8');
}

const common = ['#version 300 es', shader('panorama-common')];
// Replace only the input channel lookup. Bake, reduction and both MIS proposals
// run the production shaders, including the active projection's direction map.
const bake = [...common, shader('display-colors'), shader('environment-importance'), `
uniform ivec4 uLights;
uniform bool uBlack;
DisplaySample readDisplaySample(ivec2 pixel) {
  vec3 color = pixel == uLights.xy ? vec3(16384, 0, 0) :
               pixel == uLights.zw ? vec3(0, 16384, 0) : vec3(1);
  return DisplaySample(uBlack ? vec3(0) : color, 1.0, vec4(0), false);
}
`, shader('environment-radiance.frag')].join('\n');
const sample = [...common, shader('panorama-projection'), shader('panorama-lighting'),
  shader('panorama-polarization'), shader('panorama-path-tracing'), `
uniform bool uReadGuide;
void main() {
  if (uReadGuide) {
    vec4 g = sphereReflectionGuide();
    outColor = g.w > 0.0 ? vec4(vec2(panoramaDirectionToPixel(g.xyz)), length(g.xyz), g.w) : vec4(0.0);
    return;
  }
  uint state = initializePathTracingRandomState(ivec2(gl_FragCoord.xy), 0);
  vec3 direction;
  float pdf;
  if (!sampleEnvironmentImportance(state, direction, pdf)) { outColor = vec4(0); return; }
  outColor = vec4(vec2(panoramaDirectionToPixel(direction)), pdf, environmentImportancePdf(direction));
}
`].join('\n');

const face = 47;
const mid = (face - 1) / 2;
const environments = [
  { name: 'nearest', width: 147, height: 63, lights: [146, 31, 36, 10] },
  { name: 'smooth', width: 147, height: 63, lights: [146, 31, 36, 10] },
  { name: 'cross', width: face * 4, height: face * 3, lights: [face + mid, mid, 2 * face - 1, 3 * face - 1] },
  { name: 'uniform', width: 147, height: 63, lights: [-1, -1, -1, -1] },
  { name: 'black', width: 1, height: 1, lights: [-1, -1, -1, -1] }
];

// Reference solid angles from projection boundaries in double precision.
function solidAngle(image: typeof environments[number], x: number, y: number): number {
  if (image.name !== 'cross') {
    const theta = Math.PI / image.height;
    return (2 * Math.PI / image.width) * (Math.cos(y * theta) - Math.cos((y + 1) * theta));
  }
  const integral = (u: number, v: number) => Math.atan2(u * v, Math.hypot(1, u, v));
  const step = 2 / face;
  const a = (x % face) * step - 1, b = (y % face) * step - 1;
  return integral(a + step, b + step) - integral(a + step, b) - integral(a, b + step) + integral(a, b);
}

test('RGB hierarchy samples sub-cell HDR lights and matches the MIS density on odd grids @smoke', async ({ page }) => {
  const results = await page.evaluate(({ bake, reduce, sample, environments }) => {
    const gl = document.createElement('canvas').getContext('webgl2', { antialias: false })!;
    if (!gl?.getExtension('EXT_color_buffer_float')) throw new Error('Float rendering is unavailable');
    const linear = gl.getExtension('OES_texture_float_linear');
    const vertex = `#version 300 es
      void main() {
        vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
        gl_Position = vec4(p * 2.0 - 1.0, 0, 1);
      }`;
    function program(fragment: string) {
      const p = gl.createProgram()!;
      for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
        const shader = gl.createShader(type)!;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader)!);
        gl.attachShader(p, shader);
        gl.deleteShader(shader);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)!);
      return p;
    }
    const baking = program(bake), reducing = program(reduce), sampling = program(sample);
    function texture(width: number, height: number, smooth = false) {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, smooth ? gl.LINEAR : gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, smooth ? gl.LINEAR : gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, width, height);
      return t;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
    function draw(target: WebGLTexture, width: number, height: number) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
      gl.viewport(0, 0, width, height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (gl.getError() !== gl.NO_ERROR) throw new Error('Environment sampling draw failed');
    }
    const size = 192, count = size * size;
    const target = texture(size, size);
    return environments.filter(e => linear || e.name !== 'smooth').map(({ name, width, height, lights, layout }) => {
      gl.activeTexture(gl.TEXTURE0);
      const radiance = texture(width, height, name === 'smooth');
      gl.useProgram(baking);
      gl.uniform2f(gl.getUniformLocation(baking, 'uImageSize'), width, height);
      gl.uniform4iv(gl.getUniformLocation(baking, 'uLights'), lights);
      gl.uniform1i(gl.getUniformLocation(baking, 'uBlack'), Number(name === 'black'));
      draw(radiance, width, height);

      const scratch = texture(layout.width, layout.levels[0].height), atlas = texture(layout.width, layout.height);
      gl.useProgram(reducing);
      gl.bindTexture(gl.TEXTURE_2D, radiance);
      gl.uniform2i(gl.getUniformLocation(reducing, 'uSourceSize'), width, height);
      let input = { width, height, y: -1 };
      for (const level of layout.levels) {
        gl.uniform2i(gl.getUniformLocation(reducing, 'uInputSize'), input.width, input.height);
        gl.uniform1i(gl.getUniformLocation(reducing, 'uInputOffsetY'), input.y);
        const columns = level === layout.levels.at(-1) && width > 8 ? 2 : level.width;
        draw(scratch, columns, level.height);
        gl.bindTexture(gl.TEXTURE_2D, atlas);
        gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, level.y, 0, 0, columns, level.height);
        input = level;
      }

      gl.useProgram(sampling);
      const uniform = (key: string) => gl.getUniformLocation(sampling, key);
      gl.bindTexture(gl.TEXTURE_2D, radiance);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, atlas);
      gl.uniform2f(uniform('uImageSize'), width, height);
      gl.uniform1i(uniform('uEnvironmentLinearFiltering'), Number(name === 'smooth'));
      gl.uniform1i(uniform('uEnvironmentImportanceTexture'), 1);
      gl.uniform2i(uniform('uEnvironmentImportanceTextureSize'), layout.width, layout.height);
      gl.uniform2i(uniform('uEnvironmentImportanceGridSize'), width, height);
      gl.uniform1i(uniform('uEnvironmentImportanceEntryCount'), layout.levels.length);
      gl.uniform1i(uniform('uEnvironmentSphereRoughSilver'), 1);
      gl.uniform1i(uniform('uReadGuide'), 1);
      draw(target, 1, 1);
      const guide = new Float32Array(4);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, guide);
      gl.uniform1i(uniform('uReadGuide'), 0);
      draw(target, size, size);
      const pixels = new Float32Array(count * 4);
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.FLOAT, pixels);
      const hits = [0, 0], areas = [0, 0];
      let mismatch = 0, sphere = 0;
      for (let k = 0; k < pixels.length; k += 4) {
        const pdf = pixels[k + 2], evaluated = pixels[k + 3];
        if (!(pdf > 0 && evaluated > 0 && Number.isFinite(pdf + evaluated))) throw new Error(`${name} invalid density`);
        if (Math.abs(pdf / evaluated - 1) > 0.001) mismatch++;
        sphere += 1 / (pdf * count);
        for (let j = 0; j < 2; j++) {
          if (pixels[k] === lights[2 * j] && pixels[k + 1] === lights[2 * j + 1]) {
            hits[j] += 1 / count;
            areas[j] += 1 / (pdf * count);
          }
        }
      }
      return { name, hits, areas, sphere, mismatch: mismatch / count, guide: Array.from(guide) };
    });
  }, {
    bake, reduce: shader('environment-reduce.frag'), sample,
    environments: environments.map(e => ({ ...e, layout: environmentHierarchyLayout(e.width, e.height) }))
  });

  for (const { name, hits, areas, sphere, mismatch, guide } of results) {
    // For any sampled set A, E[1_A / p] equals its solid angle.
    expect(Math.abs(sphere / (4 * Math.PI) - 1), name).toBeLessThan(0.06);
    expect(mismatch, name).toBeLessThan(0.005);
    if (name === 'black' || name === 'uniform') {
      expect(guide[3]).toBe(0);
      continue;
    }
    const image = environments.find(e => e.name === name)!;
    expect(guide[3], name).toBeGreaterThan(0);
    expect(guide[2], name).toBeCloseTo(1, 4);
    // The guide is the center of a high-energy 2x2 block, not an offset
    // into a padded level or a direction on a different cubemap face.
    expect([0, 2].some(i => Math.abs(guide[0] - image.lights[i]) <= 1 &&
      Math.abs(guide[1] - image.lights[i + 1]) <= 1), name).toBe(true);
    const omega = [0, 2].map(i => solidAngle(image, image.lights[i], image.lights[i + 1]));
    const extra = [0.2126, 0.7152].map((y, i) => (16384 * y - 1) * omega[i]);
    const total = 4 * Math.PI + extra[0] + extra[1];
    for (let i = 0; i < 2; i++) {
      // Each linear tent leaves 3/4 in its center and 1/8 in each neighbor.
      // For constant background the two adjacent row weights sum to 2 cos(π/H) times our own.
      const mass = name === 'smooth'
        ? omega[i] * (0.75 + 0.25 * Math.cos(Math.PI / image.height)) + extra[i] * 9 / 16
        : omega[i] + extra[i];
      const expected = 0.98 * mass / total + 0.02 * omega[i] / (4 * Math.PI);
      expect(Math.abs(hits[i] - expected), `${name} light ${i} frequency`).toBeLessThan(0.02);
      expect(Math.abs(areas[i] / omega[i] - 1), `${name} light ${i} area`).toBeLessThan(0.08);
    }
  }
});
