import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { getExrRuntimeHeapBytes, releaseSerialExrRuntime } from '../src/exr-runtime';
import type { DecodeWorkerResponse } from '../src/exr-worker';
import {
  resolveExrRuntimeWasmUrl,
  resolveThreadedExrRuntimeModuleUrl,
  resolveThreadedExrRuntimeWasmUrl
} from '../src/exr-runtime-urls';

describe('exr runtime', () => {
  it('reports retained heap capacity on successful and failed worker replies', async () => {
    const addEventListener = vi.fn();
    const postMessage = vi.fn();
    vi.stubGlobal('self', { addEventListener, postMessage });
    try {
      await import('../src/exr-worker');
      const listener = addEventListener.mock.calls[0][1];
      function decode(id: number, bytes: Uint8Array) {
        return new Promise<DecodeWorkerResponse>((resolve) => {
          postMessage.mockImplementationOnce(resolve);
          listener({ data: { id, bytes, threadCount: 1 } });
        });
      }
      const bytes = new Uint8Array(readFileSync(new URL('../public/cbox_rgb.exr', import.meta.url)));
      const success = await decode(1, bytes);
      expect(success.ok).toBe(true);
      expect(success.heapBytes).toBeGreaterThan(0);
      expect(success.heapBytes).toBe(getExrRuntimeHeapBytes());
      const failure = await decode(2, new Uint8Array([1]));
      expect(failure.ok).toBe(false);
      expect(failure.heapBytes).toBe(getExrRuntimeHeapBytes());
    } finally {
      vi.unstubAllGlobals();
      releaseSerialExrRuntime();
    }
  });

  it('resolves root-relative wasm asset URLs against the page origin', () => {
    expect(
      resolveExrRuntimeWasmUrl(
        '/assets/tinyexr_wasm.wasm',
        'http://127.0.0.1:4173/assets/app.js'
      )
    ).toBe('http://127.0.0.1:4173/assets/tinyexr_wasm.wasm');
  });

  it('resolves relative wasm asset URLs beside the importing module', () => {
    expect(
      resolveExrRuntimeWasmUrl(
        'tinyexr_wasm.wasm',
        'http://127.0.0.1:4173/assets/app.js'
      )
    ).toBe('http://127.0.0.1:4173/assets/tinyexr_wasm.wasm');
  });

  it('leaves absolute wasm asset URLs unchanged', () => {
    expect(
      resolveExrRuntimeWasmUrl(
        'https://example.com/plenoview/assets/tinyexr_wasm.wasm',
        'http://127.0.0.1:4173/assets/app.js'
      )
    ).toBe('https://example.com/plenoview/assets/tinyexr_wasm.wasm');
  });

  it('resolves threaded module and wasm URLs before they enter the decode worker', () => {
    const baseUrl = 'http://127.0.0.1:4173/assets/app.js';

    expect(resolveThreadedExrRuntimeModuleUrl(
      '/assets/tinyexr_wasm_threaded.js',
      baseUrl
    )).toBe('http://127.0.0.1:4173/assets/tinyexr_wasm_threaded.js');
    expect(resolveThreadedExrRuntimeWasmUrl(
      '/assets/tinyexr_wasm_threaded.wasm',
      baseUrl
    )).toBe('http://127.0.0.1:4173/assets/tinyexr_wasm_threaded.wasm');
  });
});
