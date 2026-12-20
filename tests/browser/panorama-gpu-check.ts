import { EnvironmentRadianceCache } from '../../src/rendering/gl-image-renderer/environment-radiance-cache';
import { ENVIRONMENT_RADIANCE_TEXTURE_UNIT } from '../../src/rendering/gl-image-renderer/constants';
import { PanoramaPrograms } from '../../src/rendering/gl-image-renderer/panorama-program';
import type { PanoramaUniforms, ProgramBundle } from '../../src/rendering/gl-image-renderer/types';
import { MITSUBA_SILVER_ETA, MITSUBA_SILVER_K } from '../../src/silver-ior';

const output = document.querySelector<HTMLPreElement>('#results')!;
const canvas = document.querySelector<HTMLCanvasElement>('#gpu')!;
const lines: string[] = [];
let checks = 0;

function log(message: string): void {
  lines.push(message);
  output.textContent = lines.join('\n');
}

function check(condition: boolean, description: string): void {
  if (!condition) throw new Error(description);
  checks += 1;
  log(`PASS ${description}`);
}

function checkPixels(actual: Float32Array, expected: number[], description: string): void {
  const mismatch = expected.findIndex((value, index) =>
    !Number.isFinite(actual[index]) || Math.abs(actual[index] - value) > 2e-5 * Math.max(1, Math.abs(value))
  );
  if (actual.length !== expected.length || mismatch !== -1) {
    throw new Error(`${description}: expected ${expected.join(', ')}, got ${Array.from(actual).join(', ')}`);
  }
  check(true, description);
}

async function run(): Promise<void> {
  const gl = canvas.getContext('webgl2', { antialias: false });
  if (!gl) throw new Error('WebGL 2 is unavailable.');
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  log(`GPU: ${debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)}`);
  log(`KHR_parallel_shader_compile: ${Boolean(gl.getExtension('KHR_parallel_shader_compile'))}`);
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('EXT_color_buffer_float is unavailable.');
  const linearFiltering = Boolean(gl.getExtension('OES_texture_float_linear'));
  log(`Float linear filtering: ${linearFiltering}`);

  const programs = new PanoramaPrograms(gl);
  const cache = new EnvironmentRadianceCache(gl, linearFiltering);
  const vao = gl.createVertexArray();
  const sources: WebGLTexture[] = [];
  gl.bindVertexArray(vao);

  async function prepare(kind: 'radiance' | 'image' | 'pathTracing'): Promise<ProgramBundle<PanoramaUniforms>> {
    const start = performance.now();
    for (;;) {
      const bundle = programs.get(kind);
      if (bundle) {
        log(`${kind} program ready in ${(performance.now() - start).toFixed(1)} ms`);
        return bundle;
      }
      if (performance.now() - start > 60000) throw new Error(`${kind} compilation timed out.`);
      await new Promise<void>((resolve) => setTimeout(resolve, 16));
    }
  }

  function upload(slot: number, values: number[]): void {
    gl!.activeTexture(gl!.TEXTURE0 + slot);
    let texture = sources[slot];
    if (!texture) {
      texture = gl!.createTexture()!;
      sources[slot] = texture;
    }
    gl!.bindTexture(gl!.TEXTURE_2D, texture);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.NEAREST);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, gl!.NEAREST);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.R32F, 2, 2, 0, gl!.RED, gl!.FLOAT, new Float32Array(values));
  }

  function read(texture: WebGLTexture, size = 2): Float32Array {
    const framebuffer = gl!.createFramebuffer();
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, framebuffer);
    try {
      gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, texture, 0);
      if (gl!.checkFramebufferStatus(gl!.FRAMEBUFFER) !== gl!.FRAMEBUFFER_COMPLETE) {
        throw new Error('Float readback framebuffer is incomplete.');
      }
      const pixels = new Float32Array(size * size * 4);
      gl!.readPixels(0, 0, size, size, gl!.RGBA, gl!.FLOAT, pixels);
      const error = gl!.getError();
      if (error !== gl!.NO_ERROR) throw new Error(`WebGL error during readback: 0x${error.toString(16)}`);
      return pixels;
    } finally {
      gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
      gl!.deleteFramebuffer(framebuffer);
    }
  }

  try {
    const bake = await prepare('radiance');
    while (!programs.getReduction()) await new Promise(resolve => setTimeout(resolve, 16));
    const reduction = programs.getReduction()!;
    gl.useProgram(bake.program);
    for (let slot = 0; slot < 12; slot += 1) upload(slot, [0, 0, 0, 0]);
    let bakeDraws = 0;
    const get = (key: string) => {
      const entry = cache.getOrCreate(key, 2, 2, () => {
        bakeDraws += 1;
        gl.useProgram(bake.program);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }, reduction);
      gl.useProgram(bake.program);
      return entry;
    };
    const u = bake.uniforms;
    gl.uniform2f(u.imageSize, 2, 2);
    gl.uniform1i(u.displayMode, 1); // RGB
    gl.uniform1i(u.useImageAlpha, 1);
    gl.uniform1f(u.exposure, 5);
    gl.uniform1f(u.displayGamma, 2.2);
    gl.uniform1i(u.useColormap, 1);
    gl.uniform1i(u.warnInvalidValues, 1);
    upload(0, [8, -2, NaN, Infinity]);
    upload(1, [0.25, 4, 2, -Infinity]);
    upload(2, [2, 0, 3, 5]);
    upload(3, [0.25, 1.5, NaN, -0.5]);
    const rgb = get('fixture:rgb:alpha');
    // Each of the four texels covers pi steradians.
    const expectedRgb = [8, 0.25, 2, Math.PI * (8 * 0.2126 + 0.25 * 0.7152 + 2 * 0.0722),
      -2, 4, 0, Math.PI * 4 * 0.7152, 0, 2, 3, Math.PI * (2 * 0.7152 + 3 * 0.0722),
      0, 0, 5, Math.PI * 5 * 0.0722];
    checkPixels(read(rgb.texture), expectedRgb,
      'RGB bake preserves signed HDR values and stores a finite nonnegative importance mass');
    check(u.exposure === null && u.displayGamma === null && u.useColormap === null && u.warnInvalidValues === null,
      'Exposure, gamma, palettes, and warning uniforms are absent from the bake program');
    gl.uniform1f(u.exposure, -6);
    gl.uniform1f(u.displayGamma, 1);
    gl.uniform1i(u.useColormap, 0);
    const reused = get('fixture:rgb:alpha');
    check(reused.texture === rgb.texture && bakeDraws === 1,
      'Same selected-source key reuses the HDR texture without another draw after display changes');
    checkPixels(read(reused.texture), expectedRgb, 'Reused texture retains untransformed linear values');
    checkPixels(read(rgb.importanceTexture, 1),
      [expectedRgb[3] + expectedRgb[7] + expectedRgb[11] + expectedRgb[15], 0, 0, 0],
      'The hierarchy root sums all four finite pixel masses');

    gl.uniform1i(u.useImageAlpha, 0);
    const opaque = get('fixture:rgb:opaque');
    check(opaque.texture !== rgb.texture && bakeDraws === 2, 'Changed selection key creates a fresh HDR bake');
    checkPixels(read(opaque.texture), expectedRgb, 'Image alpha has no effect on lighting or importance');

    gl.uniform1i(u.displayMode, 2); // Mono
    gl.uniform1i(u.useImageAlpha, 1);
    checkPixels(read(get('fixture:mono').texture), [8, 8, 8, 8 * Math.PI, -2, -2, -2, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      'Mono selection expands the selected scalar channel to linear RGB');

    upload(0, [2, 2, 1, 0]);
    upload(1, [0.6, 3, 0, 0]);
    upload(2, [0.8, 0, 0, 0]);
    upload(3, [0, 0, 1, 0]);
    gl.uniform1i(u.displayMode, 3); // Direct Stokes
    gl.uniform1i(u.stokesParameter, 1); // DoLP = sqrt(S1² + S2²) / S0
    gl.uniform1i(u.maskInvalidStokesVectors, 1);
    checkPixels(read(get('fixture:stokes:dolp:masked').texture), [0.5, 0.5, 0.5, 0.5 * Math.PI, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      'Stokes DoLP evaluates selected channels and masks nonphysical and undefined values');
    gl.uniform1i(u.maskInvalidStokesVectors, 0);
    checkPixels(read(get('fixture:stokes:dolp:unmasked').texture), [0.5, 0.5, 0.5, 0.5 * Math.PI, 1.5, 1.5, 1.5, 1.5 * Math.PI, 0, 0, 0, 0, 0, 0, 0, 0],
      'Unmasked Stokes values above one remain HDR values');
    gl.uniform1i(u.maskInvalidStokesVectors, 1);
    gl.uniform1i(u.stokesParameter, 3); // DoCP = abs(S3) / S0
    checkPixels(read(get('fixture:stokes:docp:masked').texture), [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, Math.PI, 0, 0, 0, 0],
      'Changing the selected Stokes parameter changes cached radiance correctly');

    const image = await prepare('image');
    gl.useProgram(image.program);
    upload(0, [4, 4, 4, 4]);
    upload(1, [1, 1, 1, 1]);
    upload(2, [9, 9, 9, 9]);
    upload(3, [0.25, 0.25, 0.25, 0.25]);
    const imageUniforms = image.uniforms;
    gl.uniform2f(imageUniforms.viewport, 2, 2);
    gl.uniform2f(imageUniforms.outputSize, 2, 2);
    gl.uniform2f(imageUniforms.outputPixelScale, 1, 1);
    gl.uniform2f(imageUniforms.imageSize, 2, 2);
    gl.uniform1f(imageUniforms.panoramaHfovDeg, 90);
    gl.uniform1f(imageUniforms.exposure, 1);
    gl.uniform1f(imageUniforms.displayGamma, 2);
    gl.uniform1i(imageUniforms.displayMode, 1);
    gl.uniform1i(imageUniforms.useImageAlpha, 1);
    gl.uniform1i(imageUniforms.alphaOutputMode, 1); // Straight alpha
    const displayed = cache.getOrCreate('display-check', 2, 2, () => gl.drawArrays(gl.TRIANGLES, 0, 3), reduction);
    checkPixels(read(displayed.texture), Array.from({ length: 4 }, () => [Math.sqrt(8), Math.sqrt(2), Math.sqrt(18), 0.25]).flat(),
      'Ordinary panorama applies exposure and display gamma after source sampling and preserves straight alpha');

    gl.useProgram(bake.program);
    gl.uniform1i(u.displayMode, 1);
    gl.uniform1i(u.useImageAlpha, 0);
    const constantEnvironment = get('fixture:constant-hdr');
    // One bounce also checks that the terminal reflection can reach the sky.
    const silver = await prepare('pathTracing');
    gl.useProgram(silver.program);
    const uniforms = silver.uniforms;
    gl.uniform2f(uniforms.viewport, 2000, 2000);
    gl.uniform2f(uniforms.screenOrigin, 999, 999);
    gl.uniform2f(uniforms.outputSize, 2, 2);
    gl.uniform2f(uniforms.outputPixelScale, 1, 1);
    gl.uniform2f(uniforms.imageSize, 2, 2);
    gl.uniform1f(uniforms.panoramaHfovDeg, 1);
    gl.uniform1f(uniforms.displayGamma, 1);
    gl.uniform1i(uniforms.environmentSphereSmoothSilver, 1);
    gl.uniform3f(uniforms.conductorEta, ...MITSUBA_SILVER_ETA);
    gl.uniform3f(uniforms.conductorK, ...MITSUBA_SILVER_K);
    gl.uniform3f(uniforms.environmentSphereDiffuseReflectance, 0, 0, 0);
    gl.uniform1f(uniforms.environmentSphereAlpha, 0.02);
    gl.uniform1i(uniforms.environmentLinearFiltering, linearFiltering ? 1 : 0);
    for (const bounces of [1, 6]) {
      gl.useProgram(silver.program);
      gl.uniform1i(uniforms.pathTracingMaxBounces, bounces);
      const reflection = cache.getOrCreate(`silver:${bounces}`, 2, 2, () => {
        gl.activeTexture(gl.TEXTURE0 + ENVIRONMENT_RADIANCE_TEXTURE_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, constantEnvironment.texture);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }, reduction);
      const reflected = [4, 1, 9].map((value, channel) => {
        const eta = MITSUBA_SILVER_ETA[channel], k = MITSUBA_SILVER_K[channel];
        return value * ((eta - 1) ** 2 + k * k) / ((eta + 1) ** 2 + k * k);
      });
      checkPixels(read(reflection.texture), Array.from({ length: 4 }, () => [...reflected, 1]).flat(),
        `Path-traced polished silver reflects HDR radiance without diffuse loss or MIS dimming (${bounces} bounce limit)`);
    }

    cache.deleteByPrefix('fixture:');
    check(!gl.isTexture(rgb.texture) && gl.isTexture(displayed.texture),
      'Session-prefix eviction frees its GPU textures and preserves other entries');
    log(`\nALL ${checks} CHECKS PASSED`);
    output.dataset.status = 'passed';
  } finally {
    cache.dispose();
    programs.dispose();
    sources.forEach((texture) => gl.deleteTexture(texture));
    gl.deleteVertexArray(vao);
  }
}

void run().catch((error: unknown) => {
  output.dataset.status = 'failed';
  log(`\nFAIL ${error instanceof Error ? error.message : String(error)}`);
});
