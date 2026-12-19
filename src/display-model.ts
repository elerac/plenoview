export type StokesParameter =
  | 'aolp'
  | 'dolp'
  | 'dop'
  | 'docp'
  | 'cop'
  | 'top'
  | 's1_over_s0'
  | 's2_over_s0'
  | 's3_over_s0';

export type StokesAngleParameter = 'aolp' | 'cop' | 'top';
export type StokesScalarParameter = Exclude<StokesParameter, StokesAngleParameter>;

export type StokesSource =
  | { kind: 'scalar'; suffix?: string }
  | { kind: 'rgbLuminance' }
  | { kind: 'rgbComponent'; component: 'R' | 'G' | 'B' }
  | { kind: 'spectralRgb' };

export type StokesDegreeModulationParameter = StokesAngleParameter;
export type StokesDegreeModulationState = Record<StokesDegreeModulationParameter, boolean>;
export type StokesAolpDegreeModulationMode = 'value' | 'saturation';

export type ChannelRgbSelection = {
  kind: 'channelRgb';
  r: string;
  g: string;
  b: string | null;
  alpha: string | null;
  colorMapping?: 'normalMap';
};

export type ChannelMonoSelection = {
  kind: 'channelMono';
  channel: string;
  alpha: string | null;
};

export type SpectralRgbSelection = {
  kind: 'spectralRgb';
  seriesKey: string;
};

export type MuellerMatrixSelection = {
  kind: 'muellerMatrix';
  suffix?: string;
  rgb?: boolean;
};

export type StokesScalarSelection = {
  kind: 'stokesScalar';
  parameter: StokesScalarParameter;
  source: StokesSource;
};

export type StokesAngleSelection = {
  kind: 'stokesAngle';
  parameter: StokesAngleParameter;
  source: StokesSource;
};

export type ChannelSelection = ChannelRgbSelection | ChannelMonoSelection;
export type StokesSelection = StokesScalarSelection | StokesAngleSelection;
export type DisplaySelection = ChannelSelection | StokesSelection | SpectralRgbSelection | MuellerMatrixSelection;

const STOKES_PARAMETER_LABELS: Record<StokesParameter, string> = {
  aolp: 'AoLP',
  dolp: 'DoLP',
  dop: 'DoP',
  docp: 'DoCP',
  cop: 'CoP',
  top: 'ToP',
  s1_over_s0: 'S1/S0',
  s2_over_s0: 'S2/S0',
  s3_over_s0: 'S3/S0'
};

const STOKES_DEGREE_MODULATION_LABELS: Record<StokesDegreeModulationParameter, string> = {
  aolp: 'DoLP',
  cop: 'DoCP',
  top: 'DoP'
};

export function cloneDisplaySelection(selection: DisplaySelection | null): DisplaySelection | null {
  if (!selection) {
    return null;
  }

  if (selection.kind === 'channelRgb') {
    return { ...selection };
  }

  if (selection.kind === 'channelMono') {
    return { ...selection };
  }

  if (selection.kind === 'spectralRgb') {
    return { ...selection };
  }

  if (selection.kind === 'muellerMatrix') {
    return { ...selection };
  }

  return {
    ...selection,
    source: cloneStokesSource(selection.source)
  };
}

export function sameDisplaySelection(
  a: DisplaySelection | null,
  b: DisplaySelection | null
): boolean {
  if (a === b) {
    return true;
  }

  if (!a || !b || a.kind !== b.kind) {
    return false;
  }

  switch (a.kind) {
    case 'channelRgb': {
      const next = b as ChannelRgbSelection;
      return a.r === next.r &&
        a.g === next.g &&
        a.b === next.b &&
        a.alpha === next.alpha &&
        (a.colorMapping ?? null) === (next.colorMapping ?? null);
    }
    case 'channelMono': {
      const next = b as ChannelMonoSelection;
      return a.channel === next.channel && a.alpha === next.alpha;
    }
    case 'spectralRgb': {
      const next = b as SpectralRgbSelection;
      return a.seriesKey === next.seriesKey;
    }
    case 'muellerMatrix': {
      const next = b as MuellerMatrixSelection;
      return (a.suffix ?? null) === (next.suffix ?? null) && Boolean(a.rgb) === Boolean(next.rgb);
    }
    case 'stokesScalar':
    case 'stokesAngle': {
      const next = b as StokesSelection;
      return a.parameter === next.parameter && sameStokesSource(a.source, next.source);
    }
  }
}

export function serializeDisplaySelectionKey(selection: DisplaySelection | null): string {
  if (!selection) {
    return 'none';
  }

  switch (selection.kind) {
    case 'channelRgb':
      return [
        `channelRgb:${selection.r}:${selection.g}:${selection.b ?? ''}:${selection.alpha ?? ''}`,
        selection.colorMapping ? `:${selection.colorMapping}` : ''
      ].join('');
    case 'channelMono':
      return `channelMono:${selection.channel}:${selection.alpha ?? ''}`;
    case 'spectralRgb':
      return `spectralRgb:${selection.seriesKey}`;
    case 'muellerMatrix':
      return selection.rgb ? 'muellerMatrixRgb:' : `muellerMatrix:${selection.suffix ?? ''}`;
    case 'stokesScalar':
    case 'stokesAngle':
      return `${selection.kind}:${selection.parameter}:${serializeStokesSource(selection.source)}`;
  }
}

export function isChannelSelection(selection: DisplaySelection | null): selection is ChannelSelection {
  return Boolean(selection && (selection.kind === 'channelRgb' || selection.kind === 'channelMono'));
}

export function isStokesSelection(selection: DisplaySelection | null): selection is StokesSelection {
  return Boolean(selection && (selection.kind === 'stokesScalar' || selection.kind === 'stokesAngle'));
}

export function isSpectralRgbSelection(selection: DisplaySelection | null): selection is SpectralRgbSelection {
  return Boolean(selection && selection.kind === 'spectralRgb');
}

export function isMuellerMatrixSelection(selection: DisplaySelection | null): selection is MuellerMatrixSelection {
  return Boolean(selection && selection.kind === 'muellerMatrix');
}

export function isGroupedRgbMuellerMatrixSelection(
  selection: DisplaySelection | null
): selection is MuellerMatrixSelection & { rgb: true } {
  return Boolean(isMuellerMatrixSelection(selection) && selection.rgb);
}

export function isStokesAngleSelection(selection: DisplaySelection | null): selection is StokesAngleSelection {
  return Boolean(selection && selection.kind === 'stokesAngle');
}

export function isGroupedRgbStokesSelection(selection: DisplaySelection | null): selection is StokesSelection {
  return Boolean(
    isStokesSelection(selection) && (
      selection.source.kind === 'rgbLuminance' ||
      selection.source.kind === 'spectralRgb'
    )
  );
}

export function isMonoSelection(selection: DisplaySelection | null): boolean {
  if (!selection) {
    return false;
  }

  return selection.kind === 'channelMono' || (
    isStokesSelection(selection) &&
    selection.source.kind === 'rgbComponent'
  ) || (isMuellerMatrixSelection(selection) && !selection.rgb);
}

export function isNormalMapSelection(
  selection: DisplaySelection | null
): selection is ChannelRgbSelection & { colorMapping: 'normalMap' } {
  return Boolean(selection && selection.kind === 'channelRgb' && selection.colorMapping === 'normalMap');
}

export function selectionUsesImageAlpha(selection: DisplaySelection | null): boolean {
  return Boolean(
    selection &&
    isChannelSelection(selection) &&
    getSelectionAlpha(selection) !== null
  );
}

export function getSelectionAlpha(selection: ChannelSelection | null): string | null {
  if (!selection) {
    return null;
  }

  return selection.alpha ?? null;
}

export function getStokesParameterLabel(parameter: StokesParameter): string {
  return STOKES_PARAMETER_LABELS[parameter];
}

export function isStokesAngleParameter(parameter: StokesParameter): parameter is StokesAngleParameter {
  return parameter === 'aolp' || parameter === 'cop' || parameter === 'top';
}

export function isStokesDegreeModulationParameter(
  parameter: StokesParameter | null
): parameter is StokesDegreeModulationParameter {
  return parameter === 'aolp' || parameter === 'cop' || parameter === 'top';
}

export function getStokesDegreeModulationLabel(
  parameter: StokesParameter | null
): string | null {
  return parameter && isStokesDegreeModulationParameter(parameter)
    ? STOKES_DEGREE_MODULATION_LABELS[parameter]
    : null;
}

export function getDisplaySelectionValueLabel(selection: DisplaySelection | null): string | null {
  if (!isStokesSelection(selection)) {
    return null;
  }

  const label = getStokesParameterLabel(selection.parameter);
  if (selection.source.kind === 'spectralRgb') {
    return `${label} Spectral RGB`;
  }

  return appendStokesSourceSuffix(label, getStokesSourceLabelSuffix(selection.source));
}

export function getDisplaySelectionDegreeModulationValueLabel(
  selection: DisplaySelection | null
): string | null {
  if (!isStokesSelection(selection)) {
    return null;
  }

  const label = getStokesDegreeModulationLabel(selection.parameter);
  if (!label) {
    return null;
  }

  if (selection.source.kind === 'spectralRgb') {
    return `${label} Spectral RGB`;
  }

  return appendStokesSourceSuffix(label, getStokesSourceLabelSuffix(selection.source));
}

export function getDisplaySelectionOptionLabel(selection: DisplaySelection): string {
  switch (selection.kind) {
    case 'channelRgb':
      return formatChannelRgbSelectionLabel(selection);
    case 'channelMono':
      return selection.alpha ? `${selection.channel},${selection.alpha}` : selection.channel;
    case 'spectralRgb':
      return formatSpectralRgbSelectionLabel(selection);
    case 'muellerMatrix':
      return formatMuellerMatrixSelectionLabel(selection);
    case 'stokesScalar':
    case 'stokesAngle':
      return formatStokesSelectionLabel(selection);
  }
}

export function buildRgbGroupLabel(base: string, hasAlpha: boolean): string {
  return buildComponentGroupLabel(base, ['R', 'G', 'B'], hasAlpha);
}

function formatChannelRgbSelectionLabel(selection: ChannelRgbSelection): string {
  if (selection.colorMapping === 'normalMap') {
    const normalGroup = matchComponentGroupSelection(selection, ['X', 'Y', 'Z']);
    return normalGroup?.base
      ? `${normalGroup.base} Normal Map`
      : 'Normal Map';
  }

  const rgbGroup = matchComponentGroupSelection(selection, ['R', 'G', 'B']);
  if (rgbGroup) {
    return buildComponentGroupLabel(rgbGroup.base, ['R', 'G', 'B'], Boolean(selection.alpha));
  }

  const xyzGroup = matchComponentGroupSelection(selection, ['X', 'Y', 'Z']);
  if (xyzGroup) {
    return buildComponentGroupLabel(xyzGroup.base, ['X', 'Y', 'Z'], Boolean(selection.alpha));
  }

  const uvGroup = matchComponentGroupSelection(selection, ['U', 'V']);
  if (uvGroup) {
    return buildComponentGroupLabel(uvGroup.base, ['U', 'V'], Boolean(selection.alpha));
  }

  const channels = [selection.r, selection.g, ...(selection.b ? [selection.b] : [])];
  if (selection.alpha) {
    channels.push(selection.alpha);
  }
  return channels.join(',');
}

function buildComponentGroupLabel(base: string, suffixes: readonly string[], hasAlpha: boolean): string {
  const channelsLabel = [...suffixes, ...(hasAlpha ? ['A'] : [])].join(',');
  return base.length > 0 ? `${base}.(${channelsLabel})` : channelsLabel;
}

function matchComponentGroupSelection(
  selection: ChannelRgbSelection,
  suffixes: readonly string[]
): { base: string } | null {
  const channelNames = [selection.r, selection.g, ...(selection.b ? [selection.b] : [])];
  if (channelNames.length !== suffixes.length) {
    return null;
  }

  const parsed = channelNames.map((channelName) => parseChannelNameSuffix(channelName, [...suffixes, 'A']));
  if (parsed.some((entry) => entry === null)) {
    return null;
  }

  const base = parsed[0]?.base ?? '';
  for (let index = 0; index < suffixes.length; index += 1) {
    const entry = parsed[index];
    if (!entry || entry.base !== base || entry.suffix !== suffixes[index]) {
      return null;
    }
  }

  return { base };
}

function parseChannelNameSuffix<T extends string>(
  channelName: string,
  suffixes: readonly T[]
): { base: string; suffix: T } | null {
  const bareSuffix = suffixes.find((suffix) => channelName === suffix);
  if (bareSuffix) {
    return { base: '', suffix: bareSuffix };
  }

  const dotIndex = channelName.lastIndexOf('.');
  if (dotIndex <= 0 || dotIndex >= channelName.length - 1) {
    return null;
  }

  const suffixValue = channelName.slice(dotIndex + 1);
  const suffix = suffixes.find((candidate) => candidate === suffixValue);
  if (!suffix) {
    return null;
  }

  return {
    base: channelName.slice(0, dotIndex),
    suffix
  };
}

function formatSpectralRgbSelectionLabel(selection: SpectralRgbSelection): string {
  return selection.seriesKey ? `${selection.seriesKey} Spectral RGB` : 'Spectral RGB';
}

function formatMuellerMatrixSelectionLabel(selection: MuellerMatrixSelection): string {
  if (selection.rgb) {
    return 'Mueller Matrix.RGB';
  }

  return selection.suffix ? `Mueller Matrix.${selection.suffix}` : 'Mueller Matrix';
}

function formatStokesSelectionLabel(selection: StokesSelection): string {
  const label = getStokesParameterLabel(selection.parameter);
  switch (selection.source.kind) {
    case 'scalar':
      return selection.source.suffix
        ? appendStokesSourceSuffix(label, selection.source.suffix)
        : `Stokes ${label}`;
    case 'rgbLuminance':
      return `${label}.(R,G,B)`;
    case 'rgbComponent':
      return `${label}.${selection.source.component}`;
    case 'spectralRgb':
      return `${label} Spectral RGB`;
  }
}

function cloneStokesSource(source: StokesSource): StokesSource {
  if (source.kind === 'rgbComponent') {
    return { kind: 'rgbComponent', component: source.component };
  }

  if (source.kind === 'scalar') {
    return source.suffix ? { kind: 'scalar', suffix: source.suffix } : { kind: 'scalar' };
  }

  return { kind: source.kind };
}

function sameStokesSource(a: StokesSource, b: StokesSource): boolean {
  if (a.kind !== b.kind) {
    return false;
  }

  if (a.kind === 'rgbComponent') {
    return a.component === (b as { kind: 'rgbComponent'; component: 'R' | 'G' | 'B' }).component;
  }

  if (a.kind === 'scalar') {
    return (a.suffix ?? null) === ((b as { kind: 'scalar'; suffix?: string }).suffix ?? null);
  }

  return true;
}

function serializeStokesSource(source: StokesSource): string {
  if (source.kind === 'rgbComponent') {
    return `rgbComponent:${source.component}`;
  }

  if (source.kind === 'scalar' && source.suffix) {
    return `scalar:${source.suffix}`;
  }

  return source.kind;
}

function getStokesSourceLabelSuffix(source: StokesSource): string | null {
  if (source.kind === 'rgbComponent') {
    return source.component;
  }

  if (source.kind === 'scalar') {
    return source.suffix ?? null;
  }

  return null;
}

function appendStokesSourceSuffix(label: string, suffix: string | null): string {
  return suffix ? `${label}.${suffix}` : label;
}
