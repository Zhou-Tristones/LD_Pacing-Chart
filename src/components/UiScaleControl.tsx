import type { Translate } from '../i18n';
import { normalizeUiScale, UI_SCALE_OPTIONS, type UiScale } from '../uiScale';

interface UiScaleControlProps {
  t: Translate;
  uiScale: UiScale;
  onChange: (scale: UiScale) => void;
}

/**
 * Compact UI scale selector shared by the editor toolbar and the desktop library top bar.
 */
export function UiScaleControl({ t, uiScale, onChange }: UiScaleControlProps) {
  return (
    <label
      className="ui-scale-control"
      title={t('界面缩放：整体缩放界面元素，不改变布局')}
    >
      <span className="ui-scale-caption">{t('界面')}</span>
      <select
        className="ui-scale-select"
        aria-label={t('界面缩放')}
        value={uiScale}
        onChange={(event) => onChange(normalizeUiScale(event.target.value))}
      >
        {UI_SCALE_OPTIONS.map((option) => (
          <option key={option} value={option}>
            {option}%
          </option>
        ))}
      </select>
    </label>
  );
}
