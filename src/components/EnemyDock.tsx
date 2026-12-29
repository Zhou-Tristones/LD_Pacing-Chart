import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { ENEMY_NAME_MAX_LENGTH, ENEMY_NOTE_MAX_LENGTH } from '../enemies';
import { newId } from '../ids';
import { tr } from '../i18n';
import { clamp } from '../format';
import {
  addEnemyCategory,
  addEnemyPreset,
  addOrIncrementEnemyTag,
  decrementEnemyTag,
  deleteEnemyCategory,
  enemyCategoryNameProblem,
  enemyPresetNameProblem,
  moveEnemyPresetToCategory,
  removeEnemyPreset,
  reorderEnemyPreset,
  renameEnemyPreset,
  renameEnemyCategory,
  setEnemyPresetNote,
  type EnemyPresetPlacement,
} from '../model';
import type {
  BeatKind,
  EnemyCategory,
  Notify,
  Project,
  ProjectUpdater,
  Selection,
} from '../types';
import {
  MAX_DOCK_PANES,
  addCategoryTab,
  defaultDockLayout,
  moveCategoryTab,
  normalizeDockLayout,
  splitCategoryTab,
  type CategoryTab,
  type DockSide,
  type EnemyDockLayout,
} from '../enemyDockLayout';

const KIND_LABELS: Record<BeatKind, string> = {
  traversal: '移动区间',
  combat: '战斗区间',
  custom: '自定义区间',
  undecided: '待定区间',
};

export const ENEMY_DOCK_LAYOUT_KEY = 'pacing-chart:v1:enemy-dock-layout';
export const ENEMY_DOCK_HEIGHT_KEY = 'pacing-chart:v1:enemy-dock-height';
const PRESET_MIME = 'application/x-pacing-preset';
const CATEGORY_MIME = 'application/x-pacing-category';
const MIN_PANE_SHARE = 0.15;
const MIN_DOCK_HEIGHT = 64;
const MAX_DOCK_HEIGHT = 520;
const DOCK_HEIGHT_STEP = 16;
const PRESET_REVEAL_DURATION_MS = 2000;
const CATEGORY_FLIP_DURATION_MS = 170;
const CATEGORY_FLIP_EASING = 'cubic-bezier(0.2, 0.7, 0.2, 1)';
const CATEGORY_FLIP_ANIMATION_ID = 'category-tab-flip';

/** A chart enemy-row click asking the palette to show and pulse that enemy's preset. */
export interface PresetRevealRequest {
  /** Enemy name as stored on the clicked Beat tag. */
  name: string;
  /** Increases on every click so repeated clicks restart the reveal pulse. */
  nonce: number;
}

function readDockHeight(): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ENEMY_DOCK_HEIGHT_KEY);
    if (!raw) return null;
    const value = Number(raw);
    if (!Number.isFinite(value)) return null;
    return Math.round(clamp(value, MIN_DOCK_HEIGHT, MAX_DOCK_HEIGHT));
  } catch {
    return null;
  }
}

function maxDockHeight(section: HTMLElement | null): number {
  const stage = section?.closest('.stage') as HTMLElement | null;
  const stageHeight = stage?.clientHeight ?? window.innerHeight;
  return Math.max(MIN_DOCK_HEIGHT, Math.min(MAX_DOCK_HEIGHT, Math.floor(stageHeight * 0.6)));
}

function elementZoom(element: HTMLElement | null): number {
  if (!element || element.offsetWidth <= 0) return 1;
  const ratio = element.getBoundingClientRect().width / element.offsetWidth;
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
}

function layoutEquals(a: EnemyDockLayout, b: EnemyDockLayout): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function nextUntitledName(base: string, taken: Iterable<string>): string {
  const used = new Set(Array.from(taken, (name) => name.trim().toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${base} ${suffix}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

function ActionIcon({ name }: { name: 'note' | 'trash' | 'check' | 'close' }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {name === 'note' && <path d="M3.5 3.5h9v9h-9zM5.5 6h5M5.5 8h5M5.5 10h3" />}
      {name === 'trash' && <path d="M3 4.5h10M6.2 4.5V3h3.6v1.5M4.5 4.5l.6 8.2h5.8l.6-8.2M6.7 7v3.4M9.3 7v3.4" />}
      {name === 'check' && <path d="M3 8.4l3.1 3.1L13 4.5" />}
      {name === 'close' && <path d="M4 4l8 8M12 4l-8 8" />}
    </svg>
  );
}

function readLayout(categories: readonly EnemyCategory[]): EnemyDockLayout {
  if (typeof window === 'undefined') return defaultDockLayout(categories);
  try {
    const raw = window.localStorage.getItem(ENEMY_DOCK_LAYOUT_KEY);
    if (raw) return normalizeDockLayout(JSON.parse(raw), categories);
  } catch {
    // Corrupt preference: fall back to the single-pane default.
  }
  return defaultDockLayout(categories);
}

export interface EnemyDockProps {
  project: Project;
  selection: Selection;
  onEdit: (updater: ProjectUpdater) => void;
  notify: Notify;
  /** Lets the app pause global shortcuts while the delete-category confirmation is open. */
  onConfirmDialogOpenChange?: (open: boolean) => void;
  /** Latest chart enemy-row click; reveals the matching preset card for two seconds. */
  presetReveal?: PresetRevealRequest | null;
}

export function EnemyDock({
  project,
  selection,
  onEdit,
  notify,
  onConfirmDialogOpenChange,
  presetReveal = null,
}: EnemyDockProps) {
  const beatIndex =
    selection?.type === 'beat'
      ? project.beats.findIndex((item) => item.id === selection.id)
      : -1;
  const beat = beatIndex >= 0 ? project.beats[beatIndex] : null;
  const locked = beat?.locked === true;
  const pending = beat?.kind === 'undecided';
  const targetBeat = beat && !pending && !locked ? beat : null;

  const [layout, setLayout] = useState<EnemyDockLayout>(() =>
    readLayout(project.enemyCategories),
  );
  const categoryKey = project.enemyCategories.map((category) => category.id).join('|');
  useEffect(() => {
    setLayout((previous) => {
      const next = normalizeDockLayout(previous, project.enemyCategories);
      return layoutEquals(previous, next) ? previous : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryKey]);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(ENEMY_DOCK_LAYOUT_KEY, JSON.stringify(layout));
    } catch {
      // Preference persistence is best effort.
    }
  }, [layout]);

  const [draggingCategory, setDraggingCategory] = useState<string | null>(null);
  const [categoryPreview, setCategoryPreview] = useState<{
    paneId: string;
    targetIndex?: number;
  } | null>(null);
  const [draggedTabWidth, setDraggedTabWidth] = useState(0);
  const [splitDropTarget, setSplitDropTarget] = useState<{
    paneId: string;
    side: DockSide;
  } | null>(null);
  const [draggingPreset, setDraggingPreset] = useState<string | null>(null);
  const draggingPresetRef = useRef<string | null>(null);
  const [presetDropTarget, setPresetDropTarget] = useState<{
    name: string;
    placement: EnemyPresetPlacement;
  } | null>(null);
  const [editingPresetName, setEditingPresetName] = useState<string | null>(null);
  const [presetNameDraft, setPresetNameDraft] = useState('');
  const [noteEditingPreset, setNoteEditingPreset] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [categoryFormPane, setCategoryFormPane] = useState<string | null>(null);
  const [categoryFormId, setCategoryFormId] = useState<string | null>(null);
  const [categoryName, setCategoryName] = useState('');
  const [categoryDeleteTarget, setCategoryDeleteTarget] = useState<string | null>(null);
  // Canonical preset names explicitly marked “直接删除” in the delete-category dialog.
  // Empty by default so every enemy in the category moves to uncategorized.
  const [deletePresetNames, setDeletePresetNames] = useState<string[]>([]);
  const closeCategoryDeleteDialog = useCallback(() => {
    setCategoryDeleteTarget(null);
    setDeletePresetNames([]);
  }, []);
  const [revealedPreset, setRevealedPreset] = useState<{
    name: string;
    paneId: string;
    nonce: number;
  } | null>(null);
  const revealTimerRef = useRef<number | null>(null);
  const lastTouchedPaneRef = useRef<string | null>(null);
  const presetCardRefs = useRef(new Map<string, HTMLDivElement>());
  const deleteDialogRef = useRef<HTMLDivElement | null>(null);
  const deletingCategory = categoryDeleteTarget
    ? project.enemyCategories.find((category) => category.id === categoryDeleteTarget) ?? null
    : null;
  const deleteDialogOpen = deletingCategory !== null;
  useEffect(() => {
    onConfirmDialogOpenChange?.(deleteDialogOpen);
    return () => {
      if (deleteDialogOpen) onConfirmDialogOpenChange?.(false);
    };
  }, [deleteDialogOpen, onConfirmDialogOpenChange]);
  useEffect(() => {
    if (!deleteDialogOpen) return;
    const onDialogKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeCategoryDeleteDialog();
        return;
      }
      if (event.key !== 'Tab') return;
      const dialog = deleteDialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input:not(:disabled), [tabindex]:not([tabindex="-1"])'),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (!dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onDialogKeyDown, true);
    return () => window.removeEventListener('keydown', onDialogKeyDown, true);
  }, [deleteDialogOpen, closeCategoryDeleteDialog]);

  const panesRef = useRef<HTMLDivElement | null>(null);
  const tabFlipPositionsRef = useRef(new Map<string, { x: number; y: number }>());
  // FLIP: after the tabs reflow (drag preview order or committed layout), slide each
  // tab from its previous layout position to the new one. Only transforms are applied,
  // so the HTML5 drag source stays mounted and the drag operation is never interrupted.
  useLayoutEffect(() => {
    const root = panesRef.current;
    if (!root) return;
    const reduceMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const nodes = Array.from(
      root.querySelectorAll<HTMLElement>('.category-tab-item[data-flip-key]'),
    );
    const next = new Map<string, { x: number; y: number }>();
    for (const node of nodes) {
      const key = node.dataset.flipKey;
      if (!key) continue;
      const position = { x: node.offsetLeft, y: node.offsetTop };
      next.set(key, position);
      const previous = tabFlipPositionsRef.current.get(key);
      if (!previous || reduceMotion) continue;
      if (Math.abs(previous.x - position.x) < 0.5 && Math.abs(previous.y - position.y) < 0.5) {
        continue;
      }
      const style = window.getComputedStyle(node);
      const matrix =
        style.transform && style.transform !== 'none'
          ? new DOMMatrixReadOnly(style.transform)
          : null;
      const carriedX = matrix ? matrix.m41 : 0;
      const carriedY = matrix ? matrix.m42 : 0;
      for (const animation of node.getAnimations()) {
        if (animation.id === CATEGORY_FLIP_ANIMATION_ID) animation.cancel();
      }
      const dx = previous.x - position.x + carriedX;
      const dy = previous.y - position.y + carriedY;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      node.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0px, 0px)' }],
        {
          duration: CATEGORY_FLIP_DURATION_MS,
          easing: CATEGORY_FLIP_EASING,
          id: CATEGORY_FLIP_ANIMATION_ID,
        },
      );
    }
    tabFlipPositionsRef.current = next;
  });
  const sectionRef = useRef<HTMLElement | null>(null);
  const dockResizeRef = useRef<{ startY: number; startHeight: number; zoom: number } | null>(null);
  const [dockHeight, setDockHeight] = useState<number | null>(() => readDockHeight());
  const resizeRef = useRef<{
    index: number;
    startX: number;
    sizes: number[];
    width: number;
  } | null>(null);
  const renameClickRef = useRef<
    | { kind: 'category'; paneId: string; categoryId: string; time: number; x: number; y: number }
    | { kind: 'preset'; name: string; time: number; x: number; y: number }
    | { kind: 'none'; time: number; x: number; y: number }
    | null
  >(null);
  const renameSuppressClickRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const categoryNameInputRef = useRef<HTMLInputElement | null>(null);
  const presetNameInputRef = useRef<HTMLInputElement | null>(null);
  const categoryRenameDoneRef = useRef(false);
  const presetRenameDoneRef = useRef(false);

  useEffect(() => {
    if (!categoryFormId) return;
    const focusName = () => {
      categoryNameInputRef.current?.focus();
      categoryNameInputRef.current?.select();
    };
    focusName();
    const frame = window.requestAnimationFrame(focusName);
    return () => window.cancelAnimationFrame(frame);
  }, [categoryFormId]);

  useEffect(() => {
    if (!editingPresetName) return;
    const focusName = () => {
      presetNameInputRef.current?.focus();
      presetNameInputRef.current?.select();
    };
    focusName();
    const frame = window.requestAnimationFrame(focusName);
    return () => window.cancelAnimationFrame(frame);
  }, [editingPresetName]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (dockHeight === null) {
        window.localStorage.removeItem(ENEMY_DOCK_HEIGHT_KEY);
      } else {
        window.localStorage.setItem(ENEMY_DOCK_HEIGHT_KEY, String(Math.round(dockHeight)));
      }
    } catch {
      // Preference persistence is best effort.
    }
  }, [dockHeight]);

  useEffect(() => {
    if (dockHeight === null || typeof window === 'undefined') return undefined;
    const onResize = () => {
      setDockHeight((previous) => {
        if (previous === null) return previous;
        const capped = Math.min(previous, maxDockHeight(sectionRef.current));
        return capped === previous ? previous : Math.max(MIN_DOCK_HEIGHT, capped);
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [dockHeight === null]);

  const categoryById = useMemo(
    () => new Map(project.enemyCategories.map((category) => [category.id, category])),
    [project.enemyCategories],
  );

  const inactiveHint = !beat
    ? '请先选择一个可添加敌人的 Beat。'
    : pending
      ? '待定区间不能添加敌人，请先选择一个已确定类型的 Beat；预设库仍可维护。'
      : locked
        ? '当前 Beat 已锁定，不能添加敌人；预设库仍可维护。'
        : '';

  function activeCategory(pane: EnemyDockLayout['panes'][number]): EnemyCategory | null {
    return pane.active === null ? null : categoryById.get(pane.active) ?? null;
  }

  function updatePane(paneId: string, patch: Partial<EnemyDockLayout['panes'][number]>) {
    lastTouchedPaneRef.current = paneId;
    setLayout((previous) => ({
      ...previous,
      panes: previous.panes.map((pane) => (pane.id === paneId ? { ...pane, ...patch } : pane)),
    }));
  }

  function presetCategoryId(name: string): string | null {
    const categoryId = project.enemyPresetCategories[name] ?? null;
    return categoryId !== null && categoryById.has(categoryId) ? categoryId : null;
  }

  useEffect(() => {
    if (!presetReveal) return;
    if (revealTimerRef.current !== null) {
      window.clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }
    const wanted = presetReveal.name.trim().toLowerCase();
    const name = project.enemyPresets.find((item) => item.trim().toLowerCase() === wanted) ?? null;
    if (!name) {
      setRevealedPreset(null);
      return;
    }
    const categoryId = presetCategoryId(name);
    const panes = layout.panes;
    // Prefer a pane that already shows the category, then the most recently used pane that
    // owns the category tab, then any holder, then the most recently used pane, then the first pane.
    const holders = panes.filter((pane) => pane.tabs.includes(categoryId));
    const targetPane =
      holders.find((pane) => pane.active === categoryId) ??
      holders.find((pane) => pane.id === lastTouchedPaneRef.current) ??
      holders[0] ??
      panes.find((pane) => pane.id === lastTouchedPaneRef.current) ??
      panes[0];
    if (!targetPane) return;
    if (targetPane.active !== categoryId) {
      const paneId = targetPane.id;
      setLayout((previous) => ({
        ...previous,
        panes: previous.panes.map((pane) =>
          pane.id === paneId ? { ...pane, active: categoryId } : pane,
        ),
      }));
    }
    setRevealedPreset({ name, paneId: targetPane.id, nonce: presetReveal.nonce });
    revealTimerRef.current = window.setTimeout(() => {
      revealTimerRef.current = null;
      setRevealedPreset((previous) =>
        previous && previous.nonce === presetReveal.nonce ? null : previous,
      );
    }, PRESET_REVEAL_DURATION_MS);
    // Only a new click request should trigger a reveal; layout/project changes must not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetReveal]);

  useEffect(() => {
    if (!revealedPreset) return;
    const card = presetCardRefs.current.get(`${revealedPreset.paneId}::${revealedPreset.name}`);
    card?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [revealedPreset]);

  useEffect(
    () => () => {
      if (revealTimerRef.current !== null) {
        window.clearTimeout(revealTimerRef.current);
        revealTimerRef.current = null;
      }
    },
    [],
  );

  function addPresetEnemy(name: string) {
    if (!targetBeat) {
      notify(tr(inactiveHint), 'error');
      return;
    }
    const beatId = targetBeat.id;
    onEdit((current) => addOrIncrementEnemyTag(current, beatId, name));
  }

  function decrementPresetEnemy(name: string) {
    if (!targetBeat) {
      notify(tr(inactiveHint), 'error');
      return;
    }
    const beatId = targetBeat.id;
    onEdit((current) => decrementEnemyTag(current, beatId, name));
  }

  function categoryProblemMessage(problem: NonNullable<ReturnType<typeof enemyCategoryNameProblem>>) {
    if (problem === 'empty') return tr('请输入敌人类别名称');
    if (problem === 'reserved') return tr('“未分类”是保留的默认类别');
    if (problem === 'too-long') {
      return tr('敌人类别名称不能超过 {max} 个字符', { max: ENEMY_NAME_MAX_LENGTH });
    }
    return tr('已存在同名敌人类别');
  }

  function createUntitledCategory(paneId: string) {
    lastTouchedPaneRef.current = paneId;
    const name = nextUntitledName(
      tr('未命名类别'),
      project.enemyCategories.map((category) => category.name),
    );
    const id = newId('cat');
    onEdit((current) => addEnemyCategory(current, name, id));
    const nextCategories = [...project.enemyCategories, { id, name }];
    setLayout((previous) => addCategoryTab(previous, nextCategories, id, paneId));
    // A freshly created category starts in inline rename mode so it can be named right away.
    categoryRenameDoneRef.current = false;
    setCategoryFormPane(paneId);
    setCategoryFormId(id);
    setCategoryName(name);
  }

  function openRenameCategory(paneId: string, category: EnemyCategory) {
    categoryRenameDoneRef.current = false;
    setCategoryFormPane(paneId);
    setCategoryFormId(category.id);
    setCategoryName(category.name);
  }

  function cancelCategoryRename() {
    categoryRenameDoneRef.current = true;
    setCategoryFormPane(null);
    setCategoryFormId(null);
    setCategoryName('');
  }

  function commitCategoryRename(refocusOnError = true) {
    if (!categoryFormPane || !categoryFormId || categoryRenameDoneRef.current) return;
    const name = categoryName.trim();
    const problem = enemyCategoryNameProblem(project, name, categoryFormId);
    if (problem) {
      notify(categoryProblemMessage(problem), 'error');
      if (refocusOnError) {
        window.requestAnimationFrame(() => {
          categoryNameInputRef.current?.focus();
          categoryNameInputRef.current?.select();
        });
      } else {
        categoryRenameDoneRef.current = true;
        setCategoryFormPane(null);
        setCategoryFormId(null);
        setCategoryName('');
      }
      return;
    }
    categoryRenameDoneRef.current = true;
    onEdit((current) => renameEnemyCategory(current, categoryFormId, name));
    setCategoryFormPane(null);
    setCategoryFormId(null);
    setCategoryName('');
  }

  function presetProblemMessage(problem: NonNullable<ReturnType<typeof enemyPresetNameProblem>>) {
    if (problem === 'empty') return tr('请输入敌人预设名称');
    if (problem === 'too-long') {
      return tr('敌人预设名称不能超过 {max} 个字符', { max: ENEMY_NAME_MAX_LENGTH });
    }
    return tr('已存在同名敌人预设');
  }

  function startRenamePreset(name: string) {
    presetRenameDoneRef.current = false;
    setNoteEditingPreset(null);
    setEditingPresetName(name);
    setPresetNameDraft(name);
  }

  useEffect(() => {
    // Tab switches can change the dock height between the two clicks. Track the
    // first pointerdown at document level so the second click still renames the
    // originally pressed tab (and never activates a control that moved under it).
    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const target = event.target instanceof Element ? event.target : null;
      const previous = renameClickRef.current;
      if (
        previous &&
        performance.now() - previous.time <= 350 &&
        Math.hypot(event.clientX - previous.x, event.clientY - previous.y) <= 8
      ) {
        renameClickRef.current = null;
        renameSuppressClickRef.current = {
          time: performance.now(),
          x: event.clientX,
          y: event.clientY,
        };
        event.preventDefault();
        event.stopPropagation();
        if (previous.kind === 'category') {
          const category = categoryById.get(previous.categoryId);
          if (category) openRenameCategory(previous.paneId, category);
        } else if (previous.kind === 'preset') {
          startRenamePreset(previous.name);
        }
        return;
      }
      const categoryElement = target?.closest<HTMLElement>('[data-category-tab]');
      const presetElement = target?.closest<HTMLElement>('[data-rename-preset]');
      if (
        categoryElement?.dataset.renameCategoryId &&
        categoryElement.dataset.renamePaneId
      ) {
        renameClickRef.current = {
          kind: 'category',
          paneId: categoryElement.dataset.renamePaneId,
          categoryId: categoryElement.dataset.renameCategoryId,
          time: performance.now(),
          x: event.clientX,
          y: event.clientY,
        };
      } else if (categoryElement) {
        renameClickRef.current = { kind: 'none', time: performance.now(), x: event.clientX, y: event.clientY };
      } else if (presetElement?.dataset.renamePreset) {
        renameClickRef.current = {
          kind: 'preset',
          name: presetElement.dataset.renamePreset,
          time: performance.now(),
          x: event.clientX,
          y: event.clientY,
        };
      } else {
        renameClickRef.current = null;
      }
    };
    const handleClick = (event: MouseEvent) => {
      const pending = renameSuppressClickRef.current;
      if (!pending) return;
      renameSuppressClickRef.current = null;
      const recent = performance.now() - pending.time <= 500;
      const sameSpot = Math.hypot(event.clientX - pending.x, event.clientY - pending.y) <= 12;
      if (!recent || !sameSpot) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('click', handleClick, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('click', handleClick, true);
    };
  }, [categoryById]);

  function cancelRenamePreset() {
    presetRenameDoneRef.current = true;
    setEditingPresetName(null);
    setPresetNameDraft('');
  }

  function commitPresetRename(refocusOnError = true) {
    if (!editingPresetName || presetRenameDoneRef.current) return;
    const name = presetNameDraft.trim();
    const problem = enemyPresetNameProblem(project, name, editingPresetName);
    if (problem) {
      notify(presetProblemMessage(problem), 'error');
      if (refocusOnError) {
        window.requestAnimationFrame(() => {
          presetNameInputRef.current?.focus();
          presetNameInputRef.current?.select();
        });
      } else {
        presetRenameDoneRef.current = true;
        setEditingPresetName(null);
        setPresetNameDraft('');
      }
      return;
    }
    presetRenameDoneRef.current = true;
    onEdit((current) => renameEnemyPreset(current, editingPresetName, name));
    setEditingPresetName(null);
    setPresetNameDraft('');
  }

  function createUntitledPreset(paneId: string) {
    const pane = layout.panes.find((item) => item.id === paneId);
    const name = nextUntitledName(tr('未命名敌人'), [
      ...project.enemyPresets,
      ...project.beats.flatMap((item) => item.enemies.map((enemy) => enemy.name)),
    ]);
    onEdit((current) => addEnemyPreset(current, name, pane?.active ?? null));
    // A freshly created preset starts in inline rename mode so it can be named right away.
    startRenamePreset(name);
  }

  function startEditNote(name: string) {
    setEditingPresetName(null);
    setPresetNameDraft('');
    setNoteEditingPreset(name);
    setNoteDraft(project.enemyPresetNotes[name] ?? '');
  }

  function cancelEditNote() {
    setNoteEditingPreset(null);
    setNoteDraft('');
  }

  function saveNote(name: string) {
    onEdit((current) => setEnemyPresetNote(current, name, noteDraft));
    setNoteEditingPreset(null);
    setNoteDraft('');
  }

  function moveCategoryToPane(tabId: string, paneId: string, index?: number) {
    if (!tabId) return;
    lastTouchedPaneRef.current = paneId;
    setLayout((previous) =>
      moveCategoryTab(previous, project.enemyCategories, tabId, paneId, index),
    );
    setCategoryPreview(null);
    setDraggedTabWidth(0);
    setDraggingCategory(null);
    setSplitDropTarget(null);
  }

  function splitCategoryTo(tabId: string, paneId: string, side: DockSide) {
    if (!tabId) return;
    lastTouchedPaneRef.current = paneId;
    setLayout((previous) => splitCategoryTab(previous, project.enemyCategories, tabId, paneId, side));
    setCategoryPreview(null);
    setDraggedTabWidth(0);
    setDraggingCategory(null);
    setSplitDropTarget(null);
  }

  function startCategoryDrag(event: ReactDragEvent, categoryId: string) {
    event.dataTransfer.setData(CATEGORY_MIME, categoryId);
    event.dataTransfer.effectAllowed = 'move';
    const item = event.currentTarget.closest<HTMLElement>('.category-tab-item');
    const width =
      item?.getBoundingClientRect().width ??
      event.currentTarget.getBoundingClientRect().width;
    setDraggedTabWidth(width);
    setCategoryPreview(null);
    setDraggingCategory(categoryId);
    setSplitDropTarget(null);
  }

  function endCategoryDrag() {
    setCategoryPreview(null);
    setDraggedTabWidth(0);
    setDraggingCategory(null);
    setSplitDropTarget(null);
  }

  // While dragging, the real tab order is never mutated (a DOM move would cancel the
  // native HTML5 drag). Instead the target order is previewed via CSS `order` and FLIP.
  function previewCategoryDrop(paneId: string, targetIndex?: number) {
    setSplitDropTarget(null);
    setCategoryPreview((previous) =>
      previous && previous.paneId === paneId && previous.targetIndex === targetIndex
        ? previous
        : targetIndex === undefined
          ? { paneId }
          : { paneId, targetIndex },
    );
  }

  function startPresetDrag(event: ReactDragEvent, name: string) {
    event.dataTransfer.setData(PRESET_MIME, name);
    event.dataTransfer.effectAllowed = 'copyMove';
    draggingPresetRef.current = name;
    setDraggingPreset(name);
    setPresetDropTarget(null);
  }

  function endPresetDrag() {
    draggingPresetRef.current = null;
    setDraggingPreset(null);
    setPresetDropTarget(null);
  }

  function allowCategoryDrop(event: ReactDragEvent) {
    if (event.dataTransfer.types.includes(CATEGORY_MIME)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
    }
  }

  function allowPresetDrop(event: ReactDragEvent) {
    if (event.dataTransfer.types.includes(PRESET_MIME)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
    }
  }

  function readDraggedCategory(event: ReactDragEvent): string {
    return event.dataTransfer.getData(CATEGORY_MIME) || draggingCategory || '';
  }

  function readDraggedPreset(event: ReactDragEvent): string {
    return event.dataTransfer.getData(PRESET_MIME) || draggingPresetRef.current || draggingPreset || '';
  }

  function dropPresetOnCategory(event: ReactDragEvent, category: CategoryTab) {
    event.preventDefault();
    event.stopPropagation();
    const name = readDraggedPreset(event);
    if (!name) return;
    onEdit((current) => moveEnemyPresetToCategory(current, name, category));
    endPresetDrag();
  }

  function presetPlacementAt(event: ReactDragEvent<HTMLDivElement>): EnemyPresetPlacement {
    const rect = event.currentTarget.getBoundingClientRect();
    return event.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
  }

  function overPresetCard(event: ReactDragEvent<HTMLDivElement>, targetName: string) {
    if (!event.dataTransfer.types.includes(PRESET_MIME)) return;
    const sourceName = draggingPreset ?? draggingPresetRef.current;
    if (!sourceName || sourceName.toLowerCase() === targetName.toLowerCase()) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    const placement = presetPlacementAt(event);
    setPresetDropTarget((previous) =>
      previous?.name === targetName && previous.placement === placement
        ? previous
        : { name: targetName, placement },
    );
  }

  function dropOnPresetCard(event: ReactDragEvent<HTMLDivElement>, targetName: string) {
    if (!event.dataTransfer.types.includes(PRESET_MIME) && !draggingPreset) return;
    event.preventDefault();
    event.stopPropagation();
    const name = readDraggedPreset(event);
    const placement = presetDropTarget?.name === targetName ? presetDropTarget.placement : presetPlacementAt(event);
    endPresetDrag();
    if (!name || name.toLowerCase() === targetName.toLowerCase()) return;
    onEdit((current) => reorderEnemyPreset(current, name, targetName, placement));
  }

  function beginPaneResize(event: ReactPointerEvent<HTMLDivElement>, index: number) {
    const width = panesRef.current?.getBoundingClientRect().width ?? 0;
    if (width <= 0 || layout.panes.length < 2) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    resizeRef.current = {
      index,
      startX: event.clientX,
      sizes: [...layout.sizes],
      width,
    };
  }

  function movePaneResize(event: ReactPointerEvent<HTMLDivElement>) {
    const state = resizeRef.current;
    if (!state) return;
    const pair = state.sizes[state.index] + state.sizes[state.index + 1];
    const first = clamp(
      state.sizes[state.index] + (event.clientX - state.startX) / state.width,
      MIN_PANE_SHARE,
      pair - MIN_PANE_SHARE,
    );
    const next = [...state.sizes];
    next[state.index] = first;
    next[state.index + 1] = pair - first;
    setLayout((previous) => ({ ...previous, sizes: next }));
  }

  function endPaneResize(event: ReactPointerEvent<HTMLDivElement>) {
    resizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function keyboardPaneResize(event: ReactKeyboardEvent<HTMLDivElement>, index: number) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const delta = event.key === 'ArrowLeft' ? -0.03 : 0.03;
    setLayout((previous) => {
      const pair = previous.sizes[index] + previous.sizes[index + 1];
      const first = clamp(previous.sizes[index] + delta, MIN_PANE_SHARE, pair - MIN_PANE_SHARE);
      const next = [...previous.sizes];
      next[index] = first;
      next[index + 1] = pair - first;
      return { ...previous, sizes: next };
    });
  }

  function beginDockResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const section = sectionRef.current;
    if (!section) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const zoom = elementZoom(section);
    const startHeight = section.getBoundingClientRect().height / zoom;
    dockResizeRef.current = { startY: event.clientY, startHeight, zoom };
  }

  function moveDockResize(event: ReactPointerEvent<HTMLDivElement>) {
    const state = dockResizeRef.current;
    if (!state) return;
    event.preventDefault();
    const max = maxDockHeight(sectionRef.current);
    const next = clamp(
      state.startHeight + (state.startY - event.clientY) / state.zoom,
      MIN_DOCK_HEIGHT,
      max,
    );
    setDockHeight(Math.round(next));
  }

  function endDockResize(event: ReactPointerEvent<HTMLDivElement>) {
    dockResizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function keyboardDockResize(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Home') {
      event.preventDefault();
      setDockHeight(null);
      return;
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const section = sectionRef.current;
    const current = section
      ? section.getBoundingClientRect().height / elementZoom(section)
      : MIN_DOCK_HEIGHT;
    const max = maxDockHeight(sectionRef.current);
    const next = clamp(
      current + (event.key === 'ArrowUp' ? DOCK_HEIGHT_STEP : -DOCK_HEIGHT_STEP),
      MIN_DOCK_HEIGHT,
      max,
    );
    setDockHeight(Math.round(next));
  }

  function resetDockHeight() {
    dockResizeRef.current = null;
    setDockHeight(null);
  }

  function deleteCategoryNow(
    category: { id: string; name: string },
    presets: readonly string[],
    deletePresets: readonly string[],
  ) {
    onEdit((current) => deleteEnemyCategory(current, category.id, { deletePresets }));
    const total = presets.length;
    const deleted = deletePresets.length;
    const moved = total - deleted;
    let message: string;
    if (total === 0) {
      message = tr('已删除类别「{name}」', { name: category.name });
    } else if (deleted === 0) {
      message = tr('已删除类别「{name}」，其预设已移入未分类', { name: category.name });
    } else if (moved === 0) {
      message = tr('已删除类别「{name}」，其 {count} 个敌人已直接删除', {
        name: category.name,
        count: deleted,
      });
    } else {
      message = tr('已删除类别「{name}」：{moved} 个敌人移入未分类，{deleted} 个直接删除', {
        name: category.name,
        moved,
        deleted,
      });
    }
    notify(message);
  }

  function setDeleteDestination(name: string, destination: 'move' | 'delete') {
    setDeletePresetNames((current) => {
      if (destination === 'delete') {
        return current.includes(name) ? current : [...current, name];
      }
      return current.includes(name) ? current.filter((item) => item !== name) : current;
    });
  }

  const deletingPresets = deletingCategory
    ? project.enemyPresets.filter(
        (name) => project.enemyPresetCategories[name] === deletingCategory.id,
      )
    : [];
  const directDeleteSet = new Set(deletePresetNames);
  const directDeleteCount = deletingPresets.filter((name) => directDeleteSet.has(name)).length;
  const movedCount = deletingPresets.length - directDeleteCount;
  const deletingCategoryId = deletingCategory?.id ?? '';

  function confirmDeleteCategory() {
    if (!deletingCategory) return;
    const deletePresets = deletingPresets.filter((name) => directDeleteSet.has(name));
    deleteCategoryNow(deletingCategory, deletingPresets, deletePresets);
    closeCategoryDeleteDialog();
  }

  const previewLayout =
    draggingCategory && categoryPreview
      ? moveCategoryTab(
          layout,
          project.enemyCategories,
          draggingCategory,
          categoryPreview.paneId,
          categoryPreview.targetIndex,
        )
      : layout;

  return (
    <section
      ref={sectionRef}
      className={`enemy-dock enemy-category-dock${locked ? ' is-locked' : ''}${targetBeat ? '' : ' is-inactive'}`}
      aria-labelledby="enemy-dock-title"
      data-enemy-dock-for={beat?.id}
      data-enemy-dock-status={targetBeat ? 'ready' : pending ? 'pending' : locked ? 'locked' : 'no-beat'}
      style={dockHeight === null ? undefined : { height: `${dockHeight}px`, maxHeight: '60%' }}
    >
      <div
        className="enemy-dock-resize"
        role="separator"
        aria-orientation="horizontal"
        aria-label={tr('调整敌人面板高度')}
        aria-valuemin={MIN_DOCK_HEIGHT}
        aria-valuemax={MAX_DOCK_HEIGHT}
        aria-valuenow={dockHeight === null ? undefined : dockHeight}
        tabIndex={0}
        title={tr('拖动调整面板高度，双击重置')}
        onPointerDown={beginDockResize}
        onPointerMove={moveDockResize}
        onPointerUp={endDockResize}
        onPointerCancel={endDockResize}
        onDoubleClick={resetDockHeight}
        onKeyDown={keyboardDockResize}
      />
      <div className="enemy-dock-head">
        <span className="enemy-dock-kicker">ENEMY PALETTE</span>
        <h2 id="enemy-dock-title">{tr('添加敌人')}</h2>
        <span className="enemy-dock-target">
          {beat
            ? tr(
                pending
                  ? 'BEAT {index} · {kind}'
                  : 'BEAT {index} · {kind}{locked}',
                {
                  index: beatIndex + 1,
                  kind: tr(KIND_LABELS[beat.kind]),
                  locked: locked ? tr('（已锁定）') : '',
                },
              )
            : tr('未选中 Beat')}
        </span>
      </div>

      <div className="enemy-panes" ref={panesRef}>
        {layout.panes.map((pane, paneIndex) => {
          const activeCat = activeCategory(pane);
          const presets = project.enemyPresets.filter(
            (name) => (project.enemyPresetCategories[name] ?? null) === pane.active,
          );
          const draggingOwnOnlyTab =
            draggingCategory !== null &&
            pane.tabs.length === 1 &&
            pane.tabs[0] === draggingCategory;
          const showSplitZones =
            draggingCategory !== null &&
            layout.panes.length < MAX_DOCK_PANES &&
            !draggingOwnOnlyTab;
          const previewPane = draggingCategory
            ? previewLayout.panes.find((item) => item.id === pane.id)
            : undefined;
          const previewTabs = previewPane?.tabs ?? pane.tabs;
          const draggedSourcePane = draggingCategory
            ? layout.panes.find((item) => item.tabs.includes(draggingCategory))
            : undefined;
          const crossPanePreview =
            draggingCategory !== null &&
            categoryPreview !== null &&
            draggedSourcePane !== undefined &&
            categoryPreview.paneId !== draggedSourcePane.id;
          const dropSlotOrder =
            crossPanePreview && draggingCategory && categoryPreview?.paneId === pane.id
              ? previewTabs.indexOf(draggingCategory)
              : -1;
          return (
            <div
              key={pane.id}
              className="enemy-pane-unit"
              style={{ flexGrow: layout.sizes[paneIndex] ?? 1 }}
            >
              {paneIndex > 0 && (
                <div
                  className="enemy-pane-splitter"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={tr('调整敌人类别分栏宽度')}
                  tabIndex={0}
                  onPointerDown={(event) => beginPaneResize(event, paneIndex - 1)}
                  onPointerMove={movePaneResize}
                  onPointerUp={endPaneResize}
                  onPointerCancel={endPaneResize}
                  onDoubleClick={() =>
                    setLayout((previous) => ({
                      ...previous,
                      sizes: previous.sizes.map(() => 1 / previous.sizes.length),
                    }))
                  }
                  onKeyDown={(event) => keyboardPaneResize(event, paneIndex - 1)}
                />
              )}
              <div
                className="enemy-pane"
                data-category-pane={paneIndex}
                data-pane-size={layout.sizes[paneIndex] ?? 1}
                onPointerDownCapture={() => {
                  lastTouchedPaneRef.current = pane.id;
                }}
              >
                <div className="enemy-pane-head">
                  <div
                    className={`category-tabs${draggingCategory ? ' is-category-dragging' : ''}`}
                    role="tablist"
                    aria-label={tr('敌人类别')}
                    onDragOver={(event) => {
                      allowCategoryDrop(event);
                      if (event.dataTransfer.types.includes(CATEGORY_MIME) || draggingCategory) {
                        previewCategoryDrop(pane.id);
                      }
                    }}
                    onDrop={(event) => {
                      if (!event.dataTransfer.types.includes(CATEGORY_MIME) && !draggingCategory) return;
                      event.preventDefault();
                      const tabId = readDraggedCategory(event);
                      if (tabId) moveCategoryToPane(tabId, pane.id);
                    }}
                  >
                    {pane.tabs.map((tab, tabIndex) => {
                      const isActive = pane.active === tab;
                      const label = tab === null ? tr('未分类') : categoryById.get(tab)?.name ?? tab;
                      const isDragSource =
                        draggingCategory !== null && tab !== null && tab === draggingCategory;
                      const isLeaving = isDragSource && crossPanePreview;
                      const isPlaceholder = isDragSource && !crossPanePreview;
                      const previewIndex = draggingCategory ? previewTabs.indexOf(tab) : -1;
                      const editingCategory =
                        tab !== null && categoryFormPane === pane.id && categoryFormId === tab;
                      if (editingCategory) {
                        const editingHasDelete = isActive && !!activeCat;
                        return (
                          <span
                            key={tab}
                            className={`category-tab-item is-editing${editingHasDelete ? ' has-delete' : ''}`}
                            role="presentation"
                            data-flip-key={`${pane.id}:${tab}`}
                          >
                            <input
                              ref={categoryNameInputRef}
                              type="text"
                              className={`category-tab category-tab-input${isActive ? ' is-active' : ''}`}
                              value={categoryName}
                              size={Math.min(ENEMY_NAME_MAX_LENGTH, Math.max(2, categoryName.length))}
                              onChange={(event) => setCategoryName(event.target.value)}
                              aria-label={tr('敌人类别名称')}
                              maxLength={ENEMY_NAME_MAX_LENGTH}
                              autoComplete="off"
                              autoFocus
                              onMouseDown={(event) => event.stopPropagation()}
                              onBlur={() => commitCategoryRename(false)}
                              onKeyDown={(event) => {
                                event.stopPropagation();
                                if (event.key === 'Enter') {
                                  event.preventDefault();
                                  commitCategoryRename(true);
                                } else if (event.key === 'Escape') {
                                  event.preventDefault();
                                  cancelCategoryRename();
                                }
                              }}
                            />
                            {editingHasDelete && (
                              <span className="category-tab-delete-spacer" aria-hidden="true" />
                            )}
                          </span>
                        );
                      }
                      return (
                        <span
                          key={tab === null ? '__uncategorized' : tab}
                          className={`category-tab-item${isActive && tab !== null && activeCat ? ' has-delete' : ''}${isDragSource ? ' is-drag-source' : ''}${isLeaving ? ' is-drag-leaving' : ''}${isPlaceholder ? ' is-drag-placeholder' : ''}`}
                          role="presentation"
                          data-flip-key={`${pane.id}:${tab === null ? '__uncategorized' : tab}`}
                          style={previewIndex >= 0 ? { order: previewIndex } : undefined}
                          onDragOver={(event) => {
                            allowCategoryDrop(event);
                            allowPresetDrop(event);
                            if (
                              event.dataTransfer.types.includes(CATEGORY_MIME) ||
                              draggingCategory
                            ) {
                              event.stopPropagation();
                              // The dragged tab itself can slide under the pointer
                              // during preview: keep the previewed slot instead of
                              // recomputing an index from the dragged tab's old DOM slot.
                              if (isDragSource) return;
                              const rect = event.currentTarget.getBoundingClientRect();
                              const insertAfter = event.clientX >= rect.left + rect.width / 2;
                              previewCategoryDrop(pane.id, tabIndex + (insertAfter ? 1 : 0));
                            }
                          }}
                          onDrop={(event) => {
                            if (event.dataTransfer.types.includes(PRESET_MIME) || draggingPreset) {
                              dropPresetOnCategory(event, tab);
                              return;
                            }
                            event.preventDefault();
                            event.stopPropagation();
                            const tabId = readDraggedCategory(event);
                            if (tabId) {
                              if (tabId === draggingCategory || tabId === tab) {
                                const previewed = categoryPreview && categoryPreview.paneId === pane.id
                                  ? categoryPreview.targetIndex
                                  : tabIndex;
                                moveCategoryToPane(tabId, pane.id, previewed);
                                return;
                              }
                              const rect = event.currentTarget.getBoundingClientRect();
                              const insertAfter = event.clientX >= rect.left + rect.width / 2;
                              moveCategoryToPane(tabId, pane.id, tabIndex + (insertAfter ? 1 : 0));
                            }
                          }}
                        >
                          <button
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            className={`category-tab${isActive ? ' is-active' : ''}${tab === null ? ' is-pinned is-uncategorized' : ''}`}
                            data-category-tab={tab === null ? '__uncategorized' : tab}
                            data-rename-category-id={tab === null ? undefined : tab}
                            data-rename-pane-id={tab === null ? undefined : pane.id}
                            draggable={tab !== null}
                            onDragStart={(event) => {
                              if (tab !== null) startCategoryDrag(event, tab);
                            }}
                            onDragEnd={() => {
                              endCategoryDrag();
                            }}
                            onClick={() => updatePane(pane.id, { active: tab })}
                            title={
                              tab === null
                                ? tr('未分类')
                                : tr('拖动标签可排序或停靠分屏，双击重命名')
                            }
                          >
                            {label}
                          </button>
                          {isActive && tab !== null && activeCat && (
                            <button
                              type="button"
                              className="category-tab-delete"
                              data-delete-category={activeCat.id}
                              aria-label={tr('删除敌人类别 {name}', { name: activeCat.name })}
                              title={tr('删除类别')}
                              onClick={(event) => {
                                event.stopPropagation();
                                // 空类别（没有预设敌人）直接删除，无需确认弹窗。
                                if (presets.length === 0) {
                                  deleteCategoryNow(activeCat, [], []);
                                  return;
                                }
                                setDeletePresetNames([]);
                                setCategoryDeleteTarget(activeCat.id);
                              }}
                            >
                              <svg
                                className="category-tab-delete-icon"
                                viewBox="0 0 10 10"
                                width="7"
                                height="7"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.5"
                                strokeLinecap="round"
                                aria-hidden="true"
                                focusable="false"
                              >
                                <path d="M2 2L8 8M8 2L2 8" />
                              </svg>
                            </button>
                          )}
                        </span>
                      );
                    })}
                    {dropSlotOrder >= 0 && (
                      <span
                        key="__category-drop-slot"
                        className="category-tab-drop-placeholder"
                        data-category-drop-slot={pane.id}
                        aria-hidden="true"
                        style={{
                          order: dropSlotOrder,
                          width: Math.max(24, Math.round(draggedTabWidth)),
                        }}
                      />
                    )}
                    <button
                      type="button"
                      className="category-add-btn"
                      aria-label={tr('添加敌人类别')}
                      title={tr('添加敌人类别')}
                      onClick={() => createUntitledCategory(pane.id)}
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="enemy-pane-body">
                <div
                  className="enemy-pane-content"
                  role="tabpanel"
                  aria-label={pane.active === null ? tr('未分类') : activeCat?.name ?? pane.active}
                  data-active-category={pane.active === null ? '__uncategorized' : pane.active}
                  onDragOver={(event) => {
                    setPresetDropTarget(null);
                    allowPresetDrop(event);
                  }}
                  onDrop={(event) => {
                    if (!event.dataTransfer.types.includes(PRESET_MIME) && !draggingPreset) return;
                    event.preventDefault();
                    const name = readDraggedPreset(event);
                    if (!name) return;
                    const category = pane.active === null || categoryById.has(pane.active) ? pane.active : null;
                    onEdit((current) => moveEnemyPresetToCategory(current, name, category));
                    endPresetDrag();
                  }}
                >
                  <div className="preset-strip">
                    <div className="preset-grid">
                      {presets.map((name) => {
                          const presetTag = targetBeat?.enemies.find(
                            (enemy) => enemy.name.trim().toLowerCase() === name.trim().toLowerCase(),
                          );
                          const count = presetTag ? presetTag.count ?? 1 : 0;
                          const hasNote = Boolean(project.enemyPresetNotes[name]);
                          const editingName = editingPresetName === name;
                          const editingNote = noteEditingPreset === name;
                          const note = project.enemyPresetNotes[name] ?? '';
                          const revealed =
                            revealedPreset?.paneId === pane.id && revealedPreset.name === name;
                          return (
                            <div
                              key={name}
                              ref={(node) => {
                                const refKey = `${pane.id}::${name}`;
                                if (node) presetCardRefs.current.set(refKey, node);
                                else presetCardRefs.current.delete(refKey);
                              }}
                              className={`preset-card${editingNote ? ' is-editing' : ''}${editingName ? ' is-name-editing' : ''}${draggingPreset === name ? ' is-dragging' : ''}${presetDropTarget?.name === name ? ` is-drop-${presetDropTarget.placement}` : ''}${revealed ? ' is-revealed' : ''}`}
                              data-preset-name={name}
                              data-drop-placement={presetDropTarget?.name === name ? presetDropTarget.placement : undefined}
                              data-preset-revealed={revealed ? 'true' : undefined}
                              data-reveal-nonce={revealed ? revealedPreset?.nonce : undefined}
                              onDragOver={(event) => overPresetCard(event, name)}
                              onDrop={(event) => dropOnPresetCard(event, name)}
                            >
                              {presetDropTarget?.name === name && (
                                <span
                                  className={`preset-drop-indicator is-${presetDropTarget.placement}`}
                                  aria-hidden="true"
                                />
                              )}
                              {revealed && (
                                <span
                                  key={`preset-reveal-${revealedPreset?.nonce ?? 0}`}
                                  className="preset-reveal-flash"
                                  aria-hidden="true"
                                />
                              )}
                              <div className="preset-card-head">
                                <button
                                  type="button"
                                  className="preset-drag-grip"
                                  draggable={!editingName && !editingNote}
                                  aria-label={tr('拖动调整 {name} 的顺序', { name })}
                                  title={tr('拖动调整 {name} 的顺序', { name })}
                                  onDragStart={(event) => {
                                    event.stopPropagation();
                                    startPresetDrag(event, name);
                                  }}
                                  onDragEnd={endPresetDrag}
                                >
                                  ⠿
                                </button>
                                {editingName ? (
                                  <input
                                    ref={presetNameInputRef}
                                    type="text"
                                    className="preset-name-input"
                                    value={presetNameDraft}
                                    onChange={(event) => setPresetNameDraft(event.target.value)}
                                    aria-label={tr('敌人预设名称')}
                                    maxLength={ENEMY_NAME_MAX_LENGTH}
                                    autoComplete="off"
                                    autoFocus
                                    onMouseDown={(event) => event.stopPropagation()}
                                    onBlur={() => commitPresetRename(false)}
                                    onKeyDown={(event) => {
                                      event.stopPropagation();
                                      if (event.key === 'Enter') {
                                        event.preventDefault();
                                        commitPresetRename(true);
                                      } else if (event.key === 'Escape') {
                                        event.preventDefault();
                                        cancelRenamePreset();
                                      }
                                    }}
                                  />
                                ) : (
                                  <>
                                    <span
                                      className="preset-name"
                                      title={tr('{name}（双击重命名）', { name })}
                                      data-rename-preset={name}
                                    >
                                      {name}
                                    </span>
                                    <div className="preset-card-actions">
                                      <button
                                        type="button"
                                        className={`preset-icon-btn preset-note-btn${hasNote ? ' has-note' : ''}`}
                                        aria-label={hasNote ? tr('编辑 {name} 的备注', { name }) : tr('为 {name} 添加备注', { name })}
                                        title={hasNote ? tr('编辑 {name} 的备注', { name }) : tr('为 {name} 添加备注', { name })}
                                        onClick={() => startEditNote(name)}
                                      >
                                        <ActionIcon name="note" />
                                      </button>
                                      <button
                                        type="button"
                                        className="preset-icon-btn is-danger"
                                        aria-label={tr('删除预设 {name}', { name })}
                                        title={tr('从预设库和所有 Beat 删除 {name}', { name })}
                                        onClick={() => {
                                          if (editingPresetName === name) cancelRenamePreset();
                                          if (noteEditingPreset === name) cancelEditNote();
                                          onEdit((current) => removeEnemyPreset(current, name));
                                        }}
                                      >
                                        <ActionIcon name="trash" />
                                      </button>
                                    </div>
                                  </>
                                )}
                              </div>
                              {hasNote && !editingNote && (
                                <button
                                  type="button"
                                  className="preset-note-preview"
                                  title={note}
                                  onClick={() => startEditNote(name)}
                                >
                                  <svg
                                    className="preset-note-info"
                                    viewBox="0 0 16 16"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="1.4"
                                    strokeLinecap="round"
                                    aria-hidden="true"
                                    focusable="false"
                                  >
                                    <circle cx="8" cy="8" r="6" />
                                    <path d="M8 7.3v3.8" />
                                    <circle cx="8" cy="5.1" r="0.7" fill="currentColor" stroke="none" />
                                  </svg>
                                  <span className="preset-note-preview-text">{note}</span>
                                </button>
                              )}
                              {editingNote && (
                                <form
                                  className="preset-note-form"
                                  onSubmit={(event) => {
                                    event.preventDefault();
                                    saveNote(name);
                                  }}
                                  onKeyDown={(event) => {
                                    if (event.key === 'Escape') {
                                      event.preventDefault();
                                      event.stopPropagation();
                                      cancelEditNote();
                                    }
                                  }}
                                >
                                  <textarea
                                    className="preset-note-input"
                                    value={noteDraft}
                                    onChange={(event) => setNoteDraft(event.target.value)}
                                    maxLength={ENEMY_NOTE_MAX_LENGTH}
                                    rows={2}
                                    autoFocus
                                    aria-label={tr('预设敌人备注')}
                                    placeholder={tr('可选：用途、战斗行为、设计备注…')}
                                    onMouseDown={(event) => event.stopPropagation()}
                                    onKeyDown={(event) => {
                                      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                                        event.preventDefault();
                                        saveNote(name);
                                      }
                                    }}
                                  />
                                  <div className="preset-note-actions">
                                    <span className="preset-note-limit">
                                      {Array.from(noteDraft).length}/{ENEMY_NOTE_MAX_LENGTH}
                                    </span>
                                    <button type="submit" className="btn btn-small btn-primary">
                                      {tr('保存')}
                                    </button>
                                    <button type="button" className="btn btn-small" onClick={cancelEditNote}>
                                      {tr('取消')}
                                    </button>
                                  </div>
                                </form>
                              )}
                              <div className="preset-card-controls">
                                <button
                                  type="button"
                                  className="preset-step-btn"
                                  disabled={!targetBeat || locked || count <= 0}
                                  aria-label={tr('从当前 Beat 减少一个 {name}', { name })}
                                  title={tr('减去一个 {name}', { name })}
                                  onClick={() => decrementPresetEnemy(name)}
                                >
                                  −
                                </button>
                                <span
                                  className={`preset-count${count === 0 ? ' is-zero' : ''}`}
                                  aria-label={tr('当前 Beat 中的 {name} 数量', { name })}
                                >
                                  {count}
                                </span>
                                <button
                                  type="button"
                                  className="preset-step-btn"
                                  disabled={!targetBeat || locked}
                                  aria-label={tr('为当前 Beat 添加一个 {name}', { name })}
                                  title={tr('添加一个 {name}', { name })}
                                  onClick={() => addPresetEnemy(name)}
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      <button
                        type="button"
                        className="enemy-add-preset-btn preset-add-card"
                        aria-label={tr('添加预设敌人')}
                        title={tr('添加敌人预设到当前类别')}
                        onClick={() => createUntitledPreset(pane.id)}
                      >
                        <span className="preset-add-plus" aria-hidden="true">+</span>
                      </button>
                    </div>
                  </div>
                </div>

                {showSplitZones && (
                  <div
                    className="dock-split-zones"
                    data-dock-split-pane={pane.id}
                    aria-hidden="true"
                  >
                    {(['left', 'right'] as const).map((side) => {
                      const isOver =
                        splitDropTarget?.paneId === pane.id && splitDropTarget.side === side;
                      return (
                        <div
                          key={side}
                          className={`dock-split-zone is-${side}${isOver ? ' is-over' : ''}`}
                          data-dock-split-side={side}
                          onDragEnter={allowCategoryDrop}
                          onDragOver={(event) => {
                            allowCategoryDrop(event);
                            setCategoryPreview(null);
                            setSplitDropTarget((previous) =>
                              previous && previous.paneId === pane.id && previous.side === side
                                ? previous
                                : { paneId: pane.id, side },
                            );
                          }}
                          onDragLeave={() => {
                            setSplitDropTarget((previous) =>
                              previous && previous.paneId === pane.id && previous.side === side
                                ? null
                                : previous,
                            );
                          }}
                          onDrop={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            const tabId = readDraggedCategory(event);
                            if (tabId) splitCategoryTo(tabId, pane.id, side);
                          }}
                        >
                          <span className="dock-split-label">
                            {tr(side === 'left' ? '左侧分屏' : '右侧分屏')}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {deletingCategory && (
        <div
          className="modal-backdrop enemy-dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeCategoryDeleteDialog();
          }}
        >
          <div
            ref={deleteDialogRef}
            className="modal enemy-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-category-dialog-title"
            aria-describedby="delete-category-dialog-desc"
            data-confirm-dialog="delete-category"
          >
            <div className="modal-head">
              <div>
                <h2 id="delete-category-dialog-title">{tr('删除敌人类别？')}</h2>
                <p className="modal-sub" id="delete-category-dialog-desc">
                  {tr(
                    '确定要删除类别「{name}」吗？请为下列敌人选择去向：移入「未分类」，或直接删除。',
                    { name: deletingCategory.name },
                  )}
                </p>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label={tr('关闭')}
                onClick={closeCategoryDeleteDialog}
              >
                ×
              </button>
            </div>
            {deletingPresets.length > 0 && (
              <div className="enemy-dialog-body">
                <div className="enemy-delete-list" role="list" data-delete-category-list>
                  {deletingPresets.map((name, index) => {
                    const direct = directDeleteSet.has(name);
                    return (
                      <div
                        key={name}
                        className="enemy-delete-row"
                        role="listitem"
                        data-delete-enemy={name}
                        data-delete-mode={direct ? 'delete' : 'move'}
                      >
                        <span className="enemy-delete-name" title={name}>
                          {name}
                        </span>
                        <div
                          className="enemy-delete-options"
                          role="radiogroup"
                          aria-label={tr('敌人「{name}」的去向', { name })}
                        >
                          <label
                            className={`enemy-delete-option${direct ? '' : ' is-selected'}`}
                          >
                            <input
                              type="radio"
                              name={`delete-category-${deletingCategoryId}-${index}`}
                              value="move"
                              checked={!direct}
                              onChange={() => setDeleteDestination(name, 'move')}
                              data-delete-destination="move"
                            />
                            <span>{tr('移入未分类')}</span>
                          </label>
                          <label
                            className={`enemy-delete-option is-danger${direct ? ' is-selected' : ''}`}
                          >
                            <input
                              type="radio"
                              name={`delete-category-${deletingCategoryId}-${index}`}
                              value="delete"
                              checked={direct}
                              onChange={() => setDeleteDestination(name, 'delete')}
                              data-delete-destination="delete"
                            />
                            <span>{tr('直接删除')}</span>
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <p className="enemy-delete-hint">
                  {tr(
                    '移入「未分类」的敌人会保留预设与备注，Beat 中的敌人不变；直接删除的敌人会从预设库和所有 Beat 中移除。',
                  )}
                </p>
                <p className="enemy-delete-summary" data-delete-summary aria-live="polite">
                  {tr('共 {total} 个敌人：{moved} 个移入「未分类」，{deleted} 个直接删除。', {
                    total: deletingPresets.length,
                    moved: movedCount,
                    deleted: directDeleteCount,
                  })}
                </p>
              </div>
            )}
            <div className="modal-foot enemy-dialog-foot">
              <button
                type="button"
                className="btn btn-ghost"
                data-cancel-delete-category
                autoFocus
                onClick={closeCategoryDeleteDialog}
              >
                {tr('取消')}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                data-confirm-delete-category
                onClick={confirmDeleteCategory}
              >
                {tr('删除类别')}
              </button>
            </div>
          </div>
        </div>
      )}

    </section>
  );
}
