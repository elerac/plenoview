import { runExportTask, type ExportWorkerRequest, type ExportWorkerResponse } from './export-task';

type ExportWorkerScope = {
  addEventListener: (type: 'message', listener: (event: MessageEvent<ExportWorkerRequest>) => void) => void;
  postMessage: (message: ExportWorkerResponse, transfer?: Transferable[]) => void;
};

const worker = self as unknown as ExportWorkerScope;

worker.addEventListener('message', (event: MessageEvent<ExportWorkerRequest>) => {
  const request = event.data;
  try {
    const bytes = runExportTask(request);

    worker.postMessage({
      id: request.id,
      ok: true,
      bytes
    }, collectUint8ArrayTransferables(bytes));
  } catch (error) {
    worker.postMessage({
      id: request.id,
      ok: false,
      error: error instanceof Error ? error.message : 'Export worker failed.'
    });
  }
});

function collectUint8ArrayTransferables(bytes: Uint8Array): Transferable[] {
  return bytes.buffer instanceof ArrayBuffer ? [bytes.buffer] : [];
}
