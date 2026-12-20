import type { ScreenshotReproductionMetadataExportOptions } from '../types';

export function syncSourceLocationOption(input: HTMLInputElement, includeMetadata: boolean): void {
  input.closest('label')?.classList.toggle('hidden', !includeMetadata);
  if (!includeMetadata) {
    input.checked = false;
  }
}

export function readMetadataOptions(
  includeMetadata: boolean,
  sourceLocation: HTMLInputElement
): ScreenshotReproductionMetadataExportOptions {
  if (!includeMetadata) {
    return {};
  }

  return {
    includeReproductionMetadata: true,
    ...(sourceLocation.checked ? { includeSourceLocation: true } : {})
  };
}
