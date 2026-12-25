import { useEffect, useRef, useState } from 'react';
import {
  buildSvgBlob,
  downloadBlob,
  exportBaseName,
  renderPngBlob,
} from '../export';
import { formatDuration } from '../format';
import { computeLayout } from '../layout';
import type { Notify, Project } from '../types';
import { translate, type Language } from '../i18n';

interface ExportDialogProps {
  project: Project;
  onClose: () => void;
  notify: Notify;
  language?: Language;
}

type ExportJob = 'svg' | 'png2' | 'png3' | null;

export function ExportDialog({ project, onClose, notify, language = 'zh' }: ExportDialogProps) {
  const [busy, setBusy] = useState<ExportJob>(null);
  const [status, setStatus] = useState('');
  const closeRef = useRef<HTMLButtonElement>(null);
  const layout = computeLayout(project);
  const base = exportBaseName(project);
  const t = (key: string, vars?: Record<string, string | number>) => translate(language, key, vars);
  const errorText = (error: unknown, fallback: string): string => {
    const message = error instanceof Error && error.message ? error.message : fallback;
    return t(message);
  };

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  async function runSvg() {
    if (busy) return;
    setBusy('svg');
    setStatus('');
    try {
      downloadBlob(buildSvgBlob(project, language), `${base}.svg`);
      setStatus(t('已导出 SVG 矢量图'));
      notify(t('已导出 SVG 矢量图'));
    } catch (error) {
      const message = errorText(error, 'SVG 导出失败');
      setStatus(t('导出失败：{message}', { message }));
      notify(t('SVG 导出失败：{message}', { message }), 'error');
    } finally {
      setBusy(null);
    }
  }

  async function runPng(scale: 2 | 3) {
    if (busy) return;
    setBusy(scale === 2 ? 'png2' : 'png3');
    setStatus('');
    try {
      const blob = await renderPngBlob(project, scale, language);
      downloadBlob(blob, `${base}@${scale}x.png`);
      setStatus(
        t('已导出 PNG（{scale}×，{width} × {height} px）', {
          scale,
          width: Math.round(layout.width) * scale,
          height: Math.round(layout.height) * scale,
        }),
      );
      notify(t('已导出 PNG（{scale}×）', { scale }));
    } catch (error) {
      const message = errorText(error, 'PNG 导出失败');
      setStatus(t('导出失败：{message}', { message }));
      notify(t('PNG 导出失败：{message}', { message }), 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="export-title">
        <div className="modal-head">
          <div>
            <h2 id="export-title">{t('导出节奏图')}</h2>
            <p className="modal-sub">{t('白色背景，只包含图表本身，不带编辑器界面')}</p>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="icon-btn modal-close"
            onClick={onClose}
            aria-label={t('关闭导出对话框')}
            title={t('关闭 (Esc)')}
          >
            ×
          </button>
        </div>

        <div className="export-summary" aria-label={t('当前图表摘要')}>
          <div className="export-summary-item">
            <span>{t('画布')}</span>
            <strong>
              {Math.round(layout.width)} × {Math.round(layout.height)}
            </strong>
          </div>
          <div className="export-summary-item">
            <span>{t('关卡时长')}</span>
            <strong>{formatDuration(project.durationMs)}</strong>
          </div>
          <div className="export-summary-item">
            <span>BEAT</span>
            <strong>{project.beats.length}</strong>
          </div>
          <div className="export-summary-item">
            <span>{t('控制点')}</span>
            <strong>{project.tension.points.length}</strong>
          </div>
        </div>

        <div className="export-options">
          <div className="export-card">
            <div className="export-card-text">
              <h3>{t('SVG 矢量图')}</h3>
              <p>{t('无损缩放，适合排版、演示文稿与矢量软件二次编辑；字体已嵌入。')}</p>
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void runSvg()}
              disabled={busy !== null}
            >
              {busy === 'svg' ? t('正在生成…') : t('导出 SVG')}
            </button>
          </div>

          <div className="export-card">
            <div className="export-card-text">
              <h3>{t('PNG · 2× 高清')}</h3>
              <p>
                {layout.width * 2} × {layout.height * 2} px {t('适合文档、PPT 与网页插图。')}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void runPng(2)}
              disabled={busy !== null}
            >
              {busy === 'png2' ? t('正在生成…') : t('导出 PNG 2×')}
            </button>
          </div>

          <div className="export-card">
            <div className="export-card-text">
              <h3>{t('PNG · 3× 超清')}</h3>
              <p>
                {layout.width * 3} × {layout.height * 3} px {t('适合打印与大幅面展示。')}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void runPng(3)}
              disabled={busy !== null}
            >
              {busy === 'png3' ? t('正在生成…') : t('导出 PNG 3×')}
            </button>
          </div>
        </div>

        <p className="export-note">
           {t('提示：在右侧属性面板可以开关标题、BEAT 数量、时长、分钟网格与情绪指标刻度；导出内容会跟随当前显示设置。')}
        </p>

        <div className="modal-foot">
          <span className="export-status" role="status" aria-live="polite">
            {busy ? t('正在导出，请稍候…') : status}
          </span>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('完成')}
          </button>
        </div>
      </div>
    </div>
  );
}
