import { describe, expect, it } from 'vitest';
import {
  applyViewerPaneAction,
  getViewerPaneId,
  sameViewerPaneLayout,
  type ViewerPaneDivider,
  assignActiveViewerPaneSession,
  assignViewerPaneSession,
  activateViewerPane,
  collectAllViewerPaneLeaves,
  collectViewerPaneLeaves,
  computeViewerPaneRects,
  countViewerPaneLeaves,
  createSinglePaneLayout,
  getActiveViewerPaneSessionId,
  isSingleViewerPaneLayout,
  normalizeActivePanePath,
  pruneViewerPaneSessions,
  resetViewerPaneLayout,
  splitActiveViewerPane
} from '../src/viewer-pane-layout';

describe('viewer pane layout', () => {
  it('starts as one active leaf and resets to a single pane', () => {
    const split = splitActiveViewerPane(createSinglePaneLayout(), 'vertical');

    expect(countViewerPaneLeaves(split.root)).toBe(2);
    expect(resetViewerPaneLayout()).toEqual(createSinglePaneLayout());
  });

  it('assigns sessions to active panes and copies the assignment when splitting', () => {
    const assigned = assignActiveViewerPaneSession(createSinglePaneLayout(), 'session-1');
    const split = splitActiveViewerPane(assigned, 'vertical');

    expect(getActiveViewerPaneSessionId(split)).toBe('session-1');
    expect(collectViewerPaneLeaves(split)).toEqual([
      { id: 'A', path: [0], sessionId: 'session-1', active: false },
      { id: 'B', clonedFrom: 'A', path: [1], sessionId: 'session-1', active: true }
    ]);
  });

  it('assigns a target pane session and activates that pane', () => {
    const split = splitActiveViewerPane(createSinglePaneLayout('session-1'), 'vertical');
    const assigned = assignViewerPaneSession(split, [0], 'session-2');

    expect(assigned.activePanePath).toEqual([0]);
    expect(getActiveViewerPaneSessionId(assigned)).toBe('session-2');
    expect(collectViewerPaneLeaves(assigned)).toEqual([
      { id: 'A', path: [0], sessionId: 'session-2', active: true },
      { id: 'B', clonedFrom: 'A', path: [1], sessionId: 'session-1', active: false }
    ]);
  });

  it('prunes closed session assignments to the fallback session', () => {
    const split = splitActiveViewerPane(createSinglePaneLayout('session-1'), 'vertical');
    const assigned = assignViewerPaneSession(split, [0], 'session-2');

    expect(collectViewerPaneLeaves(pruneViewerPaneSessions(
      assigned,
      new Set(['session-1']),
      'session-1'
    ))).toEqual([
      { id: 'A', path: [0], sessionId: 'session-1', active: true },
      { id: 'B', clonedFrom: 'A', path: [1], sessionId: 'session-1', active: false }
    ]);
  });

  it('splits the active pane and focuses the new right or bottom child', () => {
    const vertical = splitActiveViewerPane(createSinglePaneLayout(), 'vertical');
    expect(vertical.activePanePath).toEqual([1]);

    const horizontal = splitActiveViewerPane(vertical, 'horizontal');
    expect(horizontal.activePanePath).toEqual([1, 1]);
    expect(countViewerPaneLeaves(horizontal.root)).toBe(3);
  });

  it('normalizes invalid active paths to the first leaf', () => {
    const layout = splitActiveViewerPane(createSinglePaneLayout(), 'vertical');

    expect(normalizeActivePanePath(layout.root, [9])).toEqual([0]);
    expect(activateViewerPane(layout, [9]).activePanePath).toEqual([0]);
  });

  it('computes equal pane rects for vertical and nested horizontal splits', () => {
    const vertical = splitActiveViewerPane(createSinglePaneLayout(), 'vertical');
    const nested = splitActiveViewerPane(vertical, 'horizontal');

    expect(computeViewerPaneRects(nested, { width: 800, height: 600 })).toEqual([
      {
        path: [0],
        rect: { x: 0, y: 0, width: 400, height: 600 },
        viewport: { width: 400, height: 600 },
        active: false
      },
      {
        path: [1, 0],
        rect: { x: 400, y: 0, width: 400, height: 300 },
        viewport: { width: 400, height: 300 },
        active: false
      },
      {
        path: [1, 1],
        rect: { x: 400, y: 300, width: 400, height: 300 },
        viewport: { width: 400, height: 300 },
        active: true
      }
    ]);
  });
});

describe('comparison layout actions', () => {
  const single = createSinglePaneLayout('first');
  const pair = assignViewerPaneSession(splitActiveViewerPane(single, 'vertical'), [1], 'second');
  const grid = assignViewerPaneSession(assignViewerPaneSession(
    applyViewerPaneAction(pair, { kind: 'preset', preset: '2x2' }), [1, 0], 'third'
  ), [1, 1], 'fourth');

  it('returns from four to two to one to four with the same IDs, sessions, order and focus', () => {
    const swapped = applyViewerPaneAction(grid, { kind: 'swap', firstId: 'B', secondId: 'C' });
    const two = applyViewerPaneAction(swapped, { kind: 'preset', preset: '2' });
    expect(collectAllViewerPaneLeaves(two).map(pane => [pane.id, pane.hidden]))
      .toEqual([['A', false], ['C', true], ['B', true], ['D', false]]);
    const one = applyViewerPaneAction(two, { kind: 'preset', preset: 'single' });
    expect(applyViewerPaneAction(one, { kind: 'preset', preset: 'single' })).toBe(one);
    expect(collectAllViewerPaneLeaves(one).map(pane => [pane.id, pane.active, pane.hidden]))
      .toEqual([['A', false, true], ['C', false, true], ['B', false, true], ['D', true, false]]);
    const restored = applyViewerPaneAction(one, { kind: 'preset', preset: '2x2' });
    expect(collectViewerPaneLeaves(restored)).toEqual(collectViewerPaneLeaves(swapped));
    expect(restored.nextId).toBe(swapped.nextId);
    expect(restored.maximized).toBe(false);
  });

  it('remembers a chosen pair independently of the full grid order', () => {
    const two = applyViewerPaneAction(grid, { kind: 'preset', preset: '2' });
    const changed = applyViewerPaneAction(two, { kind: 'show', id: 'C', replaceId: 'A' });
    expect(collectViewerPaneLeaves(changed).map(pane => pane.id)).toEqual(['C', 'D']);
    expect(getActiveViewerPaneSessionId(changed)).toBe('third');
    const full = applyViewerPaneAction(changed, { kind: 'preset', preset: '2x2' });
    expect(collectViewerPaneLeaves(full).map(pane => pane.id)).toEqual(['A', 'B', 'C', 'D']);
    const restored = applyViewerPaneAction(activateViewerPane(full, [1, 1]), { kind: 'preset', preset: 'stacked' });
    expect(collectViewerPaneLeaves(restored).map(pane => pane.id)).toEqual(['C', 'D']);
    expect(getActiveViewerPaneSessionId(restored)).toBe('fourth');
    const swapped = applyViewerPaneAction(restored, { kind: 'swap', firstId: 'C', secondId: 'D' });
    expect(collectAllViewerPaneLeaves(swapped).map(pane => pane.id)).toEqual(['A', 'B', 'D', 'C']);
    const swappedGrid = applyViewerPaneAction(full, { kind: 'swap', firstId: 'C', secondId: 'D' });
    const swappedPair = applyViewerPaneAction(swappedGrid, { kind: 'preset', preset: '2' });
    expect(collectViewerPaneLeaves(swappedPair).map(pane => pane.id)).toEqual(['D', 'C']);
    expect(applyViewerPaneAction(two, { kind: 'show', id: 'Q' })).toBe(two);
    expect(applyViewerPaneAction(two, { kind: 'show', id: 'B', replaceId: 'Q' })).toBe(two);
  });

  it('remembers the pair and grid dividers independently across presets and screen rotation', () => {
    const rows = applyViewerPaneAction(grid, { kind: 'resize', path: [], ratio: 0.4 });
    const top = applyViewerPaneAction(rows, { kind: 'resize', path: [0], ratio: 0.6 });
    const sized = applyViewerPaneAction(top, { kind: 'resize', path: [1], ratio: 0.7 });
    const two = applyViewerPaneAction(sized, { kind: 'preset', preset: '2' });
    const adjusted = applyViewerPaneAction(two, { kind: 'resize', path: [], ratio: 0.3 });
    const one = applyViewerPaneAction(adjusted, { kind: 'preset', preset: 'single' });
    const restored = applyViewerPaneAction(one, { kind: 'preset', preset: '2x2' });
    expect(restored.root).toEqual(sized.root);
    const rotated = applyViewerPaneAction(restored, { kind: 'preset', preset: 'stacked' });
    expect(rotated.root).toMatchObject({ orientation: 'horizontal', ratio: 0.3 });
    const reset = applyViewerPaneAction(rotated, { kind: 'equalize' });
    const landscape = applyViewerPaneAction(reset, { kind: 'preset', preset: '2' });
    expect(landscape.root).toMatchObject({ orientation: 'vertical', ratio: 0.5 });
  });

  it('switches to either kind of hidden pane in single view and restores the resized split', () => {
    const two = applyViewerPaneAction(grid, { kind: 'preset', preset: '2' });
    const sized = applyViewerPaneAction(two, { kind: 'resize', path: [], ratio: 0.66 });
    const one = applyViewerPaneAction(sized, { kind: 'preset', preset: 'single' });
    const left = applyViewerPaneAction(one, { kind: 'show', id: 'A' });
    expect(left.root).toBe(one.root);
    expect(left.maximized).toBe(true);
    const changed = applyViewerPaneAction(left, { kind: 'show', id: 'B' });
    expect(collectAllViewerPaneLeaves(changed).filter(pane => !pane.hidden).map(pane => pane.id)).toEqual(['B']);
    const assigned = assignActiveViewerPaneSession(changed, 'updated');
    const restored = applyViewerPaneAction(assigned, { kind: 'preset', preset: '2' });
    expect(restored.root).toMatchObject({ ratio: 0.66 });
    expect(restored.maximized).toBe(false);
    const full = applyViewerPaneAction(restored, { kind: 'preset', preset: '2x2' });
    expect(collectViewerPaneLeaves(full).map(pane => pane.sessionId)).toEqual(['first', 'updated', 'third', 'fourth']);
  });

  it('only removes explicitly closed panes and keeps hidden panes accessible from the last visible leaf', () => {
    const two = applyViewerPaneAction(grid, { kind: 'preset', preset: '2' });
    const one = applyViewerPaneAction(two, { kind: 'close', id: 'D' });
    expect(one.root.type).toBe('leaf');
    expect(isSingleViewerPaneLayout(one)).toBe(false);
    expect(collectAllViewerPaneLeaves(one).map(pane => pane.id)).toEqual(['A', 'B', 'C']);
    const changed = applyViewerPaneAction(one, { kind: 'show', id: 'C' });
    expect(getActiveViewerPaneSessionId(changed)).toBe('third');
    const closed = applyViewerPaneAction(changed, { kind: 'close', id: 'A' });
    expect(collectAllViewerPaneLeaves(closed).map(pane => pane.id)).toEqual(['B', 'C']);
    const last = applyViewerPaneAction(closed, { kind: 'close', id: 'C' });
    expect(isSingleViewerPaneLayout(last)).toBe(true);
    expect(getActiveViewerPaneSessionId(last)).toBe('second');
    const expanded = applyViewerPaneAction(closed, { kind: 'preset', preset: '2x2' });
    expect(collectViewerPaneLeaves(expanded).map(pane => pane.id)).toEqual(['B', 'C', 'E', 'F']);
  });

  it('prunes stale hidden assignments and keeps retained panes on manual splits', () => {
    const two = applyViewerPaneAction(grid, { kind: 'preset', preset: '2' });
    const valid = new Set(['first', 'second', 'fourth']);
    const pruned = pruneViewerPaneSessions(two, valid, 'first');
    expect(pruned.root).toBe(two.root);
    expect(sameViewerPaneLayout(two, pruned)).toBe(false);
    expect(sameViewerPaneLayout(pruned, structuredClone(pruned))).toBe(true);
    expect(pruneViewerPaneSessions(pruned, valid, 'first')).toBe(pruned);
    const next = splitActiveViewerPane(activateViewerPane(pruned, [0]), 'horizontal');
    expect(collectAllViewerPaneLeaves(next).map(pane => [pane.id, pane.sessionId])).toEqual([
      ['A', 'first'], ['E', 'first'], ['B', 'second'], ['C', 'first'], ['D', 'fourth']
    ]);
  });

  it('preserves pane identity and active image through presets, swaps and closes', () => {
    const initialGrid = applyViewerPaneAction(pair, { kind: 'preset', preset: '2x2' });
    expect(collectViewerPaneLeaves(initialGrid).map(({ id, clonedFrom, sessionId }) => [id, clonedFrom, sessionId]))
      .toEqual([['A', undefined, 'first'], ['B', 'A', 'second'], ['C', 'B', 'second'], ['D', 'B', 'second']]);
    const swapped = applyViewerPaneAction(initialGrid, { kind: 'swap', firstId: 'A', secondId: 'B' });
    expect(swapped.activePanePath).toEqual([0, 0]);
    expect(getActiveViewerPaneSessionId(swapped)).toBe('second');
    expect(getViewerPaneId(swapped, [0, 1])).toBe('A');
    const closed = applyViewerPaneAction(swapped, { kind: 'close', id: 'B' });
    expect(closed.activePanePath).toEqual([0]);
    expect(getActiveViewerPaneSessionId(closed)).toBe('first');
    const next = splitActiveViewerPane(closed, 'horizontal');
    expect(getViewerPaneId(next, next.activePanePath)).toBe('E');
    expect(collectViewerPaneLeaves(initialGrid).map(pane => pane.id)).toEqual(['A', 'B', 'C', 'D']);
    const reduced = applyViewerPaneAction(activateViewerPane(initialGrid, [1, 1]), { kind: 'preset', preset: 'stacked' });
    expect(collectViewerPaneLeaves(reduced).map(pane => pane.id)).toEqual(['A', 'D']);
    expect(computeViewerPaneRects(reduced, { width: 600, height: 400 })[1].rect.y).toBe(200);
  });

  it('maximizes one pane and keeps the other assignments and their positions intact', () => {
    const layout = applyViewerPaneAction(pair, { kind: 'preset', preset: '1+2' });
    const full = applyViewerPaneAction(layout, { kind: 'maximize', id: 'C' });
    const dividers: ViewerPaneDivider[] = [];
    const rects = computeViewerPaneRects(full, { width: 600, height: 400 }, dividers);
    expect(dividers).toEqual([]);
    expect(rects).toMatchObject([{ path: [1, 1], rect: { x: 0, y: 0, width: 600, height: 400 }, active: true }]);
    expect(collectViewerPaneLeaves(full)).toHaveLength(3);
    const restored = applyViewerPaneAction(full, { kind: 'maximize', id: 'C' });
    expect(restored.maximized).toBe(false);
    expect(restored.root).toBe(layout.root);
  });

  it('uses the same fractional split for rendering and divider placement and resets a row of three', () => {
    const layout = applyViewerPaneAction(pair, { kind: 'preset', preset: '3' });
    const adjusted = applyViewerPaneAction(layout, { kind: 'resize', path: [1], ratio: 0.75 });
    const dividers: ViewerPaneDivider[] = [];
    const viewport = { width: 600, height: 400 };
    expect(computeViewerPaneRects(adjusted, viewport, dividers).map(pane => pane.rect.width)).toEqual([200, 300, 100]);
    expect(dividers.map(d => d.offset)).toEqual([200, 300]);
    const reset = applyViewerPaneAction(adjusted, { kind: 'equalize' });
    expect(sameViewerPaneLayout(reset, layout)).toBe(true);
    expect(computeViewerPaneRects(reset, viewport).map(pane => pane.rect.width)).toEqual([200, 200, 200]);
    const clamped = applyViewerPaneAction(layout, { kind: 'resize', path: [], ratio: -2 });
    expect(computeViewerPaneRects(clamped, viewport)[0].rect.width).toBe(100);
    expect(computeViewerPaneRects(clamped, { width: 1200, height: 480 })[0].rect.width).toBe(120);
    expect(applyViewerPaneAction(layout, { kind: 'resize', path: [], ratio: NaN })).toBe(layout);
  });

  it('keeps independent sync choices through layout changes and ignores stale actions', () => {
    expect(pair.sync).toEqual({ view: true, cursor: true, roi: true, mode: 'pixel' });
    const sync = applyViewerPaneAction(pair, { kind: 'sync', patch: { cursor: false, mode: 'normalized' } });
    expect(sameViewerPaneLayout(pair, sync)).toBe(false);
    expect(splitActiveViewerPane(sync, 'horizontal').sync).toEqual({
      view: true, cursor: false, roi: true, mode: 'normalized'
    });
    expect(applyViewerPaneAction(pair, { kind: 'close', id: 'Q' })).toBe(pair);
    expect(applyViewerPaneAction(single, { kind: 'close', id: 'A' })).toBe(single);
    expect(applyViewerPaneAction(pair, { kind: 'swap', firstId: 'A', secondId: 'Q' })).toBe(pair);
  });
});
