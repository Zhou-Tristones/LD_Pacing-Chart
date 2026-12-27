import { describe, expect, it } from 'vitest';
import {
  MAX_DOCK_PANES,
  addCategoryTab,
  defaultDockLayout,
  moveCategoryTab,
  normalizeDockLayout,
  splitCategoryTab,
} from './enemyDockLayout';
import type { EnemyCategory } from './types';

const categories: EnemyCategory[] = [
  { id: 'cat-a', name: 'A' },
  { id: 'cat-b', name: 'B' },
  { id: 'cat-c', name: 'C' },
  { id: 'cat-d', name: 'D' },
];

describe('enemy dock layout', () => {
  it('defaults to one pane with Uncategorized pinned first', () => {
    const layout = defaultDockLayout(categories);
    expect(layout.panes).toEqual([
      { id: 'pane-1', tabs: [null, 'cat-a', 'cat-b', 'cat-c', 'cat-d'], active: null },
    ]);
    expect(layout.sizes).toEqual([1]);
  });

  it('normalizes corrupt layouts, stale ids, pinned placement and duplicate tabs', () => {
    const normalized = normalizeDockLayout(
      {
        panes: [
          { id: 'left', tabs: ['cat-a', null, 'cat-a', 'ghost'], active: 'cat-b' },
          { id: 'left', tabs: ['cat-b', null, 'cat-b'], active: 'cat-b' },
          { id: 'empty', tabs: [null], active: null },
          'garbage',
        ],
        sizes: [3, 1],
      },
      categories,
    );
    expect(normalized.panes.map((pane) => pane.id)).toEqual(['left', 'pane-1']);
    expect(normalized.panes[0].tabs).toEqual([null, 'cat-a', 'cat-c', 'cat-d']);
    expect(normalized.panes[0].active).toBeNull();
    expect(normalized.panes[1].tabs).toEqual(['cat-b']);
    expect(normalized.panes[1].active).toBe('cat-b');
    expect(normalized.sizes).toEqual([0.75, 0.25]);
    expect(normalizeDockLayout(null, categories)).toEqual(defaultDockLayout(categories));
    expect(normalizeDockLayout({ panes: [{ id: 'x', tabs: [], active: null }] }, []).panes).toEqual([
      { id: 'pane-1', tabs: [null], active: null },
    ]);
  });

  it('reorders tabs inside a pane without moving Uncategorized', () => {
    const base = normalizeDockLayout(
      { panes: [{ id: 'pane-1', tabs: [null, 'cat-a', 'cat-b', 'cat-c', 'cat-d'], active: null }] },
      categories,
    );
    const moved = moveCategoryTab(base, categories, 'cat-d', 'pane-1', 1);
    expect(moved.panes[0].tabs).toEqual([null, 'cat-d', 'cat-a', 'cat-b', 'cat-c']);
    expect(moved.panes[0].active).toBe('cat-d');
    expect(moveCategoryTab(base, categories, null, 'pane-1', 0)).toBe(base);
    expect(moveCategoryTab(base, categories, 'cat-a', 'missing')).toEqual(base);
  });

  it('moves tabs across panes, keeps active valid and drops empty panes', () => {
    const twoPanes: Parameters<typeof normalizeDockLayout>[0] = {
      panes: [
        { id: 'pane-1', tabs: [null, 'cat-a'], active: 'cat-a' },
        { id: 'pane-2', tabs: ['cat-b'], active: 'cat-b' },
        { id: 'pane-3', tabs: ['cat-c', 'cat-d'], active: 'cat-c' },
      ],
      sizes: [0.2, 0.3, 0.5],
    };
    const base = normalizeDockLayout(twoPanes, categories);
    const merged = moveCategoryTab(base, categories, 'cat-b', 'pane-1');
    expect(merged.panes.map((pane) => pane.id)).toEqual(['pane-1', 'pane-3']);
    expect(merged.panes[0].tabs).toEqual([null, 'cat-a', 'cat-b']);
    expect(merged.panes[0].active).toBe('cat-b');
    expect(merged.sizes).toEqual([0.5, 0.5]);
    const moved = moveCategoryTab(base, categories, 'cat-a', 'pane-2', 0);
    expect(moved.panes[1].tabs).toEqual(['cat-a', 'cat-b']);
    expect(moved.panes[1].active).toBe('cat-a');
  });

  it('splits a tab to the left or right edge up to the pane limit', () => {
    const base = normalizeDockLayout(
      { panes: [{ id: 'pane-1', tabs: [null, 'cat-a', 'cat-b', 'cat-c'], active: null }] },
      categories,
    );
    const split = splitCategoryTab(base, categories, 'cat-b', 'pane-1', 'right');
    expect(split.panes.map((pane) => pane.id)).toEqual(['pane-1', 'pane-2']);
    expect(split.panes[0].tabs).toEqual([null, 'cat-a', 'cat-c', 'cat-d']);
    expect(split.panes[1]).toEqual({ id: 'pane-2', tabs: ['cat-b'], active: 'cat-b' });
    expect(split.sizes).toEqual([0.5, 0.5]);
    const left = splitCategoryTab(base, categories, 'cat-b', 'pane-1', 'left');
    expect(left.panes.map((pane) => pane.id)).toEqual(['pane-2', 'pane-1']);
    expect(splitCategoryTab(base, categories, null, 'pane-1', 'left')).toBe(base);

    let many = base;
    for (let i = 0; i < MAX_DOCK_PANES - 1; i += 1) {
      const tab = many.panes[0].tabs.find((item) => item !== null);
      if (!tab) break;
      many = splitCategoryTab(many, categories, tab, 'pane-1', 'right');
    }
    expect(many.panes.length).toBe(MAX_DOCK_PANES);
    const leftover = many.panes[0].tabs.find((item) => item !== null);
    if (leftover) {
      expect(splitCategoryTab(many, categories, leftover, 'pane-1', 'right')).toEqual(many);
    }
  });

  it('adds a new category to the requested pane and ignores duplicates', () => {
    const base = normalizeDockLayout(
      {
        panes: [
          { id: 'pane-1', tabs: [null, 'cat-a'], active: null },
          { id: 'pane-2', tabs: ['cat-b'], active: 'cat-b' },
        ],
      },
      categories.slice(0, 2),
    );
    const nextCategories = [...categories.slice(0, 2), { id: 'cat-c', name: 'C' }];
    const added = addCategoryTab(base, nextCategories, 'cat-c', 'pane-2');
    expect(added.panes[1].tabs).toEqual(['cat-b', 'cat-c']);
    expect(added.panes[1].active).toBe('cat-c');
    expect(addCategoryTab(added, nextCategories, 'cat-c', 'pane-1')).toEqual(added);
    expect(addCategoryTab(base, nextCategories, 'cat-c', 'missing').panes[0].tabs).toContain('cat-c');
  });
});
