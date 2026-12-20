import { ENVIRONMENT_RADIANCE_TEXTURE_UNIT } from './constants';
import type { ProgramBundle } from './types';

export interface EnvironmentReduceUniforms {
  inputTexture: WebGLUniformLocation;
  inputSize: WebGLUniformLocation;
  sourceSize: WebGLUniformLocation;
  inputOffsetY: WebGLUniformLocation;
}

export interface EnvironmentHierarchyLayout {
  width: number;
  height: number;
  levels: { width: number; height: number; y: number }[];
}

/**
 * One RGBA node holds four child masses. The first level covers 4×4 source
 * texels per node, as the final 2×2 is read from the radiance texture itself.
 * Stack ceil-halved levels with a closed-form Y offset for GLSL traversal.
 * One guard row per level accommodates odd extents without power-of-two padding.
 */
export function environmentHierarchyLayout(width: number, height: number): EnvironmentHierarchyLayout {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new RangeError('Environment radiance dimensions must be positive integers.');
  }
  const baseWidth = Math.ceil(width / 4);
  const baseHeight = Math.ceil(height / 4);
  const levels: EnvironmentHierarchyLayout['levels'] = [];
  let w = baseWidth, h = baseHeight;
  for (;;) {
    const i = levels.length;
    const y = 2 * baseHeight - ((2 * baseHeight) >> i) + i;
    levels.push({ width: w, height: h, y });
    if (w === 1 && h === 1) return { width: baseWidth, height: y + 1, levels };
    w = Math.ceil(w / 2);
    h = Math.ceil(h / 2);
  }
}

/** Called inside the radiance bake with its FBO, VAO and texture unit active. */
export function buildEnvironmentHierarchy(
  gl: WebGL2RenderingContext,
  reduce: ProgramBundle<EnvironmentReduceUniforms>,
  radiance: WebGLTexture,
  width: number,
  height: number,
  layout: EnvironmentHierarchyLayout
): WebGLTexture {
  function allocate(w: number, h: number): WebGLTexture {
    const texture = gl.createTexture();
    if (!texture) throw new Error('Failed to create the environment importance texture.');
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null);
    return texture;
  }

  function attach(texture: WebGLTexture): void {
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error('The environment importance framebuffer is incomplete.');
    }
  }

  const atlas = allocate(layout.width, layout.height);
  let scratch: WebGLTexture | null = null;
  try {
    // Render the largest level directly. Higher levels read the atlas, so use
    // a single smaller render target to avoid a WebGL texture feedback loop.
    attach(atlas);
    gl.useProgram(reduce.program);
    gl.uniform1i(reduce.uniforms.inputTexture, ENVIRONMENT_RADIANCE_TEXTURE_UNIT);
    gl.uniform2i(reduce.uniforms.sourceSize, width, height);
    gl.bindTexture(gl.TEXTURE_2D, radiance);
    gl.uniform2i(reduce.uniforms.inputSize, width, height);
    gl.uniform1i(reduce.uniforms.inputOffsetY, -1);
    const [first, second] = layout.levels;
    gl.viewport(0, 0, first.width, first.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (second) {
      scratch = allocate(second.width, second.height);
      attach(scratch);
      gl.bindTexture(gl.TEXTURE_2D, atlas);
      for (let i = 1; i < layout.levels.length; ++i) {
        const prev = layout.levels[i - 1];
        const level = layout.levels[i];
        gl.uniform2i(reduce.uniforms.inputSize, prev.width, prev.height);
        gl.uniform1i(reduce.uniforms.inputOffsetY, prev.y);
        // The final pass can write the dominant light beside the root, using
        // the same scratch texture and copy. Tiny maps have no spare column.
        const columns = i === layout.levels.length - 1 && second.width >= 2 ? 2 : level.width;
        gl.viewport(0, 0, columns, level.height);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, level.y, 0, 0, columns, level.height);
      }
    }
    return atlas;
  } catch (error) {
    gl.deleteTexture(atlas);
    throw error;
  } finally {
    if (scratch) gl.deleteTexture(scratch);
  }
}
