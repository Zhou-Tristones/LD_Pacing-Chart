/**
 * Canvas palettes for the chart artwork. Editor rendering follows the active UI theme;
 * exports always use the light "paper" palette so printed/shared charts stay white.
 * Keep `dark.paper` in sync with `--canvas-paper` in styles.css.
 */
export type ChartTone = 'light' | 'dark';

export interface ChartPalette {
  paper: string;
  ink: string;
  grid: string;
  scale: string;
  envProjection: string;
  undecided: string;
  undecidedHatch: string;
  traversal: string;
  enemy: string;
  enemyCard: string;
  enemyCardInk: string;
  enemyCardRule: string;
}

export const CHART_PALETTES: Record<ChartTone, ChartPalette> = {
  light: {
    paper: '#ffffff',
    ink: '#000000',
    grid: '#64748b',
    scale: '#475569',
    envProjection: '#2563eb',
    undecided: '#f8fafc',
    undecidedHatch: '#94a3b8',
    traversal: '#ffffff',
    enemy: '#bf0000',
    enemyCard: '#fff7f7',
    enemyCardInk: '#3f0d12',
    enemyCardRule: '#efcaca',
  },
  dark: {
    paper: '#0f172a',
    ink: '#f1f5f9',
    grid: '#94a3b8',
    scale: '#cbd5e1',
    envProjection: '#60a5fa',
    undecided: '#1e293b',
    undecidedHatch: '#64748b',
    traversal: '#1e293b',
    enemy: '#f87171',
    enemyCard: '#251419',
    enemyCardInk: '#fee2e2',
    enemyCardRule: '#4a2529',
  },
};
