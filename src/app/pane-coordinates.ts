import { resolveDisplayImageSize } from '../display-size';
import { parseBox2iMetadata } from '../exr-window';
import { clampZoom } from '../interaction/image-geometry';
import { clampImageRoiToBounds } from '../roi';
import type { DecodedExrImage, ImagePixel, ImageRoi, ViewerSessionState } from '../types';
import type { ViewerPaneSync } from '../viewer-pane-layout';

type ImageView = Pick<ViewerSessionState, 'displaySelection' | 'activeLayer'>;

function geometry(image: DecodedExrImage, view: ImageView) {
  const { width, height } = resolveDisplayImageSize(image.width, image.height, view.displaySelection);
  // Channels have already been decoded onto the display window. Composite
  // visualizations (e.g. a Mueller matrix) have their own coordinate space.
  const metadata = width === image.width && height === image.height
    ? image.layers[view.activeLayer]?.metadata
    : undefined;
  const display = parseBox2iMetadata(metadata?.find(entry => entry.key === 'displayWindow')?.value);
  const data = parseBox2iMetadata(metadata?.find(entry => entry.key === 'dataWindow')?.value);
  const x = display?.minX ?? 0;
  const y = display?.minY ?? 0;
  const bounds = data
    ? clampImageRoiToBounds({
        x0: data.minX - x, y0: data.minY - y, x1: data.maxX - x, y1: data.maxY - y
      }, width, height)
    : { x0: 0, y0: 0, x1: width - 1, y1: height - 1 };
  return { width, height, x, y, bounds };
}

export function paneCoordinates(
  source: DecodedExrImage,
  sourceView: ImageView,
  target: DecodedExrImage,
  targetView: ImageView,
  mode: ViewerPaneSync['mode']
) {
  const a = geometry(source, sourceView);
  const b = geometry(target, targetView);
  const normalized = mode === 'normalized';
  const x = (v: number) => normalized ? v * b.width / a.width : v + a.x - b.x;
  const y = (v: number) => normalized ? v * b.height / a.height : v + a.y - b.y;
  const { bounds } = b;
  return {
    view({ zoom, panX, panY }: Pick<ViewerSessionState, 'zoom' | 'panX' | 'panY'>) {
      // Match the displayed width without stretching non-square images.
      return {
        zoom: normalized ? clampZoom(zoom * a.width / b.width) : zoom,
        panX: x(panX),
        panY: y(panY)
      };
    },
    pixel(point: ImagePixel | null): ImagePixel | null {
      if (!point || !bounds) return null;
      const ix = Math.floor(x(point.ix + 0.5));
      const iy = Math.floor(y(point.iy + 0.5));
      return ix < bounds.x0 || iy < bounds.y0 || ix > bounds.x1 || iy > bounds.y1 ? null : { ix, iy };
    },
    roi(rect: ImageRoi | null): ImageRoi | null {
      if (!rect || !bounds) return null;
      const x0 = Math.max(bounds.x0, Math.floor(x(rect.x0)));
      const y0 = Math.max(bounds.y0, Math.floor(y(rect.y0)));
      const x1 = Math.min(bounds.x1, Math.ceil(x(rect.x1 + 1)) - 1);
      const y1 = Math.min(bounds.y1, Math.ceil(y(rect.y1 + 1)) - 1);
      return x0 <= x1 && y0 <= y1 ? { x0, y0, x1, y1 } : null;
    }
  };
}
