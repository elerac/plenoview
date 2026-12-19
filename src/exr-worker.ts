import { loadExr } from './exr';
import { collectDecodedImageTransferables } from './decode-transferables';
import { configureExrRuntime, getExrRuntimeHeapBytes } from './exr-runtime';
import {
  createDecodeErrorContext,
  createDecodeErrorPayload,
  type DecodeErrorContext,
  type DecodeErrorPayload
} from './exr-decode-context';
import type { DecodedExrImage } from './types';

export interface DecodeWorkerRequest {
  id: number;
  bytes: Uint8Array;
  filename: string | null;
  context: DecodeErrorContext;
  wasmUrl: string;
  threadedWasmUrl: string;
  threadedModuleUrl: string;
  threadCount: number;
}

export type DecodeWorkerResponse =
  | {
      id: number;
      ok: true;
      heapBytes: number;
      image: DecodedExrImage;
    }
  | {
      id: number;
      ok: false;
      heapBytes: number;
      error: DecodeErrorPayload | string;
    };

type DecodeWorkerScope = {
  addEventListener: (type: 'message', listener: (event: MessageEvent<DecodeWorkerRequest>) => void) => void;
  postMessage: (message: DecodeWorkerResponse, transfer?: Transferable[]) => void;
};

const worker = self as unknown as DecodeWorkerScope;

worker.addEventListener('message', (event: MessageEvent<DecodeWorkerRequest>) => {
  void decodeAndReply(event.data);
});

async function decodeAndReply(request: DecodeWorkerRequest): Promise<void> {
  try {
    configureExrRuntime({
      wasmUrl: request.wasmUrl,
      threadedWasmUrl: request.threadedWasmUrl,
      threadedModuleUrl: request.threadedModuleUrl,
      threadCount: request.threadCount
    });
    const image = await loadExr(request.bytes);
    worker.postMessage(
      {
        id: request.id,
        ok: true,
        heapBytes: getExrRuntimeHeapBytes(),
        image
      } satisfies DecodeWorkerResponse,
      collectDecodedImageTransferables(image)
    );
  } catch (error) {
    const context = request.context ?? createDecodeErrorContext(request.bytes, request.filename, error);
    worker.postMessage({
      id: request.id,
      ok: false,
      heapBytes: getExrRuntimeHeapBytes(),
      error: createDecodeErrorPayload(error, context)
    } satisfies DecodeWorkerResponse);
  }
}
