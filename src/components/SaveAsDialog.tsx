import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Translate } from '../i18n';

interface SaveAsDialogProps {
  t: Translate;
  initialName: string;
  workingDirectory: string | null;
  onCancel: () => void;
  onConfirm: (name: string) => Promise<void> | void;
}

export function SaveAsDialog({ t, initialName, workingDirectory, onCancel, onConfirm }: SaveAsDialogProps) {
  const [name, setName] = useState(initialName.replace(/\.pchart$/i, ''));
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [busy, onCancel]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      await onConfirm(trimmed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop library-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <div className="modal library-dialog save-as-dialog" role="dialog" aria-modal="true" aria-labelledby="save-as-title">
        <div className="modal-head">
          <div>
            <h2 id="save-as-title">{t('另存为')}</h2>
            <p className="modal-sub">{t('在当前工作目录中保存一份新的 .pchart 项目副本。')}</p>
          </div>
        </div>
        <form onSubmit={(event) => void submit(event)}>
          <label className="field">
            <span className="field-label">{t('文件名')}</span>
            <span className="save-as-input-wrap">
              <input
                ref={inputRef}
                className="field-input"
                value={name}
                maxLength={80}
                onChange={(event) => setName(event.target.value)}
                aria-label={t('文件名')}
              />
              <span className="save-as-ext">.pchart</span>
            </span>
          </label>
          <p className="library-dialog-path" title={workingDirectory ?? ''}>
            {t('保存位置：{path}', { path: workingDirectory ?? '' })}
          </p>
          <p className="library-dialog-hint">{t('如果同名文件已经存在，会自动追加序号，不会覆盖原项目。')}</p>
          <div className="modal-foot">
            <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>
              {t('取消')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
              {t('保存副本')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
