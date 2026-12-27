import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { ENEMY_NAME_MAX_LENGTH } from '../enemies';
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
  moveEnemyPresetToCategory,
  removeEnemyPreset,
  renameEnemyCategory,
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

function layoutEquals(a: EnemyDockLayout, b: EnemyDockLayout): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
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
}

export function EnemyDock({ project, selection, onEdit, notify }: EnemyDockProps) {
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
  const [draggingPreset, setDraggingPreset] = useState<string | null>(null);
  const [addingPresetFor, setAddingPresetFor] = useState<string | null>(null);
  const [newPresetName, setNewPresetName] = useState('');
  const [categoryFormPane, setCategoryFormPane] = useState<string | null>(null);
  const [categoryFormMode, setCategoryFormMode] = useState<'add' | 'rename' | null>(null);
  const [categoryFormId, setCategoryFormId] = useState<string | null>(null);
  const [categoryName, setCategoryName] = useState('');

  const panesRef = useRef<HTMLDivElement | null>(null);
  const sectionRef = useRef<HTMLElement | null>(null);
  const dockResizeRef = useRef<{ startY: number; startHeight: number } | null>(null);
  const [dockHeight, setDockHeight] = useState<number | null>(() => readDockHeight());
  const resizeRef = useRef<{
    index: number;
    startX: number;
    sizes: number[];
    width: number;
  } | null>(null);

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
    setLayout((previous) => ({
      ...previous,
      panes: previous.panes.map((pane) => (pane.id === paneId ? { ...pane, ...patch } : pane)),
    }));
  }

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

  function submitPreset(e: FormEvent) {
    e.preventDefault();
    const pane = layout.panes.find((item) => item.id === addingPresetFor);
    if (!pane) return;
    const name = newPresetName.trim();
    if (!name) {
      notify(tr('请输入敌人预设名称'), 'error');
      return;
    }
    if (Array.from(name).length > ENEMY_NAME_MAX_LENGTH) {
      notify(tr('敌人预设名称不能超过 {max} 个字符', { max: ENEMY_NAME_MAX_LENGTH }), 'error');
      return;
    }
    if (project.enemyPresets.some((preset) => preset.toLowerCase() === name.toLowerCase())) {
      notify(tr('已存在同名敌人预设'), 'error');
      return;
    }
    const categoryId = pane.active;
    onEdit((current) => addEnemyPreset(current, name, categoryId));
    setAddingPresetFor(null);
    setNewPresetName('');
  }

  function categoryProblemMessage(problem: NonNullable<ReturnType<typeof enemyCategoryNameProblem>>) {
    if (problem === 'empty') return tr('请输入敌人类别名称');
    if (problem === 'reserved') return tr('“未分类”是保留的默认类别');
    if (problem === 'too-long') {
      return tr('敌人类别名称不能超过 {max} 个字符', { max: ENEMY_NAME_MAX_LENGTH });
    }
    return tr('已存在同名敌人类别');
  }

  function openAddCategory(paneId: string) {
    setCategoryFormPane(paneId);
    setCategoryFormMode('add');
    setCategoryFormId(null);
    setCategoryName('');
  }

  function openRenameCategory(paneId: string, category: EnemyCategory) {
    setCategoryFormPane(paneId);
    setCategoryFormMode('rename');
    setCategoryFormId(category.id);
    setCategoryName(category.name);
  }

  function submitCategory(e: FormEvent) {
    e.preventDefault();
    if (!categoryFormPane || !categoryFormMode) return;
    const name = categoryName.trim();
    const problem = enemyCategoryNameProblem(
      project,
      name,
      categoryFormMode === 'rename' ? categoryFormId ?? undefined : undefined,
    );
    if (problem) {
      notify(categoryProblemMessage(problem), 'error');
      return;
    }
    if (categoryFormMode === 'add') {
      const id = newId('cat');
      onEdit((current) => addEnemyCategory(current, name, id));
      const nextCategories = [...project.enemyCategories, { id, name }];
      setLayout((previous) => addCategoryTab(previous, nextCategories, id, categoryFormPane));
    } else if (categoryFormId) {
      onEdit((current) => renameEnemyCategory(current, categoryFormId, name));
    }
    setCategoryFormPane(null);
    setCategoryFormMode(null);
    setCategoryFormId(null);
    setCategoryName('');
  }

  function moveCategoryToPane(tabId: string, paneId: string, index?: number) {
    if (!tabId) return;
    setLayout((previous) =>
      moveCategoryTab(previous, project.enemyCategories, tabId, paneId, index),
    );
    setDraggingCategory(null);
  }

  function splitCategoryTo(tabId: string, paneId: string, side: DockSide) {
    if (!tabId) return;
    setLayout((previous) => splitCategoryTab(previous, project.enemyCategories, tabId, paneId, side));
    setDraggingCategory(null);
  }

  function startCategoryDrag(event: ReactDragEvent, categoryId: string) {
    event.dataTransfer.setData(CATEGORY_MIME, categoryId);
    event.dataTransfer.effectAllowed = 'move';
    setDraggingCategory(categoryId);
  }

  function startPresetDrag(event: ReactDragEvent, name: string) {
    event.dataTransfer.setData(PRESET_MIME, name);
    event.dataTransfer.effectAllowed = 'copyMove';
    setDraggingPreset(name);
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
    return event.dataTransfer.getData(PRESET_MIME) || draggingPreset || '';
  }

  function dropPresetOnCategory(event: ReactDragEvent, category: CategoryTab) {
    event.preventDefault();
    event.stopPropagation();
    const name = readDraggedPreset(event);
    if (!name) return;
    onEdit((current) => moveEnemyPresetToCategory(current, name, category));
    setDraggingPreset(null);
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
    const startHeight = section.getBoundingClientRect().height;
    dockResizeRef.current = { startY: event.clientY, startHeight };
    setDockHeight(Math.round(startHeight));
  }

  function moveDockResize(event: ReactPointerEvent<HTMLDivElement>) {
    const state = dockResizeRef.current;
    if (!state) return;
    event.preventDefault();
    const max = maxDockHeight(sectionRef.current);
    const next = clamp(
      state.startHeight + (state.startY - event.clientY),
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
    const current = sectionRef.current?.getBoundingClientRect().height ?? MIN_DOCK_HEIGHT;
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
                  ? 'BEAT {index} · {kind}（不可添加）'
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
          const showCategoryForm = categoryFormPane === pane.id && categoryFormMode;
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
              >
                <div className="enemy-pane-head">
                  <div
                    className="category-tabs"
                    role="tablist"
                    aria-label={tr('敌人类别')}
                    onDragOver={allowCategoryDrop}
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
                      return (
                        <button
                          key={tab === null ? '__uncategorized' : tab}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          className={`category-tab${isActive ? ' is-active' : ''}${tab === null ? ' is-pinned' : ''}`}
                          data-category-tab={tab === null ? '__uncategorized' : tab}
                          draggable={tab !== null}
                          onDragStart={(event) => {
                            if (tab !== null) startCategoryDrag(event, tab);
                          }}
                          onDragEnd={() => setDraggingCategory(null)}
                          onClick={() => updatePane(pane.id, { active: tab })}
                          onDragOver={(event) => {
                            allowCategoryDrop(event);
                            allowPresetDrop(event);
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
                              const rect = event.currentTarget.getBoundingClientRect();
                              const insertAfter = event.clientX >= rect.left + rect.width / 2;
                              moveCategoryToPane(tabId, pane.id, tabIndex + (insertAfter ? 1 : 0));
                            }
                          }}
                          title={tab === null ? tr('未分类') : tr('拖动标签可排序或停靠分屏')}
                        >
                          {label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      className="category-add-btn"
                      aria-label={tr('添加敌人类别')}
                      title={tr('添加敌人类别')}
                      onClick={() => openAddCategory(pane.id)}
                    >
                      +
                    </button>
                  </div>
                  {activeCat && (
                    <div className="category-actions">
                      <button
                        type="button"
                        className="category-action-btn"
                        aria-label={tr('重命名敌人类别 {name}', { name: activeCat.name })}
                        title={tr('重命名类别')}
                        onClick={() => openRenameCategory(pane.id, activeCat)}
                      >
                        ✎
                      </button>
                      <button
                        type="button"
                        className="category-action-btn is-danger"
                        aria-label={tr('删除敌人类别 {name}', { name: activeCat.name })}
                        title={tr('删除类别（预设移入未分类）')}
                        onClick={() => {
                          onEdit((current) => deleteEnemyCategory(current, activeCat.id));
                          notify(tr('已删除类别「{name}」，其预设已移入未分类', { name: activeCat.name }));
                        }}
                      >
                        ×
                      </button>
                    </div>
                  )}
                </div>

                {showCategoryForm && (
                  <form
                    className="category-form"
                    onSubmit={submitCategory}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        event.preventDefault();
                        event.stopPropagation();
                        setCategoryFormPane(null);
                        setCategoryFormMode(null);
                      }
                    }}
                  >
                    <input
                      type="text"
                      className="field-input"
                      value={categoryName}
                      onChange={(event) => setCategoryName(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                          setCategoryFormPane(null);
                          setCategoryFormMode(null);
                        }
                      }}
                      placeholder={tr('类别名称…')}
                      aria-label={categoryFormMode === 'rename' ? tr('敌人类别名称') : tr('新敌人类别名称')}
                      maxLength={ENEMY_NAME_MAX_LENGTH}
                      autoFocus
                    />
                    <button type="submit" className="btn btn-small btn-primary">
                      {categoryFormMode === 'rename' ? tr('保存') : tr('创建类别')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-small"
                      onClick={() => {
                        setCategoryFormPane(null);
                        setCategoryFormMode(null);
                      }}
                    >
                      {tr('取消')}
                    </button>
                  </form>
                )}

                <div
                  className="enemy-pane-content"
                  role="tabpanel"
                  aria-label={pane.active === null ? tr('未分类') : activeCat?.name ?? pane.active}
                  data-active-category={pane.active === null ? '__uncategorized' : pane.active}
                  onDragOver={allowPresetDrop}
                  onDrop={(event) => {
                    if (!event.dataTransfer.types.includes(PRESET_MIME) && !draggingPreset) return;
                    event.preventDefault();
                    const name = readDraggedPreset(event);
                    if (!name) return;
                    const category = pane.active === null || categoryById.has(pane.active) ? pane.active : null;
                    onEdit((current) => moveEnemyPresetToCategory(current, name, category));
                    setDraggingPreset(null);
                  }}
                >
                  <div className="preset-row">
                    {presets.length === 0 ? (
                      <span className="preset-empty">
                        {tr('该类别暂无预设；点击小加号添加。')}
                      </span>
                    ) : (
                      presets.map((name) => (
                        <span
                          key={name}
                          className="enemy-preset"
                          data-preset-name={name}
                          draggable
                          onDragStart={(event) => startPresetDrag(event, name)}
                          onDragEnd={() => setDraggingPreset(null)}
                        >
                          <button
                            type="button"
                            className="btn btn-small btn-preset"
                            onClick={() => addPresetEnemy(name)}
                            onContextMenu={(event) => {
                              event.preventDefault();
                              decrementPresetEnemy(name);
                            }}
                            aria-disabled={!targetBeat}
                            title={tr('左键添加一个 {name}，右键减少一个', { name })}
                          >
                            {name}
                          </button>
                          <button
                            type="button"
                            className="enemy-preset-delete"
                            onClick={() => onEdit((current) => removeEnemyPreset(current, name))}
                            aria-label={tr('删除预设 {name}', { name })}
                            title={tr('从预设库和所有 Beat 删除 {name}', { name })}
                          >
                            <svg
                              className="enemy-preset-delete-icon"
                              viewBox="0 0 12 12"
                              width="8"
                              height="8"
                              aria-hidden="true"
                              focusable="false"
                            >
                              <path
                                d="M2.5 2.5 9.5 9.5M9.5 2.5 2.5 9.5"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                              />
                            </svg>
                          </button>
                        </span>
                      ))
                    )}
                    <button
                      type="button"
                      className="enemy-add-preset-btn"
                      aria-label={tr('添加敌人预设')}
                      title={tr('添加敌人预设到当前类别')}
                      onClick={() => {
                        setAddingPresetFor(pane.id);
                        setNewPresetName('');
                      }}
                    >
                      +
                    </button>
                  </div>
                  {addingPresetFor === pane.id && (
                      <form
                        className="preset-add-form"
                        onSubmit={submitPreset}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape') {
                            event.preventDefault();
                            event.stopPropagation();
                            setAddingPresetFor(null);
                            setNewPresetName('');
                          }
                        }}
                      >
                      <input
                        type="text"
                        className="field-input"
                        value={newPresetName}
                        onChange={(event) => setNewPresetName(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape') {
                            setAddingPresetFor(null);
                            setNewPresetName('');
                          }
                        }}
                        placeholder={tr('敌人名称…')}
                        aria-label={tr('敌人预设名称')}
                        maxLength={ENEMY_NAME_MAX_LENGTH}
                        autoComplete="off"
                        autoFocus
                      />
                      <button type="submit" className="btn btn-small btn-primary">
                        {tr('添加预设')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() => {
                          setAddingPresetFor(null);
                          setNewPresetName('');
                        }}
                      >
                        {tr('取消')}
                      </button>
                    </form>
                  )}
                </div>

                {draggingCategory && layout.panes.length < MAX_DOCK_PANES && (
                  <>
                    <div
                      className="dock-edge-drop is-left"
                      data-dock-edge="left"
                      aria-hidden="true"
                      onDragOver={allowCategoryDrop}
                      onDrop={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        const tabId = readDraggedCategory(event);
                        if (tabId) splitCategoryTo(tabId, pane.id, 'left');
                      }}
                    >
                      <span>{tr('左侧分屏')}</span>
                    </div>
                    <div
                      className="dock-edge-drop is-right"
                      data-dock-edge="right"
                      aria-hidden="true"
                      onDragOver={allowCategoryDrop}
                      onDrop={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        const tabId = readDraggedCategory(event);
                        if (tabId) splitCategoryTo(tabId, pane.id, 'right');
                      }}
                    >
                      <span>{tr('右侧分屏')}</span>
                    </div>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

    </section>
  );
}
