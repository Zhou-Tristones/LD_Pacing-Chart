import { Fragment, useEffect, useRef } from 'react';
import { translate, type Language } from '../i18n';
import { SHORTCUT_FOOTNOTES, SHORTCUT_GROUPS } from '../shortcutGuide';

interface ShortcutGuideProps {
  onClose: () => void;
  language?: Language;
}

export function ShortcutGuide({ onClose, language = 'zh' }: ShortcutGuideProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const t = (key: string, vars?: Record<string, string | number>) => translate(language, key, vars);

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

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="modal shortcut-guide-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcut-guide-title"
      >
        <div className="modal-head">
          <div>
            <h2 id="shortcut-guide-title">{t('操作指南')}</h2>
            <p className="modal-sub">{t('全部快捷键与画布手势')}</p>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="icon-btn modal-close"
            onClick={onClose}
            aria-label={t('关闭操作指南')}
            title={t('关闭 (Esc)')}
          >
            ×
          </button>
        </div>

        <div className="shortcut-guide-groups">
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group.title} className="shortcut-group" aria-label={t(group.title)}>
              <h3>{t(group.title)}</h3>
              <ul className="shortcut-list">
                {group.items.map((item) => (
                  <li key={item.description} className="shortcut-row">
                    <span className="shortcut-keys">
                      {item.keys.map((combo, comboIndex) => (
                        <Fragment key={combo.join('+')}>
                          {comboIndex > 0 ? (
                            <span className="shortcut-or" aria-hidden="true">
                              /
                            </span>
                          ) : null}
                          <span className="shortcut-combo">
                            {combo.map((key, keyIndex) => (
                              <Fragment key={`${key}-${keyIndex}`}>
                                {keyIndex > 0 ? (
                                  <span className="shortcut-plus" aria-hidden="true">
                                    +
                                  </span>
                                ) : null}
                                <kbd className="shortcut-kbd">{t(key)}</kbd>
                              </Fragment>
                            ))}
                          </span>
                        </Fragment>
                      ))}
                    </span>
                    <span className="shortcut-desc">{t(item.description)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="shortcut-guide-notes">
          {SHORTCUT_FOOTNOTES.map((note) => (
            <p key={note} className="shortcut-guide-note">
              {t(note)}
            </p>
          ))}
        </div>

        <div className="modal-foot">
          <span className="export-status" />
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('完成')}
          </button>
        </div>
      </div>
    </div>
  );
}
