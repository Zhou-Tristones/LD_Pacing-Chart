import type { EnemyCategory } from './types';

export type CategoryTab = string | null;
export const UNCATEGORIZED_TAB: CategoryTab = null;
export const MAX_DOCK_PANES = 4;

export interface EnemyDockPane {
  id: string;
  tabs: CategoryTab[];
  active: CategoryTab;
}

export interface EnemyDockLayout {
  panes: EnemyDockPane[];
  /** Relative pane widths; length always equals panes.length. */
  sizes: number[];
}

export type DockSide = 'left' | 'right';

function paneId(panes: readonly EnemyDockPane[]): string {
  let max = 0;
  for (const pane of panes) {
    const match = /^pane-(\d+)$/.exec(pane.id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `pane-${max + 1}`;
}

export function normalizeSizes(raw: unknown, count: number): number[] {
  if (count <= 0) return [];
  const source =
    Array.isArray(raw) && raw.length === count
      ? raw.map((value) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0))
      : [];
  const total = source.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return Array.from({ length: count }, () => 1 / count);
  return source.map((value) => value / total);
}

export function defaultDockLayout(categories: readonly EnemyCategory[]): EnemyDockLayout {
  return {
    panes: [
      {
        id: 'pane-1',
        tabs: [UNCATEGORIZED_TAB, ...categories.map((category) => category.id)],
        active: UNCATEGORIZED_TAB,
      },
    ],
    sizes: [1],
  };
}

/**
 * Reconcile a persisted/unknown dock layout with the project's flat category list.
 * Uncategorized is pinned as the first tab of the first pane; missing categories are
 * appended to the first pane; stale category ids are removed.
 */
export function normalizeDockLayout(
  raw: unknown,
  categories: readonly EnemyCategory[],
): EnemyDockLayout {
  const categoryIds = new Set(categories.map((category) => category.id));
  const validPanes: EnemyDockPane[] = [];
  const seen = new Set<string>();
  let hasUncategorized = false;
  if (raw && typeof raw === 'object' && Array.isArray((raw as { panes?: unknown }).panes)) {
    const rawPanes = (raw as { panes: unknown[] }).panes;
    for (const item of rawPanes) {
      if (validPanes.length >= MAX_DOCK_PANES) break;
      if (!item || typeof item !== 'object') continue;
      const source = item as Partial<EnemyDockPane>;
      if (!Array.isArray(source.tabs)) continue;
      const tabs: CategoryTab[] = [];
      for (const candidate of source.tabs) {
        if (candidate === null) {
          if (validPanes.length === 0 && !hasUncategorized) {
            hasUncategorized = true;
            tabs.push(null);
          }
          continue;
        }
        if (typeof candidate !== 'string' || !categoryIds.has(candidate) || seen.has(candidate)) continue;
        seen.add(candidate);
        tabs.push(candidate);
      }
      if (validPanes.length > 0 && tabs.length === 1 && tabs[0] === null) tabs.length = 0;
      if (tabs.length === 0) continue;
      const pinnedAt = tabs.indexOf(null);
      if (pinnedAt > 0) {
        tabs.splice(pinnedAt, 1);
        tabs.unshift(null);
      }
      const id =
        typeof source.id === 'string' && source.id && !validPanes.some((pane) => pane.id === source.id)
          ? source.id
          : paneId(validPanes);
      const requestedActive = source.active === null || typeof source.active === 'string' ? source.active : null;
      const active = tabs.includes(requestedActive as CategoryTab) ? (requestedActive as CategoryTab) : tabs[0];
      validPanes.push({ id, tabs, active });
    }
  }
  if (validPanes.length === 0) {
    validPanes.push({ id: 'pane-1', tabs: [null], active: null });
    hasUncategorized = true;
  }
  if (!hasUncategorized) validPanes[0].tabs.unshift(null);
  // Uncategorized is always the first tab of the first pane.
  const pinnedIndex = validPanes[0].tabs.indexOf(null);
  if (pinnedIndex > 0) {
    validPanes[0].tabs.splice(pinnedIndex, 1);
    validPanes[0].tabs.unshift(null);
  }
  // Make sure every pane keeps its active tab valid after the uncategorized insertion.
  for (const pane of validPanes) {
    if (!pane.tabs.includes(pane.active)) pane.active = pane.tabs[0];
  }
  for (const category of categories) {
    if (seen.has(category.id)) continue;
    seen.add(category.id);
    validPanes[0].tabs.push(category.id);
  }
  const rawSizes = raw && typeof raw === 'object' ? (raw as { sizes?: unknown }).sizes : undefined;
  return { panes: validPanes, sizes: normalizeSizes(rawSizes, validPanes.length) };
}

function equalSizes(count: number): number[] {
  return Array.from({ length: count }, () => 1 / count);
}

function cleanupAfterRemoval(panes: EnemyDockPane[], removedTab: CategoryTab): EnemyDockPane[] {
  const result: EnemyDockPane[] = [];
  for (const pane of panes) {
    const tabs = pane.tabs.filter((tab) => tab !== removedTab);
    if (tabs.length === 0) continue;
    const active = pane.active === removedTab ? tabs[0] : pane.active;
    result.push({ ...pane, tabs, active });
  }
  return result;
}

/** Move a category tab into a pane (optionally at a specific index). */
export function moveCategoryTab(
  layout: EnemyDockLayout,
  categories: readonly EnemyCategory[],
  tabId: CategoryTab,
  targetPaneId: string,
  targetIndex?: number,
): EnemyDockLayout {
  if (tabId === null) return layout;
  const current = normalizeDockLayout(layout, categories);
  const source = current.panes.find((pane) => pane.tabs.includes(tabId));
  const target = current.panes.find((pane) => pane.id === targetPaneId);
  if (!source || !target) return current;
  if (source.id === target.id) {
    const oldIndex = target.tabs.indexOf(tabId);
    const base = target.tabs.filter((tab) => tab !== tabId);
    const minIndex = base[0] === null ? 1 : 0;
    const rawIndex = targetIndex === undefined ? base.length : targetIndex;
    const insertAt = Math.max(minIndex, Math.min(base.length, oldIndex < rawIndex ? rawIndex - 1 : rawIndex));
    const tabs = [...base];
    tabs.splice(insertAt, 0, tabId);
    if (oldIndex === tabs.indexOf(tabId)) return current;
    return {
      panes: current.panes.map((pane) =>
        pane.id === target.id ? { ...pane, tabs, active: tabId } : pane,
      ),
      sizes: current.sizes,
    };
  }
  const withoutSource = cleanupAfterRemoval(
    current.panes.map((pane) => ({ ...pane, tabs: [...pane.tabs] })),
    tabId,
  );
  const stillHasTarget = withoutSource.find((pane) => pane.id === targetPaneId);
  if (!stillHasTarget) return current;
  const panes = withoutSource.map((pane) => {
    if (pane.id !== targetPaneId) return pane;
    const tabs = [...pane.tabs];
    const minIndex = tabs[0] === null ? 1 : 0;
    const index = Math.max(minIndex, Math.min(tabs.length, targetIndex ?? tabs.length));
    tabs.splice(index, 0, tabId);
    return { ...pane, tabs, active: tabId };
  });
  const sizes = panes.length === current.panes.length ? current.sizes : equalSizes(panes.length);
  return normalizeDockLayout({ panes, sizes }, categories);
}

/** Move a category tab into a brand-new pane docked on the left/right edge of a pane. */
export function splitCategoryTab(
  layout: EnemyDockLayout,
  categories: readonly EnemyCategory[],
  tabId: CategoryTab,
  targetPaneId: string,
  side: DockSide,
): EnemyDockLayout {
  if (tabId === null) return layout;
  const current = normalizeDockLayout(layout, categories);
  const source = current.panes.find((pane) => pane.tabs.includes(tabId));
  if (!source) return current;
  const sourceOnlyHasTab = source.tabs.length === 1 && source.tabs[0] === tabId;
  if (sourceOnlyHasTab) return current;
  if (current.panes.length >= MAX_DOCK_PANES) return current;
  const target = current.panes.find((pane) => pane.id === targetPaneId);
  if (!target) return current;
  const panes = cleanupAfterRemoval(
    current.panes.map((pane) => ({ ...pane, tabs: [...pane.tabs] })),
    tabId,
  );
  const targetIndexAfter = panes.findIndex((pane) => pane.id === targetPaneId);
  if (targetIndexAfter < 0) return current;
  const newPane: EnemyDockPane = {
    id: paneId(panes),
    tabs: [tabId],
    active: tabId,
  };
  const insertAt = side === 'left' ? targetIndexAfter : targetIndexAfter + 1;
  panes.splice(insertAt, 0, newPane);
  if (panes.length > MAX_DOCK_PANES) return current;
  return normalizeDockLayout({ panes, sizes: equalSizes(panes.length) }, categories);
}

/** Append a new category tab to a specific pane and activate it. */
export function addCategoryTab(
  layout: EnemyDockLayout,
  categories: readonly EnemyCategory[],
  categoryId: string,
  paneIdToUse: string,
): EnemyDockLayout {
  const alreadyPlaced = layout.panes.some((pane) => pane.tabs.includes(categoryId));
  if (alreadyPlaced) return normalizeDockLayout(layout, categories);
  // Exclude the brand-new category while normalizing so it is not appended to the first pane.
  const current = normalizeDockLayout(
    layout,
    categories.filter((category) => category.id !== categoryId),
  );
  const hasPane = current.panes.some((pane) => pane.id === paneIdToUse);
  const targetId = hasPane ? paneIdToUse : current.panes[0].id;
  return normalizeDockLayout(
    {
      panes: current.panes.map((pane) =>
        pane.id === targetId
          ? { ...pane, tabs: [...pane.tabs, categoryId], active: categoryId }
          : pane,
      ),
      sizes: current.sizes,
    },
    categories,
  );
}
