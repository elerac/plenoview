import type { ViewportInfo, ViewportRect } from './types';

export type ViewerPaneSplitOrientation = 'vertical' | 'horizontal';
export type ViewerPanePath = number[];
export type ViewerPanePreset = 'single' | '2' | 'stacked' | '3' | '1+2' | '2x2';
export type ViewerPaneLabels = Record<string, { file: string; channel: string }>;

export interface ViewerPaneSync {
  view: boolean;
  cursor: boolean;
  roi: boolean;
  mode: 'pixel' | 'normalized';
}

export type ViewerPaneAction =
  | { kind: 'equalize' }
  | { kind: 'preset'; preset: ViewerPanePreset }
  | { kind: 'show'; id: string; replaceId?: string }
  | { kind: 'close' | 'maximize'; id: string }
  | { kind: 'swap'; firstId: string; secondId: string }
  | { kind: 'resize'; path: ViewerPanePath; ratio: number }
  | { kind: 'sync'; patch: Partial<ViewerPaneSync> };

interface ViewerPaneLeaf {
  type: 'leaf';
  id: string;
  clonedFrom?: string;
  sessionId: string | null;
}

export type ViewerPaneNode =
  | ViewerPaneLeaf
  | {
      type: 'split';
      orientation: ViewerPaneSplitOrientation;
      ratio: number;
      children: [ViewerPaneNode, ViewerPaneNode];
    };

export interface ViewerPaneLayoutState {
  root: ViewerPaneNode;
  activePanePath: ViewerPanePath;
  sync: ViewerPaneSync;
  maximized: boolean;
  nextId: number;
  // Only panes outside the current split tree need separate storage. The
  // order includes the visible IDs so a temporary pair can occupy any slots.
  retained?: { order: string[]; hidden: ViewerPaneLeaf[] };
  lastPair?: [string, string];
  pairRatio?: number;
  gridRatios?: [number, number, number];
}

export interface ViewerPaneRenderInfo {
  path: ViewerPanePath;
  rect: ViewportRect;
  viewport: ViewportInfo;
  active: boolean;
}

export interface ViewerPaneDivider {
  path: ViewerPanePath;
  orientation: ViewerPaneSplitOrientation;
  rect: ViewportRect;
  ratio: number;
  offset: number;
}

export interface ViewerPaneLeafInfo extends Omit<ViewerPaneLeaf, 'type'> {
  path: ViewerPanePath;
  active: boolean;
}

export interface ViewerPaneAssignment extends Omit<ViewerPaneLeafInfo, 'path'> {
  hidden: boolean;
}

export const MIN_PANE_RATIO = 0.1;
export const MAX_PANE_RATIO = 1 - MIN_PANE_RATIO;

function paneId(index: number): string {
  let id = '';
  do {
    id = String.fromCharCode(65 + index % 26) + id;
    index = Math.floor(index / 26) - 1;
  } while (index >= 0);
  return id;
}

export function createSinglePaneLayout(sessionId: string | null = null): ViewerPaneLayoutState {
  return {
    root: { type: 'leaf', id: paneId(0), sessionId },
    activePanePath: [],
    sync: { view: true, cursor: true, roi: true, mode: 'pixel' },
    maximized: false,
    nextId: 1
  };
}

export function resetViewerPaneLayout(sessionId: string | null = null): ViewerPaneLayoutState {
  return createSinglePaneLayout(sessionId);
}

export function activateViewerPane(
  layout: ViewerPaneLayoutState,
  path: ViewerPanePath
): ViewerPaneLayoutState {
  const activePanePath = normalizeActivePanePath(layout.root, path);
  return samePanePath(layout.activePanePath, activePanePath) ? layout : { ...layout, activePanePath };
}

function split(
  orientation: ViewerPaneSplitOrientation,
  first: ViewerPaneNode,
  second: ViewerPaneNode,
  ratio = 0.5
): ViewerPaneNode {
  return { type: 'split', orientation, ratio, children: [first, second] };
}

function cloneLeaf(leaf: ViewerPaneLeaf, index: number): ViewerPaneLeaf {
  return { type: 'leaf', id: paneId(index), clonedFrom: leaf.id, sessionId: leaf.sessionId };
}

function treeLeaves(node: ViewerPaneNode): ViewerPaneLeaf[] {
  return node.type === 'leaf' ? [node] : node.children.flatMap(treeLeaves);
}

function allLeaves(layout: ViewerPaneLayoutState): ViewerPaneLeaf[] {
  const leaves = treeLeaves(layout.root);
  if (!layout.retained) return leaves;
  const byId = new Map([...leaves, ...layout.retained.hidden].map(leaf => [leaf.id, leaf]));
  return layout.retained.order.map(id => byId.get(id)!);
}

// Paths only exist within the current split tree. Use IDs for assignments,
// labels and view settings, including panes temporarily out of sight.
export function collectAllViewerPaneLeaves(layout: ViewerPaneLayoutState): ViewerPaneAssignment[] {
  const activeId = getViewerPaneId(layout, layout.activePanePath);
  const hiddenIds = new Set(layout.retained?.hidden.map(leaf => leaf.id));
  return allLeaves(layout).map(({ id, sessionId, clonedFrom }) => ({
    id, sessionId, ...(clonedFrom ? { clonedFrom } : {}), active: id === activeId,
    hidden: layout.maximized ? id !== activeId : hiddenIds.has(id)
  }));
}

function withPaneTree(
  layout: ViewerPaneLayoutState,
  root: ViewerPaneNode,
  activePanePath: ViewerPanePath,
  all: ViewerPaneLeaf[],
  maximized = false
): ViewerPaneLayoutState {
  const leaves = treeLeaves(root);
  const visible = new Set(leaves.map(leaf => leaf.id));
  const hidden = all.filter(leaf => !visible.has(leaf.id));
  const retained = hidden.length || leaves.some((leaf, index) => leaf !== all[index])
    ? { order: all.map(leaf => leaf.id), hidden } : undefined;
  let lastPair = layout.lastPair;
  if (leaves.length === 2) lastPair = [leaves[0].id, leaves[1].id];
  else if (lastPair?.some(id => !all.some(leaf => leaf.id === id))) lastPair = undefined;
  return { ...layout, root, activePanePath, retained, lastPair, maximized: maximized && root.type === 'split' };
}

export function splitActiveViewerPane(
  layout: ViewerPaneLayoutState,
  orientation: ViewerPaneSplitOrientation
): ViewerPaneLayoutState {
  const path = normalizeActivePanePath(layout.root, layout.activePanePath);
  const leaf = getLeaf(layout.root, path);
  const clone = cloneLeaf(leaf, layout.nextId);
  const root = replaceAtPath(layout.root, path, split(orientation, leaf, clone));
  const all = allLeaves(layout);
  all.splice(all.indexOf(leaf) + 1, 0, clone);
  return { ...withPaneTree(layout, root, [...path, 1], all), nextId: layout.nextId + 1 };
}

// Store only divider positions, never snapshots of assignments or views.
function presetRatios(layout: ViewerPaneLayoutState) {
  const { root } = layout;
  const ratios = { pairRatio: layout.pairRatio, gridRatios: layout.gridRatios };
  if (root.type === 'leaf') return ratios;
  const [a, b] = root.children;
  if (a.type === 'leaf' && b.type === 'leaf') {
    ratios.pairRatio = root.ratio;
  } else if (root.orientation === 'horizontal' && a.type === 'split' && b.type === 'split' &&
    a.orientation === 'vertical' && b.orientation === 'vertical' && countViewerPaneLeaves(root) === 4) {
    ratios.gridRatios = [root.ratio, a.ratio, b.ratio];
  }
  return ratios;
}

function applyPreset(layout: ViewerPaneLayoutState, preset: ViewerPanePreset): ViewerPaneLayoutState {
  if (preset === 'single') {
    return layout.maximized || layout.root.type === 'leaf' ? layout : { ...layout, maximized: true };
  }
  const size = preset === '2' || preset === 'stacked' ? 2 : preset === '2x2' ? 4 : 3;
  const active = getLeaf(layout.root, layout.activePanePath);
  const all = allLeaves(layout);
  let nextId = layout.nextId;
  while (all.length < size) all.push(cloneLeaf(active, nextId++));
  // Keep the inspected pane and its previous partner, including their order.
  const leaves = size === 2 && layout.lastPair?.includes(active.id)
    ? layout.lastPair.map(id => all.find(leaf => leaf.id === id)!)
    : all.slice(0, size);
  if (!leaves.includes(active)) leaves[size - 1] = active;
  const [a, b, c, d] = leaves;
  const ratios = presetRatios(layout);
  const [row, top, bottom] = ratios.gridRatios ?? [];
  const root = size === 2
    ? split(preset === 'stacked' ? 'horizontal' : 'vertical', a, b, ratios.pairRatio)
    : preset === '3'
      ? split('vertical', a, split('vertical', b, c), 1 / 3)
      : preset === '1+2'
        ? split('vertical', a, split('horizontal', b, c))
        : split('horizontal', split('vertical', a, b, top), split('vertical', c, d, bottom), row);
  // Restoring the current preset from single view must not reset its dividers.
  if (samePaneNode(root, layout.root, true)) return layout.maximized ? { ...layout, maximized: false } : layout;
  return { ...withPaneTree(layout, root, findLeafPath(root, active.id)!, all), ...ratios, nextId };
}

export function applyViewerPaneAction(
  layout: ViewerPaneLayoutState,
  action: ViewerPaneAction
): ViewerPaneLayoutState {
  switch (action.kind) {
    case 'equalize': {
      const root = equalize(layout.root);
      return root === layout.root ? layout : { ...layout, root };
    }
    case 'sync': {
      const sync = { ...layout.sync, ...action.patch };
      return sameSync(layout.sync, sync) ? layout : { ...layout, sync };
    }
    case 'preset': {
      return applyPreset(layout, action.preset);
    }
    case 'show': {
      const path = findLeafPath(layout.root, action.id);
      if (path) return activateViewerPane(layout, path);
      const leaf = layout.retained?.hidden.find(pane => pane.id === action.id);
      const target = action.replaceId === undefined ? layout.activePanePath : findLeafPath(layout.root, action.replaceId);
      if (!leaf || !target) return layout;
      const root = replaceAtPath(layout.root, target, leaf);
      return withPaneTree(layout, root, target, allLeaves(layout), layout.maximized);
    }
    case 'maximize': {
      const path = findLeafPath(layout.root, action.id);
      if (!path?.length) return layout;
      return { ...layout, activePanePath: path, maximized: !layout.maximized || !samePanePath(path, layout.activePanePath) };
    }
    case 'resize': {
      const node = getPaneNode(layout.root, action.path);
      if (node?.type !== 'split' || !Number.isFinite(action.ratio)) return layout;
      const ratio = Math.max(MIN_PANE_RATIO, Math.min(MAX_PANE_RATIO, action.ratio));
      if (node.ratio === ratio) return layout;
      return { ...layout, root: replaceAtPath(layout.root, action.path, { ...node, ratio }) };
    }
    case 'swap': {
      const first = findLeafPath(layout.root, action.firstId);
      const second = findLeafPath(layout.root, action.secondId);
      if (!first || !second || action.firstId === action.secondId) return layout;
      const a = getLeaf(layout.root, first);
      const b = getLeaf(layout.root, second);
      const root = replaceAtPath(replaceAtPath(layout.root, first, b), second, a);
      const activePanePath = findLeafPath(root, getViewerPaneId(layout, layout.activePanePath))!;
      const all = allLeaves(layout).map(leaf => leaf === a ? b : leaf === b ? a : leaf);
      const next = withPaneTree(layout, root, activePanePath, all, layout.maximized);
      const pair = layout.lastPair;
      if (pair?.includes(a.id) && pair.includes(b.id)) next.lastPair = [pair[1], pair[0]];
      return next;
    }
    case 'close': {
      const path = findLeafPath(layout.root, action.id);
      const all = allLeaves(layout).filter(leaf => leaf.id !== action.id);
      if (!path) {
        if (!layout.retained?.hidden.some(leaf => leaf.id === action.id)) return layout;
        return withPaneTree(layout, layout.root, layout.activePanePath, all, layout.maximized);
      }
      if (!path.length) return all.length ? withPaneTree(layout, all[0], [], all) : layout;
      const parentPath = path.slice(0, -1);
      const parent = getPaneNode(layout.root, parentPath);
      if (!parent || parent.type !== 'split') return layout;
      const sibling = parent.children[path[path.length - 1] === 0 ? 1 : 0];
      const root = replaceAtPath(layout.root, parentPath, sibling);
      const activePanePath = findLeafPath(root, getViewerPaneId(layout, layout.activePanePath))
        ?? findFirstLeafPath(sibling, parentPath);
      return withPaneTree(layout, root, activePanePath, all, layout.maximized);
    }
  }
}

// Parallel subdivisions share space evenly, including a row of three columns.
function subdivisions(node: ViewerPaneNode, orientation: ViewerPaneSplitOrientation): number {
  return node.type === 'split' && node.orientation === orientation
    ? subdivisions(node.children[0], orientation) + subdivisions(node.children[1], orientation)
    : 1;
}

function equalize(node: ViewerPaneNode): ViewerPaneNode {
  if (node.type === 'leaf') return node;
  const first = equalize(node.children[0]);
  const second = equalize(node.children[1]);
  const ratio = subdivisions(first, node.orientation) / subdivisions(node, node.orientation);
  return node.ratio === ratio && first === node.children[0] && second === node.children[1]
    ? node : { ...node, ratio, children: [first, second] };
}

export function assignActiveViewerPaneSession(
  layout: ViewerPaneLayoutState,
  sessionId: string | null
): ViewerPaneLayoutState {
  return assignViewerPaneSession(layout, layout.activePanePath, sessionId, false);
}

export function assignViewerPaneSession(
  layout: ViewerPaneLayoutState,
  path: ViewerPanePath,
  sessionId: string | null,
  activate = true
): ViewerPaneLayoutState {
  const normalized = normalizeActivePanePath(layout.root, path);
  const leaf = getLeaf(layout.root, normalized);
  const root = leaf.sessionId === sessionId
    ? layout.root : replaceAtPath(layout.root, normalized, { ...leaf, sessionId });
  const activePanePath = activate ? normalized : normalizeActivePanePath(root, layout.activePanePath);
  return root === layout.root && samePanePath(activePanePath, layout.activePanePath)
    ? layout : { ...layout, root, activePanePath };
}

export function getActiveViewerPaneSessionId(layout: ViewerPaneLayoutState): string | null {
  return getViewerPaneSessionId(layout, layout.activePanePath);
}

export function getViewerPaneSessionId(layout: ViewerPaneLayoutState, path: ViewerPanePath): string | null {
  return getLeaf(layout.root, path).sessionId;
}

export function getViewerPaneId(layout: ViewerPaneLayoutState, path: ViewerPanePath): string {
  return getLeaf(layout.root, path).id;
}

export function collectViewerPaneLeaves(layout: ViewerPaneLayoutState): ViewerPaneLeafInfo[] {
  const activePanePath = normalizeActivePanePath(layout.root, layout.activePanePath);
  const leaves: ViewerPaneLeafInfo[] = [];
  function visit(node: ViewerPaneNode, path: ViewerPanePath): void {
    if (node.type === 'leaf') {
      const { id, sessionId, clonedFrom } = node;
      leaves.push({ id, sessionId, ...(clonedFrom ? { clonedFrom } : {}), path, active: samePanePath(path, activePanePath) });
    } else {
      visit(node.children[0], [...path, 0]);
      visit(node.children[1], [...path, 1]);
    }
  }
  visit(layout.root, []);
  return leaves;
}

export function pruneViewerPaneSessions(
  layout: ViewerPaneLayoutState,
  validSessionIds: ReadonlySet<string>,
  fallbackSessionId: string | null
): ViewerPaneLayoutState {
  function pruneLeaf(leaf: ViewerPaneLeaf): ViewerPaneLeaf {
    const sessionId = leaf.sessionId && validSessionIds.has(leaf.sessionId) ? leaf.sessionId : fallbackSessionId;
    return sessionId === leaf.sessionId ? leaf : { ...leaf, sessionId };
  }
  function prune(node: ViewerPaneNode): ViewerPaneNode {
    if (node.type === 'leaf') return pruneLeaf(node);
    const first = prune(node.children[0]);
    const second = prune(node.children[1]);
    return first === node.children[0] && second === node.children[1] ? node : { ...node, children: [first, second] };
  }
  const root = prune(layout.root);
  let retained = layout.retained;
  if (retained) {
    const previous = retained.hidden;
    const hidden = previous.map(pruneLeaf);
    if (hidden.some((leaf, index) => leaf !== previous[index])) retained = { ...retained, hidden };
  }
  return root === layout.root && retained === layout.retained
    ? layout : { ...layout, root, retained, activePanePath: normalizeActivePanePath(root, layout.activePanePath) };
}

export function normalizeViewerPaneLayout(layout: ViewerPaneLayoutState): ViewerPaneLayoutState {
  return activateViewerPane(layout, layout.activePanePath);
}

export function normalizeActivePanePath(root: ViewerPaneNode, path: ViewerPanePath): ViewerPanePath {
  const node = getPaneNode(root, path);
  return node?.type === 'leaf' ? [...path] : findFirstLeafPath(root);
}

export function countViewerPaneLeaves(node: ViewerPaneNode): number {
  if (node.type === 'leaf') return 1;
  return countViewerPaneLeaves(node.children[0]) + countViewerPaneLeaves(node.children[1]);
}

export function isSingleViewerPaneLayout(layout: ViewerPaneLayoutState): boolean {
  return layout.root.type === 'leaf' && !layout.retained?.hidden.length;
}

export function computeViewerPaneRects(
  layout: ViewerPaneLayoutState,
  viewport: ViewportInfo,
  dividers?: ViewerPaneDivider[]
): ViewerPaneRenderInfo[] {
  const full = { x: 0, y: 0, width: Math.max(1, Math.floor(viewport.width)), height: Math.max(1, Math.floor(viewport.height)) };
  const activePath = normalizeActivePanePath(layout.root, layout.activePanePath);
  const panes: ViewerPaneRenderInfo[] = [];
  function visit(node: ViewerPaneNode, path: ViewerPanePath, rect: ViewportRect): void {
    if (node.type === 'leaf') {
      panes.push({
        path, rect, active: samePanePath(path, activePath),
        viewport: { width: Math.max(1, rect.width), height: Math.max(1, rect.height) }
      });
      return;
    }
    const { orientation, ratio } = node;
    const length = orientation === 'vertical' ? 'width' : 'height';
    const origin = orientation === 'vertical' ? 'x' : 'y';
    // Leave room for selecting and restoring small panes, even after the
    // entire window shrinks. Keep both children accessible on narrow screens.
    const minimum = Math.min(Math.floor(rect[length] / 2), orientation === 'vertical' ? 100 : 64);
    const offset = Math.max(minimum, Math.min(rect[length] - minimum, Math.floor(rect[length] * ratio)));
    const visibleRatio = rect[length] > 0 && offset !== Math.floor(rect[length] * ratio) ? offset / rect[length] : ratio;
    dividers?.push({ path, rect, offset, orientation, ratio: visibleRatio });
    visit(node.children[0], [...path, 0], { ...rect, [length]: offset });
    visit(node.children[1], [...path, 1], {
      ...rect, [origin]: rect[origin] + offset, [length]: rect[length] - offset
    });
  }
  if (layout.maximized) visit(getLeaf(layout.root, activePath), activePath, full);
  else visit(layout.root, [], full);
  return panes;
}

export function findViewerPaneAtPoint(
  panes: readonly ViewerPaneRenderInfo[],
  point: { x: number; y: number }
): ViewerPaneRenderInfo | null {
  return panes.find(({ rect }) =>
    point.x >= rect.x && point.x <= rect.x + rect.width &&
    point.y >= rect.y && point.y <= rect.y + rect.height
  ) ?? null;
}

export function sameViewerPaneLayout(a: ViewerPaneLayoutState, b: ViewerPaneLayoutState): boolean {
  return a === b || (a.maximized === b.maximized && a.nextId === b.nextId && sameSync(a.sync, b.sync) &&
    a.pairRatio === b.pairRatio && sameNumbers(a.gridRatios ?? [], b.gridRatios ?? []) &&
    a.lastPair?.[0] === b.lastPair?.[0] && a.lastPair?.[1] === b.lastPair?.[1] &&
    sameRetainedPanes(a.retained, b.retained) &&
    samePanePath(a.activePanePath, b.activePanePath) && samePaneNode(a.root, b.root));
}

function sameRetainedPanes(a: ViewerPaneLayoutState['retained'], b: ViewerPaneLayoutState['retained']): boolean {
  if (a === b) return true;
  return !!a && !!b && a.order.length === b.order.length && a.order.every((id, index) => id === b.order[index]) &&
    a.hidden.length === b.hidden.length && a.hidden.every((leaf, index) => samePaneNode(leaf, b.hidden[index]));
}

function sameSync(a: ViewerPaneSync, b: ViewerPaneSync): boolean {
  return a === b || (a.view === b.view && a.cursor === b.cursor && a.roi === b.roi && a.mode === b.mode);
}

function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((entry, index) => entry === b[index]);
}

export const samePanePath = sameNumbers;

function replaceAtPath(node: ViewerPaneNode, path: ViewerPanePath, replacement: ViewerPaneNode): ViewerPaneNode {
  if (!path.length) return replacement;
  const [index, ...rest] = path;
  if (node.type === 'leaf' || (index !== 0 && index !== 1)) return node;
  const children: [ViewerPaneNode, ViewerPaneNode] = [...node.children];
  children[index] = replaceAtPath(children[index], rest, replacement);
  return { ...node, children };
}

function getPaneNode(node: ViewerPaneNode, path: ViewerPanePath): ViewerPaneNode | null {
  for (const index of path) {
    if (node.type === 'leaf' || (index !== 0 && index !== 1)) return null;
    node = node.children[index];
  }
  return node;
}

function getLeaf(root: ViewerPaneNode, path: ViewerPanePath): ViewerPaneLeaf {
  let node = getPaneNode(root, path);
  if (node?.type !== 'leaf') node = root;
  while (node.type === 'split') node = node.children[0];
  return node;
}

function findFirstLeafPath(node: ViewerPaneNode, prefix: ViewerPanePath = []): ViewerPanePath {
  return node.type === 'leaf' ? prefix : findFirstLeafPath(node.children[0], [...prefix, 0]);
}

function findLeafPath(node: ViewerPaneNode, id: string, path: ViewerPanePath = []): ViewerPanePath | null {
  if (node.type === 'leaf') return node.id === id ? path : null;
  return findLeafPath(node.children[0], id, [...path, 0]) ?? findLeafPath(node.children[1], id, [...path, 1]);
}

function samePaneNode(a: ViewerPaneNode, b: ViewerPaneNode, ignoreRatios = false): boolean {
  if (a === b) return true;
  if (a.type === 'leaf' || b.type === 'leaf') {
    return a.type === 'leaf' && b.type === 'leaf' && a.sessionId === b.sessionId && a.id === b.id && a.clonedFrom === b.clonedFrom;
  }
  return a.orientation === b.orientation && (ignoreRatios || a.ratio === b.ratio) &&
    samePaneNode(a.children[0], b.children[0], ignoreRatios) && samePaneNode(a.children[1], b.children[1], ignoreRatios);
}
