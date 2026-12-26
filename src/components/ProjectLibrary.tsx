import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  DesktopProjectSummary,
  DesktopTrashItem,
  LibraryViewMode,
} from '../desktop/api';
import { formatTime } from '../format';
import type { Language, Translate } from '../i18n';
import type { Theme } from '../theme';
import type { UiScale } from '../uiScale';
import { UiScaleControl } from './UiScaleControl';

interface ProjectLibraryProps {
  onboarding: boolean;
  t: Translate;
  language: Language;
  theme: Theme;
  uiScale: UiScale;
  onUiScaleChange: (scale: UiScale) => void;
  onToggleTheme: () => void;
  onToggleLanguage: () => void;
  workingDirectory: string | null;
  defaultWorkingDirectory: string;
  items: DesktopProjectSummary[];
  trashItems: DesktopTrashItem[];
  viewMode: LibraryViewMode;
  loading: boolean;
  toast?: ReactNode;
  onUseDefaultDirectory: () => void | Promise<void>;
  onPickDirectory: () => void | Promise<void>;
  onOpenFolder: () => void | Promise<void>;
  onOpen: (fileName: string) => void | Promise<void>;
  onNewBlank: () => void | Promise<void>;
  onNewSample: () => void | Promise<void>;
  onImport: () => void | Promise<void>;
  onSetViewMode: (mode: LibraryViewMode) => void | Promise<void>;
  onRename: (fileName: string, newTitle: string) => Promise<boolean>;
  onMoveToTrash: (fileName: string) => Promise<boolean>;
  onRestore: (trashId: string) => Promise<boolean>;
  onDeletePermanently: (trashId: string) => Promise<boolean>;
  onEmptyTrash: () => Promise<boolean>;
}

type SortKey = 'updated' | 'name' | 'duration';
type LibraryTab = 'projects' | 'trash';

type DialogState =
  | { kind: 'rename'; fileName: string; value: string; title: string }
  | { kind: 'trash'; fileName: string; title: string }
  | { kind: 'delete'; item: DesktopTrashItem }
  | { kind: 'empty' }
  | null;

function ThemeGlyph({ theme }: { theme: Theme }) {
  if (theme === 'dark') {
    return (
      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true">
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
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true">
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

function BrandMark() {
  return (
    <div className="brand library-brand">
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
        <strong>Pacing Chart Studio</strong>
        <span>{'PROJECT LIBRARY'}</span>
      </div>
    </div>
  );
}

function formatDate(ms: number, language: Language): string {
  try {
    return new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : 'en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

function MiniPreview({ item }: { item: DesktopProjectSummary }) {
  const duration = Math.max(1, item.durationMs);
  const points = item.points
    .slice()
    .sort((left, right) => left.t - right.t)
    .map((point) => {
      const x = (point.t / duration) * 200;
      const y = 92 - (Math.max(0, Math.min(10, point.v)) / 10) * 78;
      return [Number.isFinite(x) ? x : 0, Number.isFinite(y) ? y : 92] as const;
    });
  const polyline = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  return (
    <svg
      className="project-thumb"
      viewBox="0 0 200 100"
      preserveAspectRatio="none"
      role="img"
      aria-label={item.title}
    >
      <rect x="0" y="0" width="200" height="100" fill="#08141a" />
      {[20, 40, 60, 80].map((y) => (
        <line key={y} x1="0" y1={y} x2="200" y2={y} stroke="rgba(157, 195, 194, 0.14)" strokeWidth="0.6" />
      ))}
      {[40, 80, 120, 160].map((x) => (
        <line key={x} x1={x} y1="0" x2={x} y2="100" stroke="rgba(157, 195, 194, 0.12)" strokeWidth="0.6" />
      ))}
      {item.beats.map((beat, index) => {
        const x = (beat.startMs / duration) * 200;
        const width = Math.max(0.8, ((beat.endMs - beat.startMs) / duration) * 200);
        const fill =
          beat.kind === 'combat'
            ? 'rgba(255, 138, 52, 0.26)'
            : beat.kind === 'undecided'
              ? 'rgba(120, 146, 149, 0.14)'
              : 'rgba(77, 122, 128, 0.16)';
        return <rect key={index} x={x} y="8" width={width} height="84" fill={fill} />;
      })}
      {points.length >= 2 ? (
        <polyline
          points={polyline}
          fill="none"
          stroke="#ff9b3d"
          strokeWidth="1.8"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ) : (
        <line x1="6" y1="82" x2="194" y2="30" stroke="#ff9b3d" strokeWidth="1.4" strokeDasharray="4 4" />
      )}
      <rect x="0.6" y="0.6" width="198.8" height="98.8" fill="none" stroke="rgba(255,155,63,0.35)" strokeWidth="0.8" />
    </svg>
  );
}

function ProjectCard({
  t,
  language,
  item,
  busy,
  tab,
  onOpen,
  onRename,
  onMoveToTrash,
  onRestore,
  onDelete,
}: {
  t: Translate;
  language: Language;
  item: DesktopProjectSummary | DesktopTrashItem;
  busy: boolean;
  tab: LibraryTab;
  onOpen: (fileName: string) => void | Promise<void>;
  onRename: (item: DesktopProjectSummary) => void;
  onMoveToTrash: (item: DesktopProjectSummary) => void;
  onRestore: (item: DesktopTrashItem) => void;
  onDelete: (item: DesktopTrashItem) => void;
}) {
  const trashItem = tab === 'trash' ? (item as DesktopTrashItem) : null;
  const projectItem = tab === 'projects' ? (item as DesktopProjectSummary) : null;
  return (
    <article
      className={`project-card${item.valid ? '' : ' is-invalid'}`}
      data-file-name={trashItem ? trashItem.originalName : projectItem?.fileName ?? ''}
      onDoubleClick={() => {
        if (projectItem && item.valid && !busy) void onOpen(projectItem.fileName);
      }}
    >
      <button
        type="button"
        className="project-open"
        onClick={() => {
          if (projectItem && item.valid) void onOpen(projectItem.fileName);
        }}
        disabled={busy || (tab === 'projects' && !item.valid)}
        aria-label={t('打开项目「{name}」', { name: item.title })}
      >
        <MiniPreview item={item as DesktopProjectSummary} />
        {!item.valid ? <span className="project-badge">{t('文件已损坏')}</span> : null}
      </button>
      <div className="project-card-body">
        <div className="project-title-row">
          <h3 title={item.title}>{item.title}</h3>
          {item.valid ? <span className="project-dot" aria-hidden="true" /> : null}
        </div>
        <p className="project-meta">
          {item.valid
            ? t('{beats} Beat · {envs} 环境带 · {points} 控制点 · {duration}', {
                beats: item.beatCount,
                envs: item.environmentCount,
                points: item.pointCount,
                duration: formatTime(item.durationMs),
              })
            : t('无法读取项目文件')}
        </p>
        <p className="project-date">
          {trashItem
            ? t('删除于 {date}', { date: formatDate(trashItem.trashedAt, language) })
            : t('上次修改 {date}', { date: formatDate(item.updatedAt, language) })}
        </p>
      </div>
      <div className="project-card-actions">
        {projectItem ? (
          <>
            <button
              type="button"
              className="btn btn-secondary library-mini-btn"
              disabled={busy || !item.valid}
              onClick={() => void onOpen(projectItem.fileName)}
            >
              {t('打开')}
            </button>
            <button
              type="button"
              className="btn btn-ghost library-mini-btn"
              disabled={busy || !item.valid}
              onClick={() => onRename(projectItem)}
              aria-label={t('重命名项目「{name}」', { name: item.title })}
            >
              {t('重命名')}
            </button>
            <button
              type="button"
              className="btn btn-ghost library-mini-btn danger-text"
              disabled={busy}
              onClick={() => onMoveToTrash(projectItem)}
              aria-label={t('将项目「{name}」移到回收站', { name: item.title })}
            >
              {t('删除')}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn btn-secondary library-mini-btn"
              disabled={busy || !item.valid}
              onClick={() => void onRestore(trashItem as DesktopTrashItem)}
              aria-label={t('恢复项目「{name}」', { name: item.title })}
            >
              {t('恢复')}
            </button>
            <button
              type="button"
              className="btn btn-ghost library-mini-btn danger-text"
              disabled={busy}
              onClick={() => onDelete(trashItem as DesktopTrashItem)}
              aria-label={t('永久删除项目「{name}」', { name: item.title })}
            >
              {t('永久删除')}
            </button>
          </>
        )}
      </div>
    </article>
  );
}

export function ProjectLibrary(props: ProjectLibraryProps) {
  const {
    onboarding,
    t,
    language,
    theme,
    uiScale,
    onUiScaleChange,
    onToggleTheme,
    onToggleLanguage,
    workingDirectory,
    defaultWorkingDirectory,
    items,
    trashItems,
    viewMode,
    loading,
    toast,
    onUseDefaultDirectory,
    onPickDirectory,
    onOpenFolder,
    onOpen,
    onNewBlank,
    onNewSample,
    onImport,
    onSetViewMode,
    onRename,
    onMoveToTrash,
    onRestore,
    onDeletePermanently,
    onEmptyTrash,
  } = props;

  const [tab, setTab] = useState<LibraryTab>('projects');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortKey>('updated');
  const [dialog, setDialog] = useState<DialogState>(null);
  const [dialogValue, setDialogValue] = useState('');
  const [busy, setBusy] = useState(false);
  const dialogInputRef = useRef<HTMLInputElement>(null);
  const dialogConfirmRef = useRef<HTMLButtonElement>(null);

  const visibleProjects = useMemo(() => {
    const query = search.trim().toLowerCase();
    const list = items.filter((item) => {
      if (!query) return true;
      return (
        item.title.toLowerCase().includes(query) ||
        item.fileName.toLowerCase().includes(query)
      );
    });
    return list.slice().sort((left, right) => {
      if (sort === 'name') return left.title.localeCompare(right.title, language === 'zh' ? 'zh-CN' : 'en');
      if (sort === 'duration') return right.durationMs - left.durationMs;
      return right.updatedAt - left.updatedAt;
    });
  }, [items, language, search, sort]);

  const visibleTrash = useMemo(() => {
    const query = search.trim().toLowerCase();
    return trashItems.filter(
      (item) =>
        !query ||
        item.title.toLowerCase().includes(query) ||
        item.originalName.toLowerCase().includes(query),
    );
  }, [search, trashItems]);

  useEffect(() => {
    if (!dialog) return;
    if (dialog.kind === 'rename') {
      setDialogValue(dialog.value);
      window.setTimeout(() => {
        dialogInputRef.current?.focus();
        dialogInputRef.current?.select();
      }, 0);
    } else {
      window.setTimeout(() => dialogConfirmRef.current?.focus(), 0);
    }
  }, [dialog]);

  useEffect(() => {
    if (!dialog) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (!busy) setDialog(null);
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [busy, dialog]);

  async function runDialog() {
    if (!dialog || busy) return;
    if (dialog.kind === 'rename') {
      const value = dialogValue.trim();
      if (!value) return;
      setBusy(true);
      try {
        const ok = await onRename(dialog.fileName, value);
        if (ok) setDialog(null);
      } finally {
        setBusy(false);
      }
      return;
    }
    if (dialog.kind === 'trash') {
      setBusy(true);
      try {
        const ok = await onMoveToTrash(dialog.fileName);
        if (ok) setDialog(null);
      } finally {
        setBusy(false);
      }
      return;
    }
    if (dialog.kind === 'delete') {
      setBusy(true);
      try {
        const ok = await onDeletePermanently(dialog.item.trashId);
        if (ok) setDialog(null);
      } finally {
        setBusy(false);
      }
      return;
    }
    if (dialog.kind === 'empty') {
      setBusy(true);
      try {
        const ok = await onEmptyTrash();
        if (ok) setDialog(null);
      } finally {
        setBusy(false);
      }
    }
  }

  const topbarControls = (
    <div className="library-topbar-controls">
      <UiScaleControl t={t} uiScale={uiScale} onChange={onUiScaleChange} />
      <button
        type="button"
        className="btn btn-ghost library-icon-btn"
        onClick={onToggleLanguage}
        aria-label={t('切换界面语言为 {language}', {
          language: language === 'zh' ? 'English' : '中文',
        })}
        title={t('切换界面语言为 {language}', {
          language: language === 'zh' ? 'English' : '中文',
        })}
      >
        {language === 'zh' ? '中 / EN' : 'EN / 中'}
      </button>
      <button
        type="button"
        className="btn btn-ghost library-icon-btn theme-toggle"
        onClick={onToggleTheme}
        aria-label={
          theme === 'light' ? t('当前浅色主题，切换到深色主题') : t('当前深色主题，切换到浅色主题')
        }
        title={theme === 'light' ? t('切换到深色主题') : t('切换到浅色主题')}
      >
        <ThemeGlyph theme={theme} />
        <span>{theme === 'light' ? t('浅色') : t('深色')}</span>
      </button>
    </div>
  );

  if (onboarding) {
    return (
      <div className="app-shell library-shell library-onboarding-shell" data-route="onboarding">
        <header className="library-topbar">
          <BrandMark />
          {topbarControls}
        </header>
        <main className="onboarding-main" aria-label={t('选择项目库工作目录')}>
          <section className="onboarding-card">
            <span className="panel-kicker">{t('欢迎使用')}</span>
            <h1>{t('选择本地项目库的工作目录')}</h1>
            <p className="onboarding-lead">
              {t('所有关卡工程都会以 .pchart 文件保存在这个目录中。首次使用可以沿用默认位置，也可以选择任意文件夹作为项目库。')}
            </p>
            <div className="onboarding-path-card" aria-label={t('默认工作目录')}>
              <span className="onboarding-path-label">{t('默认位置')}</span>
              <code>{defaultWorkingDirectory}</code>
            </div>
            <ul className="onboarding-points">
              <li>{t('项目文件直接放在工作目录根下，方便备份与迁移')}</li>
              <li>{t('自动保存与另存为都保存在项目库中')}</li>
              <li>{t('删除的项目会进入回收站，可随时恢复')}</li>
            </ul>
            <div className="onboarding-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void onUseDefaultDirectory()}
                disabled={busy}
              >
                {t('使用默认位置')}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void onPickDirectory()}
                disabled={busy}
              >
                {t('选择其他文件夹…')}
              </button>
            </div>
          </section>
        </main>
        {toast}
      </div>
    );
  }

  const shownItems = tab === 'projects' ? visibleProjects : visibleTrash;
  const acceptSearch = tab === 'projects' ? items.length > 0 : trashItems.length > 0;

  return (
    <div className="app-shell library-shell" data-route="library">
      <header className="library-topbar">
        <BrandMark />
        {topbarControls}
      </header>

      <main className="library-main">
        <section className="library-head">
          <div>
            <span className="panel-kicker">{t('本地项目库')}</span>
            <h1>{t('我的项目')}</h1>
          </div>
          <div className="library-actions" role="toolbar" aria-label={t('项目库操作')}>
            <button
              type="button"
              className="btn btn-secondary library-action-btn"
              onClick={() => void onImport()}
              disabled={busy}
              title={t('导入 .pchart 或旧版 .json 项目')}
            >
              {t('导入项目')}
            </button>
            <button
              type="button"
              className="btn btn-secondary library-action-btn"
              onClick={() => void onNewSample()}
              disabled={busy}
            >
              {t('新建示例')}
            </button>
            <button
              type="button"
              className="btn btn-primary library-action-btn"
              onClick={() => void onNewBlank()}
              disabled={busy}
            >
              {t('新建空白关卡')}
            </button>
          </div>
        </section>

        <section className="library-location" aria-label={t('工作目录')}>
          <div className="library-location-path">
            <span className="library-location-label">{t('工作目录')}</span>
            <code title={workingDirectory ?? ''}>{workingDirectory ?? ''}</code>
          </div>
          <div className="library-location-actions">
            <button
              type="button"
              className="btn btn-ghost library-mini-btn"
              onClick={() => void onOpenFolder()}
              disabled={busy}
            >
              {t('打开文件夹')}
            </button>
            <button
              type="button"
              className="btn btn-ghost library-mini-btn"
              onClick={() => void onPickDirectory()}
              disabled={busy}
            >
              {t('更换工作目录…')}
            </button>
          </div>
        </section>

        <section className="library-toolbar">
          <div className="library-tabs" role="tablist" aria-label={t('项目库分类')}>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'projects'}
              className={`library-tab${tab === 'projects' ? ' is-active' : ''}`}
              onClick={() => {
                setTab('projects');
                setSearch('');
              }}
            >
              {t('项目')} <span>{items.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'trash'}
              className={`library-tab${tab === 'trash' ? ' is-active' : ''}`}
              onClick={() => {
                setTab('trash');
                setSearch('');
              }}
            >
              {t('回收站')} <span>{trashItems.length}</span>
            </button>
          </div>
          <div className="library-tools">
            <input
              type="search"
              className="library-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t('搜索项目…')}
              aria-label={t('搜索项目')}
              disabled={!acceptSearch}
            />
            {tab === 'projects' ? (
              <select
                className="library-sort"
                value={sort}
                onChange={(event) => setSort(event.target.value as SortKey)}
                aria-label={t('项目排序方式')}
              >
                <option value="updated">{t('按最近修改')}</option>
                <option value="name">{t('按名称')}</option>
                <option value="duration">{t('按时长')}</option>
              </select>
            ) : (
              <button
                type="button"
                className="btn btn-ghost library-mini-btn danger-text"
                disabled={busy || trashItems.length === 0}
                onClick={() => setDialog({ kind: 'empty' })}
              >
                {t('清空回收站')}
              </button>
            )}
            <div className="library-view-toggle" role="group" aria-label={t('项目库视图')}>
              <button
                type="button"
                aria-label={t('网格视图')}
                aria-pressed={viewMode === 'grid'}
                className={`library-view-btn${viewMode === 'grid' ? ' is-active' : ''}`}
                onClick={() => void onSetViewMode('grid')}
                title={t('网格视图')}
              >
                <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
                  <rect x="2" y="2" width="5" height="5" stroke="currentColor" strokeWidth="1.3" />
                  <rect x="9" y="2" width="5" height="5" stroke="currentColor" strokeWidth="1.3" />
                  <rect x="2" y="9" width="5" height="5" stroke="currentColor" strokeWidth="1.3" />
                  <rect x="9" y="9" width="5" height="5" stroke="currentColor" strokeWidth="1.3" />
                </svg>
              </button>
              <button
                type="button"
                aria-label={t('列表视图')}
                aria-pressed={viewMode === 'list'}
                className={`library-view-btn${viewMode === 'list' ? ' is-active' : ''}`}
                onClick={() => void onSetViewMode('list')}
                title={t('列表视图')}
              >
                <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
                  <path d="M2 3.5h12M2 8h12M2 12.5h12" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          </div>
        </section>

        {loading ? (
          <div className="library-empty" role="status">{t('正在读取项目库…')}</div>
        ) : shownItems.length === 0 ? (
          <div className="library-empty">
            <span className="library-empty-mark" aria-hidden="true">◇</span>
            <h2>
              {tab === 'projects'
                ? search.trim()
                  ? t('没有找到匹配的项目')
                  : t('这个项目库还没有项目')
                : t('回收站是空的')}
            </h2>
            <p>
              {tab === 'projects'
                ? search.trim()
                  ? t('换一个关键词，或清空搜索查看全部项目。')
                  : t('新建空白关卡、载入示例，或导入已有的 .pchart / .json 项目开始创作。')
                : t('删除的项目会保留在这里，直到恢复或永久删除。')}
            </p>
            {tab === 'projects' && !search.trim() ? (
              <div className="library-empty-actions">
                <button type="button" className="btn btn-primary library-action-btn" onClick={() => void onNewBlank()} disabled={busy}>
                  {t('新建空白关卡')}
                </button>
                <button type="button" className="btn btn-secondary library-action-btn" onClick={() => void onNewSample()} disabled={busy}>
                  {t('新建示例')}
                </button>
                <button type="button" className="btn btn-ghost library-action-btn" onClick={() => void onImport()} disabled={busy}>
                  {t('导入项目')}
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <div
            className={`project-collection ${viewMode === 'grid' ? 'project-grid' : 'project-list'}`}
            data-view={viewMode}
            role={tab === 'projects' ? 'list' : 'list'}
            aria-label={tab === 'projects' ? t('项目列表') : t('回收站列表')}
          >
            {shownItems.map((item) => (
              <ProjectCard
                key={tab === 'projects' ? (item as DesktopProjectSummary).fileName : (item as DesktopTrashItem).trashId}
                t={t}
                language={language}
                item={item}
                busy={busy}
                tab={tab}
                onOpen={onOpen}
                onRename={(target) =>
                  setDialog({
                    kind: 'rename',
                    fileName: target.fileName,
                    value: target.title,
                    title: t('重命名项目'),
                  })
                }
                onMoveToTrash={(target) =>
                  setDialog({ kind: 'trash', fileName: target.fileName, title: target.title })
                }
                onRestore={(target) => void onRestore(target.trashId)}
                onDelete={(target) => setDialog({ kind: 'delete', item: target })}
              />
            ))}
          </div>
        )}
      </main>

      {dialog ? (
        <div
          className="modal-backdrop library-dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) setDialog(null);
          }}
        >
          <div
            className="modal library-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="library-dialog-title"
          >
            {dialog.kind === 'rename' ? (
              <>
                <div className="modal-head">
                  <div>
                    <h2 id="library-dialog-title">{t('重命名项目')}</h2>
                    <p className="modal-sub">{t('文件名和项目标题会同步更新。')}</p>
                  </div>
                </div>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void runDialog();
                  }}
                >
                  <label className="field">
                    <span className="field-label">{t('项目名称')}</span>
                    <input
                      ref={dialogInputRef}
                      className="field-input"
                      value={dialogValue}
                      maxLength={80}
                      onChange={(event) => setDialogValue(event.target.value)}
                      aria-label={t('项目名称')}
                    />
                  </label>
                  <div className="modal-foot">
                    <button type="button" className="btn btn-ghost" onClick={() => setDialog(null)} disabled={busy}>
                      {t('取消')}
                    </button>
                    <button
                      ref={dialogConfirmRef}
                      type="submit"
                      className="btn btn-primary"
                      disabled={busy || !dialogValue.trim()}
                    >
                      {t('保存')}
                    </button>
                  </div>
                </form>
              </>
            ) : dialog.kind === 'trash' ? (
              <>
                <div className="modal-head">
                  <div>
                    <h2 id="library-dialog-title">{t('移到回收站')}</h2>
                    <p className="modal-sub">{t('项目会从项目库移到回收站，之后可以恢复。')}</p>
                  </div>
                </div>
                <p className="library-dialog-message">{dialog.title}</p>
                <div className="modal-foot">
                  <button type="button" className="btn btn-ghost" onClick={() => setDialog(null)} disabled={busy}>
                    {t('取消')}
                  </button>
                  <button
                    ref={dialogConfirmRef}
                    type="button"
                    className="btn btn-danger"
                    onClick={() => void runDialog()}
                    disabled={busy}
                  >
                    {t('移到回收站')}
                  </button>
                </div>
              </>
            ) : dialog.kind === 'delete' ? (
              <>
                <div className="modal-head">
                  <div>
                    <h2 id="library-dialog-title">{t('永久删除项目')}</h2>
                    <p className="modal-sub">{t('此操作无法撤销，项目文件会从磁盘上删除。')}</p>
                  </div>
                </div>
                <p className="library-dialog-message">{dialog.item.title}</p>
                <div className="modal-foot">
                  <button type="button" className="btn btn-ghost" onClick={() => setDialog(null)} disabled={busy}>
                    {t('取消')}
                  </button>
                  <button
                    ref={dialogConfirmRef}
                    type="button"
                    className="btn btn-danger"
                    onClick={() => void runDialog()}
                    disabled={busy}
                  >
                    {t('永久删除')}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="modal-head">
                  <div>
                    <h2 id="library-dialog-title">{t('清空回收站')}</h2>
                    <p className="modal-sub">{t('回收站中的所有项目都会被永久删除，无法恢复。')}</p>
                  </div>
                </div>
                <div className="modal-foot">
                  <button type="button" className="btn btn-ghost" onClick={() => setDialog(null)} disabled={busy}>
                    {t('取消')}
                  </button>
                  <button
                    ref={dialogConfirmRef}
                    type="button"
                    className="btn btn-danger"
                    onClick={() => void runDialog()}
                    disabled={busy}
                  >
                    {t('清空回收站')}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}
      {toast}
    </div>
  );
}
