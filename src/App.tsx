import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { ChartEditor } from './components/ChartEditor';
import { ExportDialog } from './components/ExportDialog';
import { EnemyDock, type PresetRevealRequest } from './components/EnemyDock';
import { Inspector } from './components/Inspector';
import { Outliner } from './components/Outliner';
import { ProjectLibrary } from './components/ProjectLibrary';
import { SaveAsDialog } from './components/SaveAsDialog';
import { ShortcutGuide } from './components/ShortcutGuide';
import { UiScaleControl } from './components/UiScaleControl';
import { ViewportToolbar } from './components/ViewportToolbar';
import {
  desktopErrorMessage,
  getDesktopApi,
  type DesktopExternalFile,
  type DesktopProjectSummary,
  type DesktopTrashItem,
  type LibraryViewMode,
} from './desktop/api';
import { parsePchartText } from './desktop/pchart';
import { downloadBlob } from './export';
import { clamp, formatTime, sanitizeFilename } from './format';
import { formatTensionValue } from './tension';
import { applyTheme, loadTheme, nextTheme, persistTheme, type Theme } from './theme';
import {
  DEFAULT_UI_SCALE,
  applyUiScale,
  loadUiScale,
  nextUiScale,
  normalizeUiScale,
  persistUiScale,
  type UiScale,
} from './uiScale';
import {
  applyLanguage,
  displayMetricLabel,
  loadLanguage,
  persistLanguage,
  setActiveLanguage,
  translate,
  type Language,
  type Translate,
} from './i18n';
import {
  makeBlankProject,
  makeSampleProject,
  deleteBeat,
  deleteEnv,
  removeTensionPoint,
  splitBeat,
  splitEnv,
} from './model';
import { isPointLocked } from './ownership';
import { tryParseProject } from './validate';
import { DEFAULT_SNAP_LOCKED } from './snapLock';
import { ZOOM_MAX, ZOOM_MIN, ZOOM_STEP, clampZoom, nextWheelZoom } from './zoom';
import type {
  EditControls,
  Notify,
  NotifyKind,
  Project,
  ProjectUpdater,
  Selection,
} from './types';

const AUTOSAVE_KEY = 'pacing-chart:v1:autosave';
const PANEL_WIDTHS_KEY = 'pacing-chart:v1:panel-widths';
const MAX_HISTORY = 100;
const SPLITTER_WIDTH = 6;
const MIN_OUTLINER_WIDTH = 200;
const MAX_OUTLINER_WIDTH = 420;
const MIN_INSPECTOR_WIDTH = 280;
const MAX_INSPECTOR_WIDTH = 520;
const MIN_CENTER_WIDTH = 360;

interface PanelWidths {
  left: number;
  right: number;
}

function defaultPanelWidths(viewport = typeof window === 'undefined' ? 1600 : window.innerWidth): PanelWidths {
  return viewport <= 1320 ? { left: 226, right: 360 } : { left: 252, right: 392 };
}

function clampPanelWidths(raw: PanelWidths, viewport: number): PanelWidths {
  let left = clamp(Math.round(raw.left), MIN_OUTLINER_WIDTH, MAX_OUTLINER_WIDTH);
  let right = clamp(Math.round(raw.right), MIN_INSPECTOR_WIDTH, MAX_INSPECTOR_WIDTH);
  const maxSum = Math.max(
    MIN_OUTLINER_WIDTH + MIN_INSPECTOR_WIDTH,
    viewport - SPLITTER_WIDTH * 2 - MIN_CENTER_WIDTH,
  );
  if (left + right > maxSum) {
    const excess = left + right - maxSum;
    const shrinkLeft = Math.min(excess, left - MIN_OUTLINER_WIDTH);
    left -= shrinkLeft;
    right = Math.max(MIN_INSPECTOR_WIDTH, right - (excess - shrinkLeft));
  }
  return { left, right };
}

function loadPanelWidths(): PanelWidths {
  const defaults = defaultPanelWidths();
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(PANEL_WIDTHS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PanelWidths>;
      if (
        typeof parsed.left === 'number' &&
        Number.isFinite(parsed.left) &&
        typeof parsed.right === 'number' &&
        Number.isFinite(parsed.right)
      ) {
        return clampPanelWidths({ left: parsed.left, right: parsed.right }, window.innerWidth);
      }
    }
  } catch {
    // Ignore invalid preference and use responsive defaults.
  }
  return defaults;
}

interface History {
  past: Project[];
  present: Project;
  future: Project[];
}

type SaveState = 'saved' | 'saving' | 'error';

interface ToastState {
  id: number;
  message: string;
  kind: NotifyKind;
}

function loadInitialProject(): Project {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(AUTOSAVE_KEY);
      if (raw) {
        const parsed = tryParseProject(JSON.parse(raw));
        if (parsed) return parsed;
      }
    } catch {
      // Broken or unreadable autosave: fall back to the sample below.
    }
  }
  return makeSampleProject();
}

function describeSelection(project: Project, selection: Selection, language: Language): string {
  const t: Translate = (key, vars) => translate(language, key, vars);
  if (!selection) return t('点击分段、环境带或圆点进行编辑');
  if (selection.type === 'beat') {
    const index = project.beats.findIndex((beat) => beat.id === selection.id);
    if (index < 0) return '';
    const beat = project.beats[index];
    const kindLabel =
      beat.kind === 'combat'
        ? t('战斗区间')
        : beat.kind === 'traversal'
          ? t('通过区间')
          : beat.kind === 'undecided'
            ? t('待定区间')
            : t('自定义区间');
    return t('BEAT {index} / {total} · {kind}{locked} · {start} – {end}', {
      index: index + 1,
      total: project.beats.length,
      kind: kindLabel,
      locked: beat.locked ? t(' · 已锁定') : '',
      start: formatTime(beat.startMs),
      end: formatTime(beat.endMs),
    });
  }
  if (selection.type === 'env') {
    const index = project.environments.findIndex((env) => env.id === selection.id);
    if (index < 0) return '';
    const env = project.environments[index];
    const kindLabel = env.kind === 'undecided' ? t('待定区间') : t('环境段');
    return t('{kind} {index} / {total} · {label} · {start} – {end}', {
      kind: kindLabel,
      index: index + 1,
      total: project.environments.length,
      label: env.label || t('未命名'),
      start: formatTime(env.startMs),
      end: formatTime(env.endMs),
    });
  }
  const index = project.tension.points.findIndex((point) => point.id === selection.id);
  if (index < 0) return '';
  const point = project.tension.points[index];
  return t('控制点 {index} / {total} · {time} · {label} {value}', {
    index: index + 1,
    total: project.tension.points.length,
    time: formatTime(point.t),
    label: displayMetricLabel(language, project.tension.label),
    value: formatTensionValue(point.v),
  });
}

function ThemeIcon({ theme }: { theme: Theme }) {
  if (theme === 'dark') {
    return (
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
        <path
          d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a.6.6 0 0 0-.7-.8 9.5 9.5 0 1 0 12.2 12.2.6.6 0 0 0-.8-.7Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** A compact UE5-style menu: focuses the first item on open and closes after choosing one. */
function AppMenu({ label, ariaLabel, children }: { label: string; ariaLabel?: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      const details = ref.current;
      if (details?.open && !details.contains(event.target as Node)) {
        details.removeAttribute('open');
      }
    }
    function closeOnEscape(event: KeyboardEvent) {
      const details = ref.current;
      if (event.key !== 'Escape' || !details?.open) return;
      event.preventDefault();
      event.stopPropagation();
      details.removeAttribute('open');
      details.querySelector('summary')?.focus();
    }
    document.addEventListener('pointerdown', closeOutside, true);
    document.addEventListener('keydown', closeOnEscape, true);
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true);
      document.removeEventListener('keydown', closeOnEscape, true);
    };
  }, []);

  return (
    <details
      className="app-menu"
      ref={ref}
      onToggle={(event) => {
        const details = event.currentTarget;
        if (!details.open) return;
        document.querySelectorAll<HTMLDetailsElement>('details.app-menu[open]').forEach((other) => {
          if (other !== details) other.removeAttribute('open');
        });
      }}
    >
      <summary>{label}</summary>
      <div
        className="app-menu-popup"
        role="menu"
        aria-label={ariaLabel ?? label}
        onClick={(event) => {
          const target = event.target as HTMLElement;
          if (target.closest('button')) ref.current?.removeAttribute('open');
        }}
      >
        {children}
      </div>
    </details>
  );
}

function MenuItem({
  label,
  shortcut,
  onClick,
  disabled,
}: {
  label: string;
  shortcut?: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="menu-item"
      role="menuitem"
      onClick={onClick}
      disabled={disabled}
    >
      <span>{label}</span>
      {shortcut ? <kbd>{shortcut}</kbd> : null}
    </button>
  );
}

export default function App({ initialTheme }: { initialTheme?: Theme } = {}) {
  const desktop = getDesktopApi();
  const [present, setPresent] = useState<Project>(() => loadInitialProject());
  const historyRef = useRef<History>({ past: [], present, future: [] });
  const sessionRef = useRef<{ base: Project } | null>(null);
  const [, bumpHistory] = useReducer((revision: number) => revision + 1, 0);

  const [selection, setSelectionState] = useState<Selection>(null);
  const selectionRef = useRef<Selection>(null);
  const select = useCallback((next: Selection) => {
    selectionRef.current = next;
    setSelectionState(next);
  }, []);
  const [desktopRoute, setDesktopRoute] = useState<'boot' | 'onboarding' | 'library' | 'editor'>(
    desktop ? 'boot' : 'editor',
  );
  const [workingDirectory, setWorkingDirectory] = useState<string | null>(null);
  const [defaultWorkingDirectory, setDefaultWorkingDirectory] = useState('');
  const [viewMode, setViewMode] = useState<LibraryViewMode>('grid');
  const [libraryItems, setLibraryItems] = useState<DesktopProjectSummary[]>([]);
  const [trashItems, setTrashItems] = useState<DesktopTrashItem[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [activeFileName, setActiveFileName] = useState<string | null>(null);
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const activeFileRef = useRef<string | null>(null);
  const pendingSaveRef = useRef<{ fileName: string; project: Project } | null>(null);
  const desktopSaveTimerRef = useRef<number | null>(null);
  const skipDesktopSaveRef = useRef(false);
  const desktopInitializedRef = useRef(false);
  const handleExternalFileRef = useRef<(file: DesktopExternalFile) => Promise<void>>(async () => {});

  const [zoom, setZoom] = useState(100);
  const zoomRef = useRef(100);
  const [zoomLocked, setZoomLocked] = useState(false);
  const zoomLockedRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [panelWidths, setPanelWidths] = useState<PanelWidths>(() => loadPanelWidths());
  const workspaceRef = useRef<HTMLElement | null>(null);
  const panelDragRef = useRef<{
    side: 'left' | 'right';
    startX: number;
    start: PanelWidths;
    width: number;
  } | null>(null);
  const zoomAnchorRef = useRef<{
    relX: number;
    relY: number;
    clientX: number;
    clientY: number;
  } | null>(null);
  const applyZoom = useCallback((nextZoom: number) => {
    if (zoomLockedRef.current) return;
    const next = clampZoom(nextZoom);
    if (next === zoomRef.current) return;
    zoomAnchorRef.current = null;
    zoomRef.current = next;
    setZoom(next);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(PANEL_WIDTHS_KEY, JSON.stringify(panelWidths));
    } catch {
      // Panel widths are a local UI preference; persistence is best effort.
    }
  }, [panelWidths]);

  useEffect(() => {
    function onResize() {
      setPanelWidths((previous) => {
        const next = clampPanelWidths(previous, window.innerWidth);
        return next.left === previous.left && next.right === previous.right ? previous : next;
      });
    }
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  function startPanelResize(event: ReactPointerEvent<HTMLDivElement>, side: 'left' | 'right') {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    panelDragRef.current = {
      side,
      startX: event.clientX,
      start: { ...panelWidths },
      width: workspaceRef.current?.getBoundingClientRect().width ?? window.innerWidth,
    };
  }

  function movePanelResize(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = panelDragRef.current;
    if (!drag) return;
    const delta = event.clientX - drag.startX;
    const next =
      drag.side === 'left'
        ? clampPanelWidths({ left: drag.start.left + delta, right: drag.start.right }, drag.width)
        : clampPanelWidths({ left: drag.start.left, right: drag.start.right - delta }, drag.width);
    setPanelWidths((previous) =>
      previous.left === next.left && previous.right === next.right ? previous : next,
    );
  }

  function endPanelResize(event: ReactPointerEvent<HTMLDivElement>) {
    panelDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function resetPanelWidths() {
    setPanelWidths(clampPanelWidths(defaultPanelWidths(), window.innerWidth));
  }

  function nudgePanelWidths(side: 'left' | 'right', delta: number) {
    setPanelWidths((previous) => {
      const raw =
        side === 'left'
          ? { left: previous.left + delta, right: previous.right }
          : { left: previous.left, right: previous.right + delta };
      return clampPanelWidths(raw, window.innerWidth);
    });
  }

  function onPanelSplitterKey(event: ReactKeyboardEvent<HTMLDivElement>, side: 'left' | 'right') {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      nudgePanelWidths(side, side === 'left' ? -16 : 16);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      nudgePanelWidths(side, side === 'left' ? 16 : -16);
    } else if (event.key === 'Home' || event.key === 'Enter') {
      event.preventDefault();
      resetPanelWidths();
    }
  }

  // Keep the point under the cursor stationary while wheel-zooming.
  useLayoutEffect(() => {
    const anchor = zoomAnchorRef.current;
    const scroll = scrollRef.current;
    if (!anchor || !scroll) return;
    zoomAnchorRef.current = null;
    const zoomEl = scroll.querySelector<HTMLElement>('.canvas-zoom');
    if (!zoomEl) return;
    const rect = zoomEl.getBoundingClientRect();
    scroll.scrollLeft = Math.round(
      scroll.scrollLeft + rect.left + anchor.relX * rect.width - anchor.clientX,
    );
    scroll.scrollTop = Math.round(
      scroll.scrollTop + rect.top + anchor.relY * rect.height - anchor.clientY,
    );
    window.requestAnimationFrame(() => {
      zoomEl.style.transition = '';
    });
  }, [zoom]);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    function onWheel(event: WheelEvent) {
      if (zoomLockedRef.current) {
        if (event.ctrlKey) event.preventDefault();
        return;
      }
      const current = zoomRef.current;
      const next = nextWheelZoom(current, event.deltaY, event.deltaMode);
      event.preventDefault();
      if (next === current) return;
      const zoomEl = scrollRef.current?.querySelector<HTMLElement>('.canvas-zoom') ?? null;
      if (zoomEl) {
        const rect = zoomEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          zoomAnchorRef.current = {
            relX: (event.clientX - rect.left) / rect.width,
            relY: (event.clientY - rect.top) / rect.height,
            clientX: event.clientX,
            clientY: event.clientY,
          };
        }
        // Wheel zoom should track the cursor immediately, without a width transition.
        zoomEl.style.transition = 'none';
      }
      zoomRef.current = next;
      setZoom(next);
    }
    scroll.addEventListener('wheel', onWheel, { passive: false });
    return () => scroll.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    zoomRef.current = zoom;
    zoomLockedRef.current = zoomLocked;
  }, [zoom, zoomLocked]);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [exportOpen, setExportOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [enemyDeleteDialogOpen, setEnemyDeleteDialogOpen] = useState(false);
  const [presetReveal, setPresetReveal] = useState<PresetRevealRequest | null>(null);
  const presetRevealNonceRef = useRef(0);
  const revealEnemyPreset = useCallback((name: string) => {
    presetRevealNonceRef.current += 1;
    setPresetReveal({ name, nonce: presetRevealNonceRef.current });
  }, []);
  const [theme, setTheme] = useState<Theme>(() => initialTheme ?? loadTheme());
  const [language, setLanguage] = useState<Language>(() => loadLanguage());
  const [uiScale, setUiScale] = useState<UiScale>(() => loadUiScale());
  const uiScaleRef = useRef<UiScale>(uiScale);
  // Snapping starts locked (1s grid by default) on every fresh page load; unlocking is session-only.
  const [snapLocked, setSnapLocked] = useState(DEFAULT_SNAP_LOCKED);
  setActiveLanguage(language);
  const t = useCallback<Translate>((key, vars) => translate(language, key, vars), [language]);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    applyLanguage(language);
  }, [language]);

  useEffect(() => {
    applyUiScale(uiScale);
  }, [uiScale]);

  const changeUiScale = useCallback((next: UiScale) => {
    const normalized = normalizeUiScale(next);
    uiScaleRef.current = normalized;
    persistUiScale(normalized);
    setUiScale(normalized);
  }, []);

  const stepUiScale = useCallback(
    (direction: -1 | 1) => {
      changeUiScale(nextUiScale(uiScaleRef.current, direction));
    },
    [changeUiScale],
  );

  const toggleTheme = useCallback(() => {
    const next = nextTheme(theme);
    applyTheme(next);
    persistTheme(next);
    setTheme(next);
  }, [theme]);

  const toggleLanguage = useCallback(() => {
    const next: Language = language === 'zh' ? 'en' : 'zh';
    persistLanguage(next);
    setLanguage(next);
  }, [language]);

  const toggleSnapLocked = useCallback(() => {
    setSnapLocked((locked) => !locked);
  }, []);
  const toggleZoomLocked = useCallback(() => {
    setZoomLocked((locked) => !locked);
  }, []);

  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const notify: Notify = useCallback((message, kind = 'info') => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), message: t(message), kind });
    toastTimerRef.current = window.setTimeout(
      () => {
        setToast(null);
        toastTimerRef.current = null;
      },
      kind === 'error' ? 5000 : 3200,
    );
  }, [t]);
  useEffect(
    () => () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    },
    [],
  );

  /**
   * One continuous interaction (a drag, or the time between focusing and leaving a field)
   * is replayed from a single base snapshot and committed as ONE undo step on end().
   */
  const edit = useMemo<EditControls>(
    () => ({
      begin() {
        if (sessionRef.current) return;
        sessionRef.current = { base: historyRef.current.present };
      },
      live(updater: ProjectUpdater) {
        const history = historyRef.current;
        if (!sessionRef.current) sessionRef.current = { base: history.present };
        const next = typeof updater === 'function' ? updater(history.present) : updater;
        if (next === history.present) return;
        history.present = next;
        setPresent(next);
      },
      end() {
        const session = sessionRef.current;
        if (!session) return;
        sessionRef.current = null;
        const history = historyRef.current;
        if (history.present === session.base) return;
        history.past.push(session.base);
        if (history.past.length > MAX_HISTORY) history.past.shift();
        history.future = [];
        bumpHistory();
      },
      cancel() {
        const session = sessionRef.current;
        if (!session) return;
        sessionRef.current = null;
        historyRef.current.present = session.base;
        setPresent(session.base);
      },
    }),
    [bumpHistory],
  );

  /** Immediate, atomic edit: exactly one undo step. */
  const applyImmediate = useCallback(
    (updater: ProjectUpdater) => {
      const history = historyRef.current;
      const next = typeof updater === 'function' ? updater(history.present) : updater;
      if (next === history.present) return;
      history.past.push(history.present);
      if (history.past.length > MAX_HISTORY) history.past.shift();
      history.present = next;
      history.future = [];
      setPresent(next);
      bumpHistory();
    },
    [bumpHistory],
  );

  const undo = useCallback(() => {
    if (sessionRef.current) return;
    const history = historyRef.current;
    const previous = history.past.pop();
    if (!previous) return;
    history.future.push(history.present);
    history.present = previous;
    setPresent(previous);
    bumpHistory();
  }, [bumpHistory]);

  const redo = useCallback(() => {
    if (sessionRef.current) return;
    const history = historyRef.current;
    const next = history.future.pop();
    if (!next) return;
    history.past.push(history.present);
    if (history.past.length > MAX_HISTORY) history.past.shift();
    history.present = next;
    setPresent(next);
    bumpHistory();
  }, [bumpHistory]);

  // Keep the selection valid when an edit removes, merges or restores items.
  useEffect(() => {
    if (!selection) return;
    const exists =
      selection.type === 'beat'
        ? present.beats.some((beat) => beat.id === selection.id)
        : selection.type === 'env'
          ? present.environments.some((env) => env.id === selection.id)
          : present.tension.points.some((point) => point.id === selection.id);
    if (!exists) select(null);
  }, [present, selection, select]);

  // Debounced autosave: to the active .pchart file on desktop, or to this browser on the web.
  useEffect(() => {
    if (desktop) {
      if (desktopRoute !== 'editor' || !activeFileRef.current) return;
      if (skipDesktopSaveRef.current) {
        skipDesktopSaveRef.current = false;
        return;
      }
      const fileName = activeFileRef.current;
      setSaveState('saving');
      pendingSaveRef.current = { fileName, project: present };
      if (desktopSaveTimerRef.current !== null) window.clearTimeout(desktopSaveTimerRef.current);
      desktopSaveTimerRef.current = window.setTimeout(() => {
        desktopSaveTimerRef.current = null;
        const pending = pendingSaveRef.current;
        if (!pending) return;
        pendingSaveRef.current = null;
        void desktop
          .saveProject(pending.fileName, pending.project)
          .then(() => setSaveState('saved'))
          .catch((error: unknown) => {
            setSaveState('error');
            notify(t('自动保存失败：{message}', { message: desktopErrorMessage(error) }), 'error');
          });
      }, 450);
      return () => {
        if (desktopSaveTimerRef.current !== null) {
          window.clearTimeout(desktopSaveTimerRef.current);
          desktopSaveTimerRef.current = null;
        }
      };
    }
    setSaveState('saving');
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(present));
        setSaveState('saved');
      } catch {
        setSaveState('error');
      }
    }, 450);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [present, desktop, desktopRoute, activeFileName]);

  const replaceProject = useCallback(
    (next: Project, message?: string) => {
      sessionRef.current = null;
      applyImmediate(next);
      select(null);
      if (message) notify(message);
    },
    [applyImmediate, notify, select],
  );

  const saveJson = useCallback(() => {
    try {
      const project = historyRef.current.present;
      const filename = `${sanitizeFilename(project.title || 'pacing-chart', 'pacing-chart')}.json`;
      const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
      downloadBlob(blob, filename);
      notify(t('已保存 JSON 文件'));
    } catch (error) {
      notify(
        t('保存失败：{message}', { message: error instanceof Error ? t(error.message) : t('未知错误') }),
        'error',
      );
    }
  }, [notify, t]);

  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const project = parsePchartText(text);
      if (!project) {
        notify(t('无法打开：文件不是有效的节奏图工程'), 'error');
        return;
      }
      replaceProject(project, t('已打开「{name}」', { name: project.title || file.name }));
    } catch (error) {
      notify(error instanceof Error ? t(error.message) : t('打开文件失败'), 'error');
    }
  }

  const desktopFailure = useCallback(
    (prefix: string, error: unknown) => {
      notify(t(prefix, { message: desktopErrorMessage(error) }), 'error');
    },
    [notify, t],
  );

  const refreshLibrary = useCallback(async () => {
    if (!desktop) return;
    setLibraryLoading(true);
    try {
      const [projects, trash] = await Promise.all([desktop.listProjects(), desktop.listTrash()]);
      setLibraryItems(projects);
      setTrashItems(trash);
    } catch (error) {
      desktopFailure('读取项目库失败：{message}', error);
    } finally {
      setLibraryLoading(false);
    }
  }, [desktop, desktopFailure]);

  const cancelPendingDesktopSave = useCallback(() => {
    if (desktopSaveTimerRef.current !== null) {
      window.clearTimeout(desktopSaveTimerRef.current);
      desktopSaveTimerRef.current = null;
    }
    pendingSaveRef.current = null;
  }, []);

  const flushDesktopSave = useCallback(async () => {
    if (!desktop) return;
    if (desktopSaveTimerRef.current !== null) {
      window.clearTimeout(desktopSaveTimerRef.current);
      desktopSaveTimerRef.current = null;
    }
    const pending = pendingSaveRef.current;
    if (!pending) return;
    pendingSaveRef.current = null;
    await desktop.saveProject(pending.fileName, pending.project);
    setSaveState('saved');
  }, [desktop]);

  const loadDesktopProject = useCallback(
    async (fileName: string, options?: { quiet?: boolean }): Promise<boolean> => {
      if (!desktop) return false;
      try {
        const file = await desktop.readProject(fileName);
        const project = parsePchartText(file.text);
        if (!project) throw new Error('文件不是有效的节奏图工程');
        cancelPendingDesktopSave();
        skipDesktopSaveRef.current = true;
        sessionRef.current = null;
        const history = historyRef.current;
        history.past = [];
        history.present = project;
        history.future = [];
        setPresent(project);
        bumpHistory();
        select(null);
        activeFileRef.current = fileName;
        setActiveFileName(fileName);
        setSaveState('saved');
        setExportOpen(false);
        setGuideOpen(false);
        setSaveAsOpen(false);
        setDesktopRoute('editor');
        if (!options?.quiet) {
          notify(t('已打开「{name}」', { name: project.title || fileName }));
        }
        return true;
      } catch (error) {
        desktopFailure('无法打开：{message}', error);
        return false;
      }
    },
    [bumpHistory, cancelPendingDesktopSave, desktop, desktopFailure, notify, select, t],
  );

  const saveDesktopNow = useCallback(async () => {
    if (!desktop) return;
    const fileName = activeFileRef.current;
    if (!fileName) {
      setSaveAsOpen(true);
      return;
    }
    cancelPendingDesktopSave();
    try {
      await desktop.saveProject(fileName, historyRef.current.present);
      setSaveState('saved');
      notify(t('已保存项目'));
    } catch (error) {
      setSaveState('error');
      desktopFailure('保存失败：{message}', error);
    }
  }, [cancelPendingDesktopSave, desktop, desktopFailure, notify, t]);

  const saveDesktopProjectAs = useCallback(
    async (desiredName: string) => {
      if (!desktop) return;
      try {
        cancelPendingDesktopSave();
        const result = await desktop.saveProjectAs(desiredName, historyRef.current.present);
        skipDesktopSaveRef.current = true;
        activeFileRef.current = result.fileName;
        setActiveFileName(result.fileName);
        setSaveState('saved');
        setSaveAsOpen(false);
        await refreshLibrary();
        notify(t('已另存为「{name}」', { name: result.item.title }));
      } catch (error) {
        desktopFailure('另存为失败：{message}', error);
      }
    },
    [cancelPendingDesktopSave, desktop, desktopFailure, notify, refreshLibrary, t],
  );

  const handleExternalFile = useCallback(
    async (file: DesktopExternalFile) => {
      if (!desktop) return;
      if (file.existing && file.fileName) {
        if (activeFileRef.current && activeFileRef.current !== file.fileName) {
          try {
            await flushDesktopSave();
          } catch (error) {
            setSaveState('error');
            desktopFailure('保存失败：{message}', error);
            return;
          }
        }
        await loadDesktopProject(file.fileName);
        return;
      }
      const project = parsePchartText(file.text);
      if (!project) {
        notify(t('无法打开「{name}」：文件不是有效的节奏图工程', { name: file.sourceName }), 'error');
        return;
      }
      try {
        if (activeFileRef.current) {
          await flushDesktopSave();
        }
        const desired = file.sourceName.replace(/\.(pchart|json)$/i, '') || '未命名关卡';
        const result = await desktop.saveNewProject(project, desired);
        await refreshLibrary();
        await loadDesktopProject(result.fileName);
      } catch (error) {
        desktopFailure('导入失败：{message}', error);
      }
    },
    [desktop, desktopFailure, flushDesktopSave, loadDesktopProject, notify, refreshLibrary, t],
  );
  handleExternalFileRef.current = handleExternalFile;

  const importDesktopFiles = useCallback(async () => {
    if (!desktop) return;
    try {
      if (activeFileRef.current) await flushDesktopSave();
      const picked = await desktop.pickImportFiles();
      if (picked.canceled) return;
      let imported = 0;
      let failed = 0;
      let first: string | null = null;
      for (const file of picked.files) {
        const project = parsePchartText(file.text);
        if (!project) {
          failed += 1;
          continue;
        }
        const desired = file.sourceName.replace(/\.(pchart|json)$/i, '') || '未命名关卡';
        try {
          const result = await desktop.saveNewProject(project, desired);
          imported += 1;
          first ??= result.fileName;
        } catch {
          failed += 1;
        }
      }
      await refreshLibrary();
      if (imported > 0 && failed > 0) {
        notify(t('已导入 {imported} 个项目，{failed} 个文件无法导入', { imported, failed }));
      } else if (imported > 0) {
        notify(t('已导入 {imported} 个项目', { imported }));
      } else if (failed > 0) {
        notify(t('无法导入所选文件'), 'error');
      }
      if (imported > 0 && activeFileRef.current && first) {
        await loadDesktopProject(first);
      }
    } catch (error) {
      desktopFailure('导入失败：{message}', error);
    }
  }, [desktop, desktopFailure, flushDesktopSave, loadDesktopProject, notify, refreshLibrary, t]);

  const createDesktopProject = useCallback(
    async (kind: 'blank' | 'sample') => {
      if (!desktop) return;
      try {
        if (activeFileRef.current) {
          await flushDesktopSave();
        }
        const project = kind === 'sample' ? makeSampleProject() : makeBlankProject();
        const desired = kind === 'sample' ? '关卡节奏示例' : '未命名关卡';
        const result = await desktop.saveNewProject(project, desired);
        await refreshLibrary();
        await loadDesktopProject(result.fileName, { quiet: true });
        notify(
          t(kind === 'sample' ? '已新建示例项目「{name}」' : '已新建空白项目「{name}」', {
            name: result.item.title,
          }),
        );
      } catch (error) {
        desktopFailure('新建失败：{message}', error);
      }
    },
    [desktop, desktopFailure, flushDesktopSave, loadDesktopProject, notify, refreshLibrary, t],
  );

  const applyDesktopDirectory = useCallback(
    async (directory: string) => {
      if (!desktop) return;
      try {
        const state = await desktop.setWorkingDirectory(directory);
        setWorkingDirectory(state.workingDirectory);
        setDefaultWorkingDirectory(state.defaultWorkingDirectory);
        setViewMode(state.viewMode);
        cancelPendingDesktopSave();
        activeFileRef.current = null;
        setActiveFileName(null);
        setDesktopRoute('library');
        await refreshLibrary();
        notify(t('已切换工作目录：{path}', { path: state.workingDirectory ?? directory }));
        const launch = await desktop.getLaunchFile();
        if (launch) await handleExternalFile(launch);
      } catch (error) {
        desktopFailure('设置工作目录失败：{message}', error);
      }
    },
    [cancelPendingDesktopSave, desktop, desktopFailure, handleExternalFile, notify, refreshLibrary, t],
  );

  const pickDesktopDirectory = useCallback(async () => {
    if (!desktop) return;
    try {
      const picked = await desktop.pickWorkingDirectory();
      if (picked) await applyDesktopDirectory(picked);
    } catch (error) {
      desktopFailure('设置工作目录失败：{message}', error);
    }
  }, [applyDesktopDirectory, desktop, desktopFailure, t]);

  const goBackToLibrary = useCallback(async () => {
    if (!desktop) return;
    try {
      await flushDesktopSave();
    } catch (error) {
      setSaveState('error');
      desktopFailure('保存失败：{message}', error);
      return;
    }
    cancelPendingDesktopSave();
    activeFileRef.current = null;
    setActiveFileName(null);
    sessionRef.current = null;
    select(null);
    setExportOpen(false);
    setGuideOpen(false);
    setSaveAsOpen(false);
    setDesktopRoute('library');
    await refreshLibrary();
  }, [cancelPendingDesktopSave, desktop, desktopFailure, flushDesktopSave, refreshLibrary, select, t]);

  const renameDesktopProject = useCallback(
    async (fileName: string, newTitle: string): Promise<boolean> => {
      if (!desktop) return false;
      try {
        await desktop.renameProject(fileName, newTitle);
        if (activeFileRef.current === fileName) setPresent((current) => ({ ...current, title: newTitle }));
        await refreshLibrary();
        notify(t('已重命名为「{name}」', { name: newTitle }));
        return true;
      } catch (error) {
        desktopFailure('重命名失败：{message}', error);
        return false;
      }
    },
    [desktop, desktopFailure, notify, refreshLibrary, t],
  );

  const moveDesktopToTrash = useCallback(
    async (fileName: string): Promise<boolean> => {
      if (!desktop) return false;
      try {
        const item = libraryItems.find((project) => project.fileName === fileName);
        await desktop.moveToTrash(fileName);
        await refreshLibrary();
        notify(t('已将「{name}」移到回收站', { name: item?.title ?? fileName }));
        return true;
      } catch (error) {
        desktopFailure('移入回收站失败：{message}', error);
        return false;
      }
    },
    [desktop, desktopFailure, libraryItems, notify, refreshLibrary, t],
  );

  const restoreDesktopItem = useCallback(
    async (trashId: string): Promise<boolean> => {
      if (!desktop) return false;
      try {
        const restored = await desktop.restoreFromTrash(trashId);
        await refreshLibrary();
        notify(t('已恢复「{name}」', { name: restored.title }));
        return true;
      } catch (error) {
        desktopFailure('恢复失败：{message}', error);
        return false;
      }
    },
    [desktop, desktopFailure, notify, refreshLibrary, t],
  );

  const deleteDesktopItem = useCallback(
    async (trashId: string): Promise<boolean> => {
      if (!desktop) return false;
      try {
        await desktop.deletePermanently(trashId);
        await refreshLibrary();
        notify(t('已永久删除'));
        return true;
      } catch (error) {
        desktopFailure('删除失败：{message}', error);
        return false;
      }
    },
    [desktop, desktopFailure, notify, refreshLibrary, t],
  );

  const emptyDesktopTrash = useCallback(async (): Promise<boolean> => {
    if (!desktop) return false;
    try {
      await desktop.emptyTrash();
      await refreshLibrary();
      notify(t('回收站已清空'));
      return true;
    } catch (error) {
      desktopFailure('清空回收站失败：{message}', error);
      return false;
    }
  }, [desktop, desktopFailure, notify, refreshLibrary, t]);

  const changeLibraryViewMode = useCallback(
    async (mode: LibraryViewMode) => {
      if (!desktop || mode === viewMode) return;
      try {
        const next = await desktop.setViewMode(mode);
        setViewMode(next);
      } catch (error) {
        desktopFailure('切换视图失败：{message}', error);
      }
    },
    [desktop, desktopFailure, viewMode, t],
  );

  const openDesktopFolder = useCallback(async () => {
    if (!desktop) return;
    try {
      await desktop.openWorkingDirectory();
    } catch (error) {
      desktopFailure('打开文件夹失败：{message}', error);
    }
  }, [desktop, desktopFailure, t]);

  const saveProjectAction = useCallback(() => {
    if (desktop) void saveDesktopNow();
    else saveJson();
  }, [desktop, saveDesktopNow, saveJson]);

  const openProjectAction = useCallback(() => {
    if (desktop) void importDesktopFiles();
    else fileInputRef.current?.click();
  }, [desktop, importDesktopFiles]);

  // Desktop boot: restore the working directory and project library, and accept files from the OS.
  useEffect(() => {
    if (!desktop || desktopInitializedRef.current) return;
    desktopInitializedRef.current = true;
    const off = desktop.onExternalFile((file) => {
      void handleExternalFileRef.current(file);
    });
    let cancelled = false;
    const boot = async () => {
      try {
        const state = await desktop.getState();
        if (cancelled) return;
        setDefaultWorkingDirectory(state.defaultWorkingDirectory);
        setViewMode(state.viewMode);
        setWorkingDirectory(state.workingDirectory);
        if (!state.hasWorkingDirectory) {
          setDesktopRoute('onboarding');
          return;
        }
        setLibraryLoading(true);
        try {
          const [projects, trash] = await Promise.all([desktop.listProjects(), desktop.listTrash()]);
          if (!cancelled) {
            setLibraryItems(projects);
            setTrashItems(trash);
          }
        } finally {
          if (!cancelled) setLibraryLoading(false);
        }
        if (cancelled) return;
        setDesktopRoute('library');
        const launch = await desktop.getLaunchFile();
        if (launch && !cancelled) await handleExternalFileRef.current(launch);
      } catch (error) {
        if (!cancelled) {
          notify(t('读取本地项目库失败：{message}', { message: desktopErrorMessage(error) }), 'error');
          setDesktopRoute('onboarding');
        }
      }
    };
    void boot();
    const flushBeforeUnload = () => {
      const pending = pendingSaveRef.current;
      if (!pending) return;
      pendingSaveRef.current = null;
      try {
        if (desktop.saveProjectSync) {
          desktop.saveProjectSync(pending.fileName, pending.project);
        } else {
          void desktop.saveProject(pending.fileName, pending.project);
        }
      } catch {
        // The window is unloading; nothing else can report this failure safely.
      }
    };
    window.addEventListener('beforeunload', flushBeforeUnload);
    return () => {
      cancelled = true;
      off();
      window.removeEventListener('beforeunload', flushBeforeUnload);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desktop]);

  const deleteSelected = useCallback(() => {
    const sel = selectionRef.current;
    if (!sel) return;
    const project = historyRef.current.present;
    if (sel.type === 'beat') {
      const index = project.beats.findIndex((beat) => beat.id === sel.id);
      if (index < 0) return;
      if (project.beats[index].locked) {
        notify(t('该区间已锁定，请先解锁后再删除'), 'error');
        return;
      }
      const result = deleteBeat(project, sel.id);
      if (!result) return;
      applyImmediate(() => result.project);
      select({ type: 'beat', id: result.survivorId });
      return;
    }
    if (sel.type === 'env') {
      const result = deleteEnv(project, sel.id);
      if (!result) return;
      applyImmediate(() => result.project);
      select({ type: 'env', id: result.survivorId });
      return;
    }
    const point = project.tension.points.find((item) => item.id === sel.id);
    if (!point) return;
    if (isPointLocked(project, point)) {
      notify(t('该控制点所属区间已锁定，请先解锁后再删除'), 'error');
      return;
    }
    const next = removeTensionPoint(project, sel.id);
    if (next === project) return;
    applyImmediate(() => next);
    select(null);
  }, [applyImmediate, notify, select, t]);

  const splitSelected = useCallback(() => {
    const sel = selectionRef.current;
    if (!sel) return;
    const project = historyRef.current.present;
    if (sel.type === 'beat') {
      const beat = project.beats.find((item) => item.id === sel.id);
      if (!beat) return;
      if (beat.locked) {
        notify(t('该区间已锁定，请先解锁后再拆分'), 'error');
        return;
      }
      const result = splitBeat(project, sel.id, Math.round((beat.startMs + beat.endMs) / 2));
      if (!result) {
        notify(
          beat.kind === 'undecided'
            ? t('区间太短，无法在中点拆分（每段至少 1 毫秒）')
            : t('区间太短，无法在中点拆分（每段至少 0.25 秒）'),
          'error',
        );
        return;
      }
      applyImmediate(() => result.project);
      select({ type: 'beat', id: result.newBeatId });
      return;
    }
    if (sel.type === 'env') {
      const env = project.environments.find((item) => item.id === sel.id);
      if (!env) return;
      const result = splitEnv(project, sel.id, Math.round((env.startMs + env.endMs) / 2));
      if (!result) {
        notify(t('环境段太短，无法在中点拆分（每段至少 0.25 秒）'), 'error');
        return;
      }
      applyImmediate(() => result.project);
      select({ type: 'env', id: result.newEnvId });
    }
  }, [applyImmediate, notify, select, t]);

  // Global shortcuts. Inputs, textareas, selects and contenteditable fields keep their own keys.
  useEffect(() => {
    function isEditableTarget(target: EventTarget | null): boolean {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    }

    function onKeyDown(event: KeyboardEvent) {
      if (exportOpen || saveAsOpen || enemyDeleteDialogOpen) return;
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (mod && !event.altKey) {
        if (key === '=' || key === '+') {
          event.preventDefault();
          stepUiScale(1);
          return;
        }
        if (key === '-' || key === '_') {
          event.preventDefault();
          stepUiScale(-1);
          return;
        }
        if (key === '0') {
          event.preventDefault();
          changeUiScale(DEFAULT_UI_SCALE);
          return;
        }
      }
      if (event.key === 'F1') {
        event.preventDefault();
        setGuideOpen(true);
        return;
      }
      if (guideOpen) return;
      if (isEditableTarget(event.target)) return;
      if (mod && key === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && key === 'y') {
        event.preventDefault();
        redo();
        return;
      }
      if (mod && key === 's') {
        event.preventDefault();
        saveProjectAction();
        return;
      }
      if (mod && key === 'o') {
        event.preventDefault();
        openProjectAction();
        return;
      }
      if (mod || event.altKey) return;
      if (sessionRef.current) return;
      if (key === 'delete' || key === 'backspace') {
        if (selectionRef.current) {
          event.preventDefault();
          deleteSelected();
        }
        return;
      }
      if (key === 's') {
        if (selectionRef.current) {
          event.preventDefault();
          splitSelected();
        }
        return;
      }
      if (key === 'escape') {
        select(null);
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    changeUiScale,
    deleteSelected,
    enemyDeleteDialogOpen,
    exportOpen,
    guideOpen,
    openProjectAction,
    redo,
    saveAsOpen,
    saveProjectAction,
    select,
    splitSelected,
    stepUiScale,
    undo,
  ]);

  const history = historyRef.current;
  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;
  const saveLabel =
    saveState === 'saved' ? t('已自动保存') : saveState === 'saving' ? t('保存中…') : t('自动保存失败');
  const selectionText = describeSelection(present, selection, language);
  const toastNode = toast ? (
    <div
      key={toast.id}
      className={`toast toast-${toast.kind}`}
      role={toast.kind === 'error' ? 'alert' : 'status'}
    >
      {toast.message}
    </div>
  ) : null;

  if (desktop && desktopRoute !== 'editor') {
    if (desktopRoute === 'boot') {
      return (
        <div className="app-shell library-shell library-boot-shell">
          <div className="library-boot" role="status">
            {t('正在载入本地项目库…')}
          </div>
        </div>
      );
    }
    return (
      <ProjectLibrary
        onboarding={desktopRoute === 'onboarding'}
        t={t}
        language={language}
        uiScale={uiScale}
        onUiScaleChange={changeUiScale}
        theme={theme}
        onToggleTheme={toggleTheme}
        onToggleLanguage={toggleLanguage}
        workingDirectory={workingDirectory}
        defaultWorkingDirectory={defaultWorkingDirectory}
        items={libraryItems}
        trashItems={trashItems}
        viewMode={viewMode}
        loading={libraryLoading}
        toast={toastNode}
        onUseDefaultDirectory={() => void applyDesktopDirectory(defaultWorkingDirectory)}
        onPickDirectory={pickDesktopDirectory}
        onOpenFolder={openDesktopFolder}
        onOpen={async (fileName) => {
          await loadDesktopProject(fileName);
        }}
        onNewBlank={() => createDesktopProject('blank')}
        onNewSample={() => createDesktopProject('sample')}
        onImport={importDesktopFiles}
        onSetViewMode={changeLibraryViewMode}
        onRename={renameDesktopProject}
        onMoveToTrash={moveDesktopToTrash}
        onRestore={restoreDesktopItem}
        onDeletePermanently={deleteDesktopItem}
        onEmptyTrash={emptyDesktopTrash}
      />
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar app-topbar">
        <div className="menu-bar">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none">
                <path
                  d="M3 18c3 0 3.5-7 7-7s3.5 4 6-2 2-6 5-6"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <circle cx="10" cy="11" r="1.8" fill="currentColor" />
              </svg>
            </span>
            <div className="brand-text">
              <strong>{t('节奏图编辑器')}</strong>
              <span>Pacing Chart Studio</span>
            </div>
          </div>

          <nav className="menubar-menus" aria-label={t('主菜单')}>
            <AppMenu label={t('文件')} ariaLabel={t('文件菜单')}>
              {desktop ? (
                <>
                  <MenuItem label={t('返回项目库')} onClick={() => void goBackToLibrary()} />
                  <div className="menu-sep" />
                </>
              ) : null}
              <MenuItem
                label={t('新建空白关卡')}
                onClick={() => {
                  if (desktop) void createDesktopProject('blank');
                  else replaceProject(makeBlankProject(), t('已新建空白关卡'));
                }}
              />
              <MenuItem
                label={t('载入示例关卡')}
                onClick={() => {
                  if (desktop) void createDesktopProject('sample');
                  else replaceProject(makeSampleProject(), t('已载入示例关卡'));
                }}
              />
              <div className="menu-sep" />
              {desktop ? (
                <>
                  <MenuItem
                    label={t('导入项目文件…')}
                    shortcut="Ctrl+O"
                    onClick={() => void importDesktopFiles()}
                  />
                  <MenuItem label={t('保存项目')} shortcut="Ctrl+S" onClick={() => void saveDesktopNow()} />
                  <MenuItem label={t('另存为…')} onClick={() => setSaveAsOpen(true)} />
                </>
              ) : (
                <>
                  <MenuItem
                    label={t('打开 JSON…')}
                    shortcut="Ctrl+O"
                    onClick={() => fileInputRef.current?.click()}
                  />
                  <MenuItem label={t('保存 JSON')} shortcut="Ctrl+S" onClick={saveJson} />
                </>
              )}
              <div className="menu-sep" />
              <MenuItem label={t('导出图表…')} onClick={() => setExportOpen(true)} />
            </AppMenu>
            <AppMenu label={t('视图')} ariaLabel={t('视图菜单')}>
              <MenuItem
                label={t('放大画布')}
                onClick={() => applyZoom(zoomRef.current + ZOOM_STEP)}
                disabled={zoomLocked || zoom >= ZOOM_MAX}
              />
              <MenuItem
                label={t('缩小画布')}
                onClick={() => applyZoom(zoomRef.current - ZOOM_STEP)}
                disabled={zoomLocked || zoom <= ZOOM_MIN}
              />
              <MenuItem label={t('重置为 100%')} onClick={() => applyZoom(100)} disabled={zoomLocked} />
              <div className="menu-sep" />
              <MenuItem
                label={t('放大界面')}
                shortcut="Ctrl+="
                onClick={() => stepUiScale(1)}
                disabled={nextUiScale(uiScale, 1) === uiScale}
              />
              <MenuItem
                label={t('缩小界面')}
                shortcut="Ctrl+-"
                onClick={() => stepUiScale(-1)}
                disabled={nextUiScale(uiScale, -1) === uiScale}
              />
              <MenuItem
                label={t('重置界面为 100%')}
                shortcut="Ctrl+0"
                onClick={() => changeUiScale(DEFAULT_UI_SCALE)}
                disabled={uiScale === DEFAULT_UI_SCALE}
              />
              <div className="menu-sep" />
              <MenuItem
                label={theme === 'light' ? t('切换深色主题') : t('切换浅色主题')}
                onClick={toggleTheme}
              />
              <div className="menu-sep" />
              <MenuItem label={t('操作指南…')} shortcut="F1" onClick={() => setGuideOpen(true)} />
            </AppMenu>
          </nav>

          <div className="doc-summary">
            <span className="doc-title" title={present.title || t('未命名关卡')}>
              {present.title || t('未命名关卡')}
            </span>
            <span
              className={`save-state save-${saveState}`}
              title={desktop ? t('编辑内容自动保存到工作目录') : t('编辑内容自动保存在当前浏览器中')}
            >
              <i aria-hidden="true" />
              {saveLabel}
            </span>
          </div>
        </div>

        <div className="toolbar topbar-actions" role="toolbar" aria-label={t('主工具栏')}>
          <div className="toolbar-group">
            {desktop ? (
              <>
                <button
                  type="button"
                  className="btn btn-ghost btn-toolbar library-back-btn"
                  onClick={() => void goBackToLibrary()}
                  aria-label={t('返回项目库')}
                  title={t('返回项目库（自动保存当前项目）')}
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
                    <path
                      d="M14.5 5 7.5 12l7 7M8 12h12"
                      stroke="currentColor"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span>{t('项目库')}</span>
                </button>
                <span className="topbar-divider" aria-hidden="true" />
              </>
            ) : null}
            <button
              type="button"
              className="btn btn-icon btn-toolbar"
              onClick={undo}
              disabled={!canUndo}
              aria-label={t('撤销')}
              title={t('撤销 (Ctrl+Z)')}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                <path
                  d="M9 14 4.5 9.5 9 5M4.5 9.5h9.2a5.3 5.3 0 0 1 0 10.6H10"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <button
              type="button"
              className="btn btn-icon btn-toolbar"
              onClick={redo}
              disabled={!canRedo}
              aria-label={t('重做')}
              title={t('重做 (Ctrl+Shift+Z / Ctrl+Y)')}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                <path
                  d="m15 14 4.5-4.5L15 5m4.5 4.5h-9.2a5.3 5.3 0 0 0 0 10.6H14"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>

            <span className="topbar-divider" aria-hidden="true" />

            <button
              type="button"
              className="btn btn-ghost btn-toolbar"
              onClick={() => {
                if (desktop) void createDesktopProject('sample');
                else replaceProject(makeSampleProject(), t('已载入示例关卡'));
              }}
              title={t('载入参考图同款的 13 BEAT 示例')}
            >
              {t('示例')}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-toolbar"
              onClick={() => {
                if (desktop) void createDesktopProject('blank');
                else replaceProject(makeBlankProject(), t('已新建空白关卡'));
              }}
              title={t('新建空白关卡（可撤销）')}
            >
              {t('空白')}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-toolbar"
              onClick={openProjectAction}
              title={desktop ? t('导入 .pchart 或旧版 JSON 文件 (Ctrl+O)') : t('打开 JSON 工程文件 (Ctrl+O)')}
            >
              {t('打开')}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-toolbar"
              onClick={saveProjectAction}
              title={desktop ? t('保存项目 (Ctrl+S)') : t('保存 JSON 工程文件 (Ctrl+S)')}
            >
              {t('保存')}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-toolbar"
              onClick={() => setExportOpen(true)}
              title={t('导出 SVG 或 PNG')}
            >
              {t('导出…')}
            </button>
          </div>

          <div className="toolbar-spacer" />
          <span className="toolbar-hint">
            {snapLocked ? t('拖动 · Shift+拖动 · 吸附已锁定') : t('拖动 · Shift+拖动 · Alt 临时吸附')}
          </span>
          <UiScaleControl t={t} uiScale={uiScale} onChange={changeUiScale} />
          <button
            type="button"
            className="btn btn-ghost btn-toolbar language-toggle"
            onClick={toggleLanguage}
            aria-label={t('切换界面语言为 {language}', { language: language === 'zh' ? 'English' : '中文' })}
            title={t('切换界面语言为 {language}', { language: language === 'zh' ? 'English' : '中文' })}
          >
            <span>{t('中文')} / {t('English')}</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-toolbar theme-toggle"
            onClick={toggleTheme}
            aria-label={
              theme === 'light'
                ? t('当前浅色主题，切换到深色主题')
                : t('当前深色主题，切换到浅色主题')
            }
            title={theme === 'light' ? t('切换到深色主题') : t('切换到浅色主题')}
          >
            <ThemeIcon theme={theme} />
            <span>{theme === 'light' ? t('浅色') : t('深色')}</span>
          </button>
        </div>

        <input
          ref={fileInputRef}
          className="visually-hidden"
          type="file"
          accept=".pchart,.json,application/json"
          onChange={(event) => void handleFileChange(event)}
          aria-hidden="true"
          tabIndex={-1}
        />
      </header>

      <main
        className="workspace"
        ref={workspaceRef}
        style={
          {
            '--outliner-width': `${panelWidths.left}px`,
            '--inspector-width': `${panelWidths.right}px`,
          } as CSSProperties
        }
      >
        <Outliner project={present} selection={selection} onSelect={select} language={language} />

        <div
          className="workspace-splitter"
          role="separator"
          aria-orientation="vertical"
          aria-label={t('调整关卡大纲宽度')}
          title={t('拖动调整宽度，双击重置')}
          tabIndex={0}
          data-splitter="left"
          onPointerDown={(event) => startPanelResize(event, 'left')}
          onPointerMove={movePanelResize}
          onPointerUp={endPanelResize}
          onPointerCancel={endPanelResize}
          onDoubleClick={resetPanelWidths}
          onKeyDown={(event) => onPanelSplitterKey(event, 'left')}
        />

        <section className="stage" aria-label={t('图表编辑区')}>
          <div className="stage-bar">
            <span className="stage-title">{t('视口')}</span>
            <span className="stage-crumb" aria-live="polite">
              {selectionText || t('点击分段、环境带或圆点进行编辑')}
            </span>
            <div className="zoom-group" role="group" aria-label={t('画布缩放')}>
              <button
                type="button"
                className="zoom-btn"
                onClick={() => applyZoom(zoomRef.current - ZOOM_STEP)}
                disabled={zoomLocked || zoom <= ZOOM_MIN}
                aria-label={t('缩小画布')}
                title={t('缩小画布')}
              >
                −
              </button>
              <button
                type="button"
                className="zoom-value"
                onClick={() => applyZoom(100)}
                disabled={zoomLocked}
                title={t('重置为适应宽度（100%）')}
              >
                {zoom}%
              </button>
              <button
                type="button"
                className="zoom-btn"
                onClick={() => applyZoom(zoomRef.current + ZOOM_STEP)}
                disabled={zoomLocked || zoom >= ZOOM_MAX}
                aria-label={t('放大画布')}
                title={t('放大画布')}
              >
                +
              </button>
              <button
                type="button"
                className="zoom-lock-btn"
                aria-pressed={zoomLocked}
                aria-label={t('锁定缩放')}
                title={
                  zoomLocked
                    ? t('缩放已锁定：滚轮、双指、按钮与菜单均不会改变缩放')
                    : t('缩放未锁定：可滚轮、双指或按钮缩放画布')
                }
                onClick={toggleZoomLocked}
              >
                <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3.5" y="7" width="9" height="6.5" rx="1.3" />
                  {zoomLocked ? (
                    <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
                  ) : (
                    <path d="M5.5 7V5.2a2.5 2.5 0 0 1 4.7-1.2" />
                  )}
                </svg>
              </button>
            </div>
          </div>

          <ViewportToolbar
            project={present}
            edit={edit}
            onEdit={applyImmediate}
            snapLocked={snapLocked}
            onToggleSnapLocked={toggleSnapLocked}
          />

          <div className="canvas-scroll" ref={scrollRef}>
            <div className="canvas-zoom" style={{ width: `${zoom}%` }}>
              <div className="canvas-card">
                <ChartEditor
                  project={present}
                  selection={selection}
                  onSelect={select}
                  onEdit={applyImmediate}
                  edit={edit}
                  notify={notify}
                  onPickEnemy={revealEnemyPreset}
                  tone={theme}
                  language={language}
                  snapLocked={snapLocked}
                />
              </div>
            </div>
          </div>
          <EnemyDock
            project={present}
            selection={selection}
            onEdit={applyImmediate}
            notify={notify}
            onConfirmDialogOpenChange={setEnemyDeleteDialogOpen}
            presetReveal={presetReveal}
          />
        </section>

        <div
          className="workspace-splitter"
          role="separator"
          aria-orientation="vertical"
          aria-label={t('调整属性面板宽度')}
          title={t('拖动调整宽度，双击重置')}
          tabIndex={0}
          data-splitter="right"
          onPointerDown={(event) => startPanelResize(event, 'right')}
          onPointerMove={movePanelResize}
          onPointerUp={endPanelResize}
          onPointerCancel={endPanelResize}
          onDoubleClick={resetPanelWidths}
          onKeyDown={(event) => onPanelSplitterKey(event, 'right')}
        />

        <Inspector
          project={present}
          selection={selection}
          edit={edit}
          onEdit={applyImmediate}
          onSelect={select}
          notify={notify}
          language={language}
        />
      </main>

      <footer className="statusbar" aria-label={t('状态栏')}>
        <div className="statusbar-group">
          <span className="status-pill">{t('就绪')}</span>
          <span>{present.beats.length} Beat</span>
          <span className="status-sep" aria-hidden="true" />
          <span>{present.environments.length} {t('环境带')}</span>
          <span className="status-sep" aria-hidden="true" />
          <span>{present.tension.points.length} {t('控制点')}</span>
          <span className="status-sep" aria-hidden="true" />
          <span>{t('总时长 {time}', { time: formatTime(present.durationMs) })}</span>
        </div>
        <div className="statusbar-group statusbar-right">
          <span>{t('缩放 {percent}%', { percent: zoom })}</span>
          <span className="status-sep" aria-hidden="true" />
          <span className={`save-state save-${saveState}`}>
            <i aria-hidden="true" />
            {saveLabel}
          </span>
          <span className="status-sep" aria-hidden="true" />
          <span>{theme === 'light' ? t('浅色主题') : t('深色主题')}</span>
        </div>
      </footer>

      {toastNode}

      {exportOpen ? (
        <ExportDialog
          project={present}
          onClose={() => setExportOpen(false)}
          notify={notify}
          language={language}
        />
      ) : null}

      {guideOpen ? <ShortcutGuide onClose={() => setGuideOpen(false)} language={language} /> : null}

      {desktop && saveAsOpen ? (
        <SaveAsDialog
          t={t}
          initialName={present.title || '未命名关卡'}
          workingDirectory={workingDirectory}
          onCancel={() => setSaveAsOpen(false)}
          onConfirm={(name) => saveDesktopProjectAs(name)}
        />
      ) : null}
    </div>
  );
}
