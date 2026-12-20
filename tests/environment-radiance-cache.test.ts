import { describe, expect, it, vi } from 'vitest';
import { EnvironmentRadianceCache } from '../src/rendering/gl-image-renderer/environment-radiance-cache';
import { createPlanarChannelStorage } from '../src/channel-storage';
import type { PolarizedEnvironmentSource } from '../src/rendering/gl-image-renderer/environment-polarization';
import type { DecodedLayer } from '../src/types';

const reduce = {
  program: {} as WebGLProgram,
  uniforms: { inputTexture: {}, inputSize: {}, sourceSize: {}, inputOffsetY: {} }
};

describe('environment radiance cache', () => {
  it('bakes each source revision once and rebakes changed dimensions', () => {
    const { cache, gl } = createHarness();
    const bake = vi.fn();
    const first = cache.getOrCreate('session:0:rgb:1', 8, 4, bake, reduce);

    expect(cache.getOrCreate('session:0:rgb:1', 8, 4, bake, reduce)).toBe(first);
    expect(bake).toHaveBeenCalledTimes(1);
    const revision = cache.getOrCreate('session:0:rgb:2', 8, 4, bake, reduce);
    expect(revision.texture).not.toBe(first.texture);
    const resized = cache.getOrCreate('session:0:rgb:2', 16, 8, bake, reduce);
    expect(resized.texture).not.toBe(revision.texture);
    expect(gl.deleteTexture).toHaveBeenCalledWith(revision.texture);
    expect(bake).toHaveBeenCalledTimes(3);
    expect(gl.texImage2D).toHaveBeenCalledWith(
      gl.TEXTURE_2D, 0, gl.RGBA32F, 16, 8, 0, gl.RGBA, gl.FLOAT, null
    );
  });

  it('invalidates a session or layer prefix and disposes all remaining textures once', () => {
    const { cache, gl } = createHarness();
    const bake = vi.fn();
    const a = cache.getOrCreate('session-a:0:1', 4, 4, bake, reduce);
    const b = cache.getOrCreate('session-a:1:1', 4, 4, bake, reduce);
    const c = cache.getOrCreate('session-b:0:1', 4, 4, bake, reduce);

    cache.deleteByPrefix('session-a:0:');
    expect(gl.deleteTexture).toHaveBeenCalledTimes(2);
    expect(gl.deleteTexture).toHaveBeenCalledWith(a.texture);
    expect(gl.deleteTexture).toHaveBeenCalledWith(a.importanceTexture);
    cache.deleteByPrefix('session-a:');
    expect(gl.deleteTexture).toHaveBeenCalledWith(b.texture);
    expect(cache.getOrCreate('session-b:0:1', 4, 4, bake, reduce)).toBe(c);
    cache.dispose();
    cache.dispose();
    expect(gl.deleteTexture).toHaveBeenCalledTimes(6);
    expect(gl.deleteTexture).toHaveBeenCalledWith(c.texture);
    expect(() => cache.getOrCreate('new', 4, 4, bake, reduce)).toThrow('disposed');
  });

  it('can clear without disposing the cache', () => {
    const { cache, gl } = createHarness();
    const bake = vi.fn();
    const first = cache.getOrCreate('source', 4, 4, bake, reduce);
    cache.clear();
    expect(gl.deleteTexture).toHaveBeenCalledWith(first.texture);
    expect(cache.getOrCreate('source', 4, 4, bake, reduce).texture).not.toBe(first.texture);
  });

  it('evicts the least recently used selection before exceeding the budget', () => {
    const { cache, gl } = createHarness({ smooth: false });
    const bake = vi.fn();
    // Each radiance and hierarchy pair fits twice, but not three times.
    const a = cache.getOrCreate('a', 2048, 1536, bake, reduce);
    const b = cache.getOrCreate('b', 2048, 1536, bake, reduce);
    cache.getOrCreate('a', 2048, 1536, bake, reduce);
    cache.getOrCreate('c', 2048, 1536, bake, reduce);

    expect(gl.deleteTexture).not.toHaveBeenCalledWith(a.texture);
    expect(gl.deleteTexture).toHaveBeenCalledWith(b.importanceTexture);
    expect(gl.deleteTexture).toHaveBeenCalledWith(b.texture);
    expect(cache.getOrCreate('a', 2048, 1536, bake, reduce)).toBe(a);
    expect(bake).toHaveBeenCalledTimes(3);
  });

  it('counts hierarchy memory and retains one oversized image', () => {
    const { cache, gl } = createHarness();
    const bake = vi.fn();
    const a = cache.getOrCreate('a', 2048, 2048, bake, reduce);
    const b = cache.getOrCreate('b', 2048, 2048, bake, reduce);
    // The two base levels alone fit, but both hierarchies do not.
    expect(gl.deleteTexture).toHaveBeenCalledWith(a.importanceTexture);
    expect(gl.deleteTexture).toHaveBeenCalledWith(a.texture);
    const large = cache.getOrCreate('large', 4096, 4096, bake, reduce);
    expect(gl.deleteTexture).toHaveBeenCalledWith(b.texture);
    expect(cache.getOrCreate('large', 4096, 4096, bake, reduce)).toBe(large);
    cache.getOrCreate('small', 8, 4, bake, reduce);
    expect(gl.deleteTexture).toHaveBeenCalledWith(large.texture);
  });

  it('bakes the entire source on a separate texture unit and restores render state', () => {
    const { cache, gl, state } = createHarness();
    const before = snapshot(state);
    cache.getOrCreate('source', 8, 4, () => {
      expect(state.viewport).toEqual([0, 0, 8, 4]);
      expect(state.scissorEnabled).toBe(false);
      expect(state.drawFramebuffer).not.toBe(before.drawFramebuffer);
      expect(state.readFramebuffer).toBe(state.drawFramebuffer);
      expect(state.textures.get(gl.TEXTURE0)).toBe(before.textures.get(gl.TEXTURE0));
      expect(state.activeTexture).toBe(gl.TEXTURE0 + 15);
      gl.activeTexture(gl.TEXTURE0 + 2);
      gl.viewport(1, 2, 3, 4);
      gl.scissor(5, 6, 7, 8);
    }, reduce);

    expect(snapshot(state)).toEqual(before);
    expect(gl.deleteFramebuffer).toHaveBeenCalledTimes(1);
    expect(gl.generateMipmap).not.toHaveBeenCalled();
    expect(gl.drawArrays).toHaveBeenCalledTimes(2);
    expect(gl.copyTexSubImage2D).toHaveBeenCalledWith(gl.TEXTURE_2D, 0, 0, 2, 0, 0, 1, 1);
  });

  it('restores disabled scissor testing too', () => {
    const { cache, gl, state } = createHarness();
    state.scissorEnabled = false;
    const before = snapshot(state);
    cache.getOrCreate('source', 8, 4, () => gl.enable(gl.SCISSOR_TEST), reduce);
    expect(snapshot(state)).toEqual(before);
  });

  it('packs a reflection guide beside the root without an extra pass or allocation', () => {
    const { cache, gl } = createHarness();
    const result = cache.getOrCreate('source', 4096, 2048, vi.fn(), reduce);
    expect(gl.uniform2i).toHaveBeenCalledWith(reduce.uniforms.sourceSize, 4096, 2048);
    expect(gl.createTexture).toHaveBeenCalledTimes(3); // radiance, atlas, scratch
    expect(gl.drawArrays).toHaveBeenCalledTimes(result.importanceEntryCount);
    expect(gl.copyTexSubImage2D).toHaveBeenLastCalledWith(
      gl.TEXTURE_2D, 0, 0, result.importanceTextureSize.height - 1, 0, 0, 2, 1
    );
  });

  it('uses linear HDR filtering when supported and nearest sampling otherwise', () => {
    const smooth = createHarness();
    smooth.cache.getOrCreate('source', 8, 4, vi.fn(), reduce);
    expect(smooth.gl.texParameteri).toHaveBeenCalledWith(
      smooth.gl.TEXTURE_2D, smooth.gl.TEXTURE_MIN_FILTER, smooth.gl.LINEAR
    );
    expect(smooth.gl.texParameteri).toHaveBeenCalledWith(
      smooth.gl.TEXTURE_2D, smooth.gl.TEXTURE_WRAP_S, smooth.gl.REPEAT
    );
    expect(smooth.gl.texParameteri).toHaveBeenCalledWith(
      smooth.gl.TEXTURE_2D, smooth.gl.TEXTURE_WRAP_T, smooth.gl.CLAMP_TO_EDGE
    );

    const nearest = createHarness({ smooth: false });
    nearest.cache.getOrCreate('source', 8, 4, vi.fn(), reduce);
    expect(nearest.gl.generateMipmap).not.toHaveBeenCalled();
    expect(nearest.gl.texParameteri).toHaveBeenCalledWith(
      nearest.gl.TEXTURE_2D, nearest.gl.TEXTURE_MIN_FILTER, nearest.gl.NEAREST
    );
    expect(nearest.gl.texParameteri).toHaveBeenCalledWith(
      nearest.gl.TEXTURE_2D, nearest.gl.TEXTURE_MAG_FILTER, nearest.gl.NEAREST
    );
  });

  it('reports unsupported float rendering only when lighting needs a texture', () => {
    const { cache, gl } = createHarness({ floatColorBuffer: false });
    expect(() => cache.getOrCreate('source', 8, 4, vi.fn(), reduce)).toThrow('EXT_color_buffer_float');
    expect(gl.createTexture).not.toHaveBeenCalled();
  });

  it('cleans up incomplete framebuffers and restores state before allowing a retry', () => {
    const { cache, gl, state } = createHarness();
    const before = snapshot(state);
    const bake = vi.fn();
    gl.checkFramebufferStatus.mockReturnValueOnce(0);
    expect(() => cache.getOrCreate('source', 8, 4, bake, reduce)).toThrow('framebuffer is incomplete');
    expect(bake).not.toHaveBeenCalled();
    expect(gl.deleteTexture).toHaveBeenCalledTimes(1);
    expect(gl.deleteFramebuffer).toHaveBeenCalledTimes(1);
    expect(snapshot(state)).toEqual(before);
    cache.getOrCreate('source', 8, 4, bake, reduce);
    expect(bake).toHaveBeenCalledTimes(1);
  });

  it('releases the atlas, scratch and radiance textures when reduction fails', () => {
    const { cache, gl, state } = createHarness();
    const before = snapshot(state);
    gl.checkFramebufferStatus.mockReturnValueOnce(gl.FRAMEBUFFER_COMPLETE)
      .mockReturnValueOnce(gl.FRAMEBUFFER_COMPLETE).mockReturnValueOnce(0);
    expect(() => cache.getOrCreate('source', 8, 4, vi.fn(), reduce)).toThrow('importance framebuffer');
    expect(gl.deleteTexture).toHaveBeenCalledTimes(3);
    expect(snapshot(state)).toEqual(before);
    expect(cache.getOrCreate('source', 8, 4, vi.fn(), reduce).importanceEntryCount).toBe(2);
  });

  it('cleans up a failed bake and restores state', () => {
    const { cache, gl, state } = createHarness();
    const before = snapshot(state);
    expect(() => cache.getOrCreate('source', 8, 4, () => {
      gl.activeTexture(gl.TEXTURE0 + 3);
      throw new Error('bake failed');
    }, reduce)).toThrow('bake failed');
    expect(gl.deleteTexture).toHaveBeenCalledTimes(1);
    expect(gl.deleteFramebuffer).toHaveBeenCalledTimes(1);
    expect(gl.generateMipmap).not.toHaveBeenCalled();
    expect(snapshot(state)).toEqual(before);
  });

  it('cleans up and restores state when allocation fails', () => {
    const { cache, gl, state } = createHarness();
    const before = snapshot(state);
    gl.createFramebuffer.mockReturnValueOnce(null);
    expect(() => cache.getOrCreate('source', 8, 4, vi.fn(), reduce)).toThrow('Failed to create');
    expect(gl.deleteTexture).toHaveBeenCalledTimes(1);
    expect(snapshot(state)).toEqual(before);
    gl.createTexture.mockReturnValueOnce(null);
    expect(() => cache.getOrCreate('source', 8, 4, vi.fn(), reduce)).toThrow('Failed to create');
    expect(snapshot(state)).toEqual(before);
  });

  it.each([[0, 4], [8, -1], [1.5, 4], [32768, 4]])('rejects invalid dimensions %s × %s', (width, height) => {
    const { cache, gl } = createHarness();
    expect(() => cache.getOrCreate('source', width, height, vi.fn(), reduce)).toThrow('dimensions');
    expect(gl.createTexture).not.toHaveBeenCalled();
  });

  it('caches all four signed components with their own sampling table and restores source bindings', () => {
    const { cache, gl, state } = createHarness();
    const source = makePolarizedSource();
    const before = snapshot(state);
    const entry = cache.getOrCreatePolarized('session:0:penvmap', source);
    expect(entry.texture).toBe(entry.textures[0]);
    expect(entry.textures).toHaveLength(4);

    expect(entry.importanceGridSize).toEqual({ width: 2, height: 2 });
    expect(entry.importanceEntryCount).toBe(4);
    expect(entry.importanceTextureSize).toEqual({ width: 8, height: 1 });
    expect(gl.texImage2D).toHaveBeenCalledTimes(5);
    expect(gl.generateMipmap).not.toHaveBeenCalled();
    expect(gl.createFramebuffer).not.toHaveBeenCalled();
    expect(snapshot(state)).toEqual(before);
    const s1Upload = gl.texImage2D.mock.calls[1][8] as Float32Array;
    expect(Array.from(s1Upload.subarray(0, 4))).toEqual([-2, -2, -2, 1]);
    expect(cache.getOrCreatePolarized('session:0:penvmap', source)).toBe(entry);
    expect(gl.texImage2D).toHaveBeenCalledTimes(5);
    cache.deleteByPrefix('session:0:');
    expect(gl.deleteTexture).toHaveBeenCalledTimes(5);
    for (const texture of [...entry.textures, entry.importanceTexture]) {
      expect(gl.deleteTexture).toHaveBeenCalledWith(texture);
    }
  });

  it('invalidates polarized resources when decoded layer identity changes', () => {
    const { cache, gl } = createHarness();
    const first = cache.getOrCreatePolarized('same', makePolarizedSource());
    const second = cache.getOrCreatePolarized('same', makePolarizedSource());
    expect(second).not.toBe(first);
    expect(gl.deleteTexture).toHaveBeenCalledTimes(5);
  });

  it('cleans up a failed signed texture upload before retrying', () => {
    const { cache, gl, state } = createHarness();
    const before = snapshot(state);
    const source = makePolarizedSource();
    gl.getError.mockReturnValueOnce(gl.NO_ERROR).mockReturnValueOnce(1285);
    expect(() => cache.getOrCreatePolarized('failed', source)).toThrow('0x505');
    expect(gl.deleteTexture).toHaveBeenCalledTimes(2);
    expect(snapshot(state)).toEqual(before);
    expect(cache.getOrCreatePolarized('failed', source).textures).toHaveLength(4);
  });

  it('does not require framebuffer float support to upload polarized inputs', () => {
    const { cache } = createHarness({ floatColorBuffer: false });
    expect(cache.getOrCreatePolarized('source', makePolarizedSource()).textures).toHaveLength(4);
    cache.dispose();
    expect(() => cache.getOrCreatePolarized('source', makePolarizedSource())).toThrow('disposed');
  });
});

function createHarness({ smooth = true, floatColorBuffer = true } = {}) {
  const state = {
    drawFramebuffer: { id: 'draw' } as WebGLFramebuffer | null,
    readFramebuffer: { id: 'read' } as WebGLFramebuffer | null,
    viewport: [10, 20, 100, 200],
    scissorBox: [30, 40, 50, 60],
    scissorEnabled: true,
    activeTexture: 100,
    textures: new Map<number, WebGLTexture | null>([
      [100, { id: 'source' } as WebGLTexture],
      [115, { id: 'previous environment' } as WebGLTexture]
    ])
  };
  let nextTexture = 0;
  let nextFramebuffer = 0;
  const gl = {
    MAX_TEXTURE_SIZE: 1,
    DRAW_FRAMEBUFFER_BINDING: 2,
    READ_FRAMEBUFFER_BINDING: 3,
    VIEWPORT: 4,
    SCISSOR_BOX: 5,
    SCISSOR_TEST: 6,
    ACTIVE_TEXTURE: 7,
    TEXTURE_BINDING_2D: 8,
    TEXTURE0: 100,
    TEXTURE_2D: 9,
    TEXTURE_MIN_FILTER: 10,
    TEXTURE_MAG_FILTER: 11,
    TEXTURE_WRAP_S: 12,
    TEXTURE_WRAP_T: 13,
    LINEAR_MIPMAP_LINEAR: 14,
    NEAREST: 15,
    LINEAR: 16,
    REPEAT: 17,
    CLAMP_TO_EDGE: 18,
    RGBA32F: 19,
    RGBA: 20,
    FLOAT: 21,
    FRAMEBUFFER: 22,
    DRAW_FRAMEBUFFER: 23,
    READ_FRAMEBUFFER: 24,
    COLOR_ATTACHMENT0: 25,
    FRAMEBUFFER_COMPLETE: 26,
    NO_ERROR: 0,
    getExtension: vi.fn(() => floatColorBuffer ? {} : null),
    getParameter: vi.fn((parameter: number): unknown => {
      switch (parameter) {
        case gl.MAX_TEXTURE_SIZE: return 16384;
        case gl.DRAW_FRAMEBUFFER_BINDING: return state.drawFramebuffer;
        case gl.READ_FRAMEBUFFER_BINDING: return state.readFramebuffer;
        case gl.VIEWPORT: return new Int32Array(state.viewport);
        case gl.SCISSOR_BOX: return new Int32Array(state.scissorBox);
        case gl.ACTIVE_TEXTURE: return state.activeTexture;
        case gl.TEXTURE_BINDING_2D: return state.textures.get(state.activeTexture) ?? null;
        default: throw new Error(`Unexpected parameter ${parameter}`);
      }
    }),
    activeTexture: vi.fn((unit: number) => { state.activeTexture = unit; }),
    bindTexture: vi.fn((_target: number, texture: WebGLTexture | null) => {
      state.textures.set(state.activeTexture, texture);
    }),
    isEnabled: vi.fn((_capability: number) => state.scissorEnabled),
    enable: vi.fn((_capability: number) => { state.scissorEnabled = true; }),
    disable: vi.fn((_capability: number) => { state.scissorEnabled = false; }),
    viewport: vi.fn((x: number, y: number, width: number, height: number) => {
      state.viewport = [x, y, width, height];
    }),
    scissor: vi.fn((x: number, y: number, width: number, height: number) => {
      state.scissorBox = [x, y, width, height];
    }),
    createTexture: vi.fn((): WebGLTexture | null => ({ id: ++nextTexture }) as WebGLTexture),
    createFramebuffer: vi.fn((): WebGLFramebuffer | null => ({ id: ++nextFramebuffer }) as WebGLFramebuffer),
    bindFramebuffer: vi.fn((target: number, framebuffer: WebGLFramebuffer | null) => {
      if (target === gl.FRAMEBUFFER || target === gl.DRAW_FRAMEBUFFER) {
        state.drawFramebuffer = framebuffer;
      }
      if (target === gl.FRAMEBUFFER || target === gl.READ_FRAMEBUFFER) {
        state.readFramebuffer = framebuffer;
      }
    }),
    deleteTexture: vi.fn(),
    deleteFramebuffer: vi.fn(),
    texParameteri: vi.fn(),
    texImage2D: vi.fn<(target: number, level: number, internalFormat: number, width: number, height: number,
      border: number, format: number, type: number, pixels: Float32Array | null) => void>(),
    getError: vi.fn(() => 0),
    framebufferTexture2D: vi.fn(),
    checkFramebufferStatus: vi.fn(() => 26),
    drawArrays: vi.fn(),
    useProgram: vi.fn(),
    uniform1i: vi.fn(),
    uniform2i: vi.fn(),
    copyTexSubImage2D: vi.fn(),
    generateMipmap: vi.fn()
  };
  return {
    cache: new EnvironmentRadianceCache(gl as unknown as WebGL2RenderingContext, smooth),
    gl,
    state
  };
}

function snapshot(state: ReturnType<typeof createHarness>['state']) {
  return { ...state, textures: new Map(state.textures) };
}

function makePolarizedSource(): PolarizedEnvironmentSource {
  const channelNames = ['S0', 'S1', 'S2', 'S3'].flatMap(component => ['R', 'G', 'B'].map(rgb => `${component}.${rgb}`));
  const layer = {
    name: null, channelNames,
    channelStorage: createPlanarChannelStorage(Object.fromEntries(channelNames.map(name =>
      [name, new Float32Array(6).fill(name.startsWith('S1') ? -2 : 1)])), channelNames),
    analysis: {}
  } as DecodedLayer;
  return {
    sourceKey: 'session:0:penvmap', layer, width: 2, height: 3,
    channels: {
      r: { s0: 'S0.R', s1: 'S1.R', s2: 'S2.R', s3: 'S3.R' },
      g: { s0: 'S0.G', s1: 'S1.G', s2: 'S2.G', s3: 'S3.G' },
      b: { s0: 'S0.B', s1: 'S1.B', s2: 'S2.B', s3: 'S3.B' }
    }
  };
}
