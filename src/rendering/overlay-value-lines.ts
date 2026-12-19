import { computeRec709Luminance } from '../color';
import {
  getSelectionAlpha,
  isChannelSelection,
  isMonoSelection,
  isNormalMapSelection
} from '../display-model';
import type { ViewerState } from '../types';
import { formatOverlayValue } from '../value-format';

const OVERLAY_MONO_LABEL_COLOR = 'rgba(255, 255, 255, 0.95)';
const OVERLAY_RGB_LABEL_COLORS = [
  'rgba(255, 120, 120, 0.96)',
  'rgba(120, 255, 140, 0.96)',
  'rgba(120, 170, 255, 0.96)'
] as const;

type OverlayLabelState = Pick<ViewerState, 'visualizationMode' | 'displaySelection'>;

export interface OverlayValueLine {
  color: string;
  value: string;
}

export function buildOverlayValueLines(
  state: OverlayLabelState,
  r: number,
  g: number,
  b: number,
  a: number = 1
): OverlayValueLine[] {
  const selection = state.displaySelection;
  const alphaChannel = isChannelSelection(selection) ? getSelectionAlpha(selection) : null;
  const useScalarColormap = state.visualizationMode === 'colormap' && !isNormalMapSelection(selection);
  let lines: OverlayValueLine[];
  if (useScalarColormap) {
    lines = [
      {
        color: OVERLAY_MONO_LABEL_COLOR,
        value: formatOverlayValue(computeRec709Luminance(r, g, b))
      }
    ];
  } else if (isMonoSelection(selection)) {
    lines = [
      {
        color: overlayLabelColorForSelection(selection),
        value: formatOverlayValue(r)
      }
    ];
  } else {
    lines = [
      { color: OVERLAY_RGB_LABEL_COLORS[0], value: formatOverlayValue(r) },
      { color: OVERLAY_RGB_LABEL_COLORS[1], value: formatOverlayValue(g) }
    ];
    if (!isTwoComponentChannelRgbSelection(selection)) {
      lines.push({ color: OVERLAY_RGB_LABEL_COLORS[2], value: formatOverlayValue(b) });
    }
  }

  if (alphaChannel) {
    lines.push({ color: OVERLAY_MONO_LABEL_COLOR, value: formatOverlayValue(a) });
  }

  return lines;
}

function isTwoComponentChannelRgbSelection(selection: ViewerState['displaySelection']): boolean {
  return Boolean(selection && selection.kind === 'channelRgb' && !selection.b);
}

function overlayLabelColorForChannel(channelName: string): string {
  if (channelName === 'R' || channelName.endsWith('.R')) {
    return OVERLAY_RGB_LABEL_COLORS[0];
  }
  if (channelName === 'G' || channelName.endsWith('.G')) {
    return OVERLAY_RGB_LABEL_COLORS[1];
  }
  if (channelName === 'B' || channelName.endsWith('.B')) {
    return OVERLAY_RGB_LABEL_COLORS[2];
  }
  return OVERLAY_MONO_LABEL_COLOR;
}

function overlayLabelColorForSelection(selection: ViewerState['displaySelection']): string {
  if (!selection) {
    return OVERLAY_MONO_LABEL_COLOR;
  }

  if (selection.kind === 'channelMono') {
    return overlayLabelColorForChannel(selection.channel);
  }

  if (selection.kind === 'stokesScalar' || selection.kind === 'stokesAngle') {
    return selection.source.kind === 'rgbComponent'
      ? overlayLabelColorForChannel(selection.source.component)
      : OVERLAY_MONO_LABEL_COLOR;
  }

  return OVERLAY_MONO_LABEL_COLOR;
}
