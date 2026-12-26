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
    paper: '#071015',
    ink: '#edf2e9',
    grid: '#57747a',
    scale: '#a4bcbd',
    envProjection: '#6cd6de',
    undecided: '#0e1b21',
    undecidedHatch: '#3f5f66',
    traversal: '#0c1920',
    enemy: '#ff7a1e',
    enemyCard: '#171d18',
    enemyCardInk: '#ffe0c7',
    enemyCardRule: '#4f3725',
  },
};
