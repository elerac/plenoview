import { COLORMAP_MANIFEST_PATH, fetchColormapAsset } from './colormap-assets';
import type { DisplayLuminanceRange } from './types';

export interface ColormapAsset {
  label: string;
  file: string;
  diverging: boolean;
}

export interface ColormapManifest {
  colormaps: ColormapAsset[];
}

export interface ColormapOption {
  id: string;
  label: string;
}

export interface ColormapRegistry {
  defaultId: string;
  assets: ColormapAsset[];
  options: ColormapOption[];
}

export interface ColormapLut {
  id: string;
  label: string;
  entryCount: number;
  rgba8: Uint8Array;
}

export type HsvModulationMode = 'value' | 'saturation';

export interface ColormapTransferOptions {
  exposureEv?: number;
  gamma?: number;
  zeroCentered?: boolean;
  reverse?: boolean;
}

export interface ColormapSamplingOptions {
  reverse?: boolean;
}

interface ParsedNpyHeader {
  descr: string;
  fortranOrder: boolean;
  shape: number[];
}

interface ParsedDtype {
  kind: 'float32' | 'float64' | 'uint8';
  bytesPerComponent: number;
}

export const DEFAULT_COLORMAP_ID = createColormapId(0);
export const DEFAULT_COLORMAP_EXPOSURE_EV = 0;
export const DEFAULT_COLORMAP_GAMMA = 1;

const COLORMAP_GAMMA_MIN = 0.2;
const COLORMAP_GAMMA_MAX = 5;
const NPY_MAGIC = [0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59];
const cache = new Map<string, Promise<ColormapLut>>();

export async function loadColormapRegistry(signal?: AbortSignal): Promise<ColormapRegistry> {
  const response = await fetchColormapAsset(COLORMAP_MANIFEST_PATH, signal);
  if (!response.ok) {
    throw new Error(`Failed to load ${COLORMAP_MANIFEST_PATH} (${response.status})`);
  }

  const registry = parseColormapManifest(await response.json());
  cache.clear();
  return registry;
}

export function parseColormapManifest(input: unknown): ColormapRegistry {
  if (!isRecord(input)) {
    throw new Error('Invalid colormap manifest: expected an object.');
  }

  const colormaps = input.colormaps;
  if (!Array.isArray(colormaps) || colormaps.length === 0) {
    throw new Error('Invalid colormap manifest: expected at least one colormap.');
  }

  const labels = new Set<string>();
  const assets = colormaps.map((entry, index): ColormapAsset => {
    if (!isRecord(entry)) {
      throw new Error(`Invalid colormap manifest entry ${index}: expected an object.`);
    }

    const label = validateColormapLabel(entry.label, labels, index);
    const file = validateColormapFile(entry.file, index);
    const diverging = validateColormapDiverging(entry.diverging, index);
    return { label, file, diverging };
  });

  return {
    defaultId: DEFAULT_COLORMAP_ID,
    assets,
    options: assets.map((asset, index) => ({
      id: createColormapId(index),
      label: asset.label
    }))
  };
}

export function getColormapOptions(registry: ColormapRegistry): ColormapOption[] {
  return registry.options;
}

export function getColormapAsset(registry: ColormapRegistry, id: string): ColormapAsset | null {
  const index = parseColormapId(id);
  return index === null ? null : registry.assets[index] ?? null;
}

export function findColormapIdByLabel(registry: ColormapRegistry, label: string): string | null {
  const normalizedLabel = label.trim().toLocaleLowerCase();
  return registry.options.find((option) => option.label.toLocaleLowerCase() === normalizedLabel)?.id ?? null;
}

export async function loadColormapLut(
  registry: ColormapRegistry,
  id: string,
  signal?: AbortSignal
): Promise<ColormapLut> {
  const asset = getColormapAsset(registry, id);
  if (!asset) {
    throw new Error(`Unknown colormap "${id}".`);
  }

  const cacheKey = `${id}:${asset.file}`;
  let promise = cache.get(cacheKey);
  if (!promise) {
    promise = fetchColormapAsset(asset.file, signal)
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`Failed to load ${asset.file} (${response.status})`);
        }

        return parseNpyColormap(await response.arrayBuffer(), { id, label: asset.label });
      })
      .catch((error) => {
        cache.delete(cacheKey);
        throw error;
      });
    cache.set(cacheKey, promise);
  }

  return await promise;
}

export function parseNpyColormap(
  input: ArrayBuffer | Uint8Array,
  asset: ColormapOption = { id: 'custom', label: 'Custom' }
): ColormapLut {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  validateNpyMagic(bytes);
  if (bytes.byteLength < 10) {
    throw new Error('Invalid .npy file: truncated header.');
  }

  const major = bytes[6];
  const minor = bytes[7];
  let headerLength = 0;
  let dataOffset = 0;

  if (major === 1) {
    headerLength = view.getUint16(8, true);
    dataOffset = 10 + headerLength;
  } else if (major === 2 || major === 3) {
    if (bytes.byteLength < 12) {
      throw new Error('Invalid .npy file: truncated header.');
    }
    headerLength = view.getUint32(8, true);
    dataOffset = 12 + headerLength;
  } else {
    throw new Error(`Unsupported .npy version ${major}.${minor}.`);
  }

  if (dataOffset > bytes.byteLength) {
    throw new Error('Invalid .npy file: header exceeds file length.');
  }

  const headerOffset = major === 1 ? 10 : 12;
  const headerText = new TextDecoder().decode(
    bytes.subarray(headerOffset, headerOffset + headerLength)
  );
  const header = parseNpyHeader(headerText);
  if (header.fortranOrder) {
    throw new Error('Unsupported .npy file: Fortran-order arrays are not supported.');
  }

  if (header.shape.length !== 2 || (header.shape[1] !== 3 && header.shape[1] !== 4)) {
    throw new Error('Invalid colormap shape: expected (N, 3) or (N, 4).');
  }

  const entryCount = header.shape[0] ?? 0;
  const componentCount = header.shape[1] ?? 0;
  if (entryCount < 2) {
    throw new Error('Invalid colormap: expected at least 2 entries.');
  }

  const dtype = parseDtype(header.descr);
  const expectedDataLength = entryCount * componentCount * dtype.bytesPerComponent;
  const actualDataLength = bytes.byteLength - dataOffset;
  if (actualDataLength !== expectedDataLength) {
    throw new Error(
      `Invalid .npy data length: expected ${expectedDataLength} byte(s), got ${actualDataLength}.`
    );
  }

  return {
    id: asset.id,
    label: asset.label,
    entryCount,
    rgba8: convertNpyDataToRgba8(bytes, dataOffset, entryCount, componentCount, dtype)
  };
}

export function sampleColormapRgbBytes(
  lut: ColormapLut | null,
  t: number,
  options: ColormapSamplingOptions = {}
): [number, number, number] {
  if (!lut || lut.entryCount < 2 || !Number.isFinite(t)) {
    return [0, 0, 0];
  }

  const clampedT = clampUnit(t);
  const sampleT = options.reverse ? 1 - clampedT : clampedT;
  const scaledIndex = sampleT * (lut.entryCount - 1);
  const index0 = Math.floor(scaledIndex);
  const index1 = Math.min(index0 + 1, lut.entryCount - 1);
  const fraction = scaledIndex - index0;
  const offset0 = index0 * 4;
  const offset1 = index1 * 4;

  return [
    Math.round(lerp(lut.rgba8[offset0 + 0], lut.rgba8[offset1 + 0], fraction)),
    Math.round(lerp(lut.rgba8[offset0 + 1], lut.rgba8[offset1 + 1], fraction)),
    Math.round(lerp(lut.rgba8[offset0 + 2], lut.rgba8[offset1 + 2], fraction))
  ];
}

export function mapValueToColormapRgbBytes(
  value: number,
  range: DisplayLuminanceRange | null,
  lut: ColormapLut | null,
  options: ColormapTransferOptions = {}
): [number, number, number] {
  const coordinate = mapValueToColormapCoordinate(value, range, options);
  if (coordinate === null) {
    return [0, 0, 0];
  }

  return sampleColormapRgbBytes(lut, coordinate, { reverse: options.reverse });
}

export function mapValueToColormapCoordinate(
  value: number,
  range: DisplayLuminanceRange | null,
  options: ColormapTransferOptions = {}
): number | null {
  if (!range || !Number.isFinite(value)) {
    return null;
  }

  const exposureScale = Math.pow(2, normalizeColormapExposureEv(options.exposureEv));
  const gamma = normalizeColormapGamma(options.gamma);
  const scaledValue = value * exposureScale;

  if (options.zeroCentered) {
    const magnitude = Math.max(Math.abs(range.min), Math.abs(range.max));
    if (!Number.isFinite(magnitude) || magnitude <= 0) {
      return null;
    }

    const signed = clamp(scaledValue / magnitude, -1, 1);
    const signedGamma = Math.sign(signed) * Math.pow(Math.abs(signed), 1 / gamma);
    return clampUnit(0.5 + 0.5 * signedGamma);
  }

  if (range.max <= range.min) {
    return null;
  }

  const coordinate = clampUnit((scaledValue - range.min) / (range.max - range.min));
  return Math.pow(coordinate, 1 / gamma);
}

export function normalizeColormapGamma(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_COLORMAP_GAMMA;
  }

  return clamp(value, COLORMAP_GAMMA_MIN, COLORMAP_GAMMA_MAX);
}

function normalizeColormapExposureEv(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : DEFAULT_COLORMAP_EXPOSURE_EV;
}

export function modulateRgbBytesHsv(
  rgb: [number, number, number],
  scale: number,
  mode: HsvModulationMode = 'value'
): [number, number, number] {
  const [h, s, v] = rgbBytesToHsv(rgb);
  const clampedScale = clampFiniteUnit(scale);
  return mode === 'saturation'
    ? hsvToRgbBytes(h, s * clampedScale, v)
    : hsvToRgbBytes(h, s, v * clampedScale);
}

function createColormapId(index: number): string {
  return String(index);
}

function parseColormapId(id: string): number | null {
  const index = Number(id);
  if (!Number.isInteger(index) || index < 0 || String(index) !== id) {
    return null;
  }

  return index;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateColormapLabel(value: unknown, labels: Set<string>, index: number): string {
  if (typeof value !== 'string') {
    throw new Error(`Invalid colormap manifest entry ${index}: label must be a string.`);
  }

  const label = value.trim();
  if (label.length === 0) {
    throw new Error(`Invalid colormap manifest entry ${index}: label must not be empty.`);
  }

  if (labels.has(label)) {
    throw new Error(`Invalid colormap manifest entry ${index}: duplicate label "${label}".`);
  }

  labels.add(label);
  return label;
}

function validateColormapFile(value: unknown, index: number): string {
  if (typeof value !== 'string') {
    throw new Error(`Invalid colormap manifest entry ${index}: file must be a string.`);
  }

  const file = value.trim();
  const parts = file.split('/');
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(file);
  if (
    file.length === 0 ||
    !file.endsWith('.npy') ||
    file.startsWith('/') ||
    file.includes('\\') ||
    hasScheme ||
    parts.includes('..') ||
    parts.some((part) => part.length === 0)
  ) {
    throw new Error(`Invalid colormap manifest entry ${index}: file must be a relative .npy path.`);
  }

  return `colormaps/${file}`;
}

function validateColormapDiverging(value: unknown, index: number): boolean {
  if (value === undefined) {
    return false;
  }

  if (typeof value !== 'boolean') {
    throw new Error(`Invalid colormap manifest entry ${index}: diverging must be a boolean.`);
  }

  return value;
}

function validateNpyMagic(bytes: Uint8Array): void {
  if (bytes.byteLength < NPY_MAGIC.length) {
    throw new Error('Invalid .npy file: missing magic bytes.');
  }

  for (let i = 0; i < NPY_MAGIC.length; i += 1) {
    if (bytes[i] !== NPY_MAGIC[i]) {
      throw new Error('Invalid .npy file: missing magic bytes.');
    }
  }
}

function parseNpyHeader(headerText: string): ParsedNpyHeader {
  const descr = parseHeaderStringValue(headerText, 'descr');
  const fortranOrder = parseHeaderBooleanValue(headerText, 'fortran_order');
  const shape = parseHeaderShapeValue(headerText);

  return {
    descr,
    fortranOrder,
    shape
  };
}

function parseHeaderStringValue(headerText: string, key: string): string {
  const match = new RegExp(`['"]${key}['"]\\s*:\\s*['"]([^'"]+)['"]`).exec(headerText);
  if (!match?.[1]) {
    throw new Error(`Invalid .npy header: missing "${key}".`);
  }

  return match[1];
}

function parseHeaderBooleanValue(headerText: string, key: string): boolean {
  const match = new RegExp(`['"]${key}['"]\\s*:\\s*(True|False)`).exec(headerText);
  if (!match?.[1]) {
    throw new Error(`Invalid .npy header: missing "${key}".`);
  }

  return match[1] === 'True';
}

function parseHeaderShapeValue(headerText: string): number[] {
  const match = /['"]shape['"]\s*:\s*\(([^)]*)\)/.exec(headerText);
  if (!match?.[1]) {
    throw new Error('Invalid .npy header: missing "shape".');
  }

  const shape = match[1]
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .map((part) => Number(part));

  if (shape.length === 0 || shape.some((value) => !Number.isInteger(value) || value <= 0)) {
    throw new Error('Invalid .npy header: shape must contain positive integer dimensions.');
  }

  return shape;
}

function parseDtype(descr: string): ParsedDtype {
  if (descr === '<f4') {
    return { kind: 'float32', bytesPerComponent: 4 };
  }
  if (descr === '<f8') {
    return { kind: 'float64', bytesPerComponent: 8 };
  }
  if (descr === '|u1' || descr === '<u1') {
    return { kind: 'uint8', bytesPerComponent: 1 };
  }

  throw new Error(`Unsupported .npy dtype "${descr}".`);
}

function convertNpyDataToRgba8(
  bytes: Uint8Array,
  dataOffset: number,
  entryCount: number,
  componentCount: number,
  dtype: ParsedDtype
): Uint8Array {
  const rgba8 = new Uint8Array(entryCount * 4);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const data = bytes.subarray(dataOffset);

  for (let entryIndex = 0; entryIndex < entryCount; entryIndex += 1) {
    const inBase = entryIndex * componentCount;
    const outBase = entryIndex * 4;

    rgba8[outBase + 0] = readColormapComponent(data, view, dataOffset, inBase + 0, dtype);
    rgba8[outBase + 1] = readColormapComponent(data, view, dataOffset, inBase + 1, dtype);
    rgba8[outBase + 2] = readColormapComponent(data, view, dataOffset, inBase + 2, dtype);
    rgba8[outBase + 3] =
      componentCount === 4
        ? readColormapComponent(data, view, dataOffset, inBase + 3, dtype)
        : 255;
  }

  return rgba8;
}

function readColormapComponent(
  data: Uint8Array,
  view: DataView,
  dataOffset: number,
  componentIndex: number,
  dtype: ParsedDtype
): number {
  if (dtype.kind === 'uint8') {
    return data[componentIndex] ?? 0;
  }

  const byteOffset = dataOffset + componentIndex * dtype.bytesPerComponent;
  const value =
    dtype.kind === 'float32'
      ? view.getFloat32(byteOffset, true)
      : view.getFloat64(byteOffset, true);

  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error('Invalid colormap value: float components must be finite values in [0, 1].');
  }

  return Math.round(value * 255);
}

function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function clampFiniteUnit(value: number): number {
  return Number.isFinite(value) ? clampUnit(value) : 0;
}

function rgbBytesToHsv(rgb: [number, number, number]): [number, number, number] {
  const r = clampByte(rgb[0]) / 255;
  const g = clampByte(rgb[1]) / 255;
  const b = clampByte(rgb[2]) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;

  if (delta === 0) {
    return [0, 0, max];
  }

  let h = 0;
  if (max === r) {
    h = ((g - b) / delta) % 6;
  } else if (max === g) {
    h = (b - r) / delta + 2;
  } else {
    h = (r - g) / delta + 4;
  }

  h /= 6;
  if (h < 0) {
    h += 1;
  }

  return [h, max === 0 ? 0 : delta / max, max];
}

function hsvToRgbBytes(h: number, s: number, v: number): [number, number, number] {
  const hue = ((h % 1) + 1) % 1;
  const saturation = clampFiniteUnit(s);
  const value = clampFiniteUnit(v);
  const c = value * saturation;
  const hp = hue * 6;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const m = value - c;

  let r = 0;
  let g = 0;
  let b = 0;
  if (hp < 1) {
    r = c;
    g = x;
  } else if (hp < 2) {
    r = x;
    g = c;
  } else if (hp < 3) {
    g = c;
    b = x;
  } else if (hp < 4) {
    g = x;
    b = c;
  } else if (hp < 5) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }

  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255)
  ];
}

function clampByte(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.max(0, Math.min(255, Math.round(value)));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
