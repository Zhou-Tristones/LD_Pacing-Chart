import type { BeatKind, Project } from '../types';

export type LibraryViewMode = 'grid' | 'list';

export interface DesktopProjectSummary {
  fileName: string;
  title: string;
  updatedAt: number;
  durationMs: number;
  beatCount: number;
  environmentCount: number;
  pointCount: number;
  beats: Array<{ kind: BeatKind; startMs: number; endMs: number }>;
  points: Array<{ t: number; v: number }>;
  valid: boolean;
  error?: string;
}

export interface DesktopTrashItem extends Omit<DesktopProjectSummary, 'fileName'> {
  trashId: string;
  originalName: string;
  trashedAt: number;
}

export interface DesktopState {
  hasWorkingDirectory: boolean;
  workingDirectory: string | null;
  defaultWorkingDirectory: string;
  viewMode: LibraryViewMode;
  version: string;
}

export interface DesktopSaveResult {
  fileName: string;
  item: DesktopProjectSummary;
}

export interface DesktopExternalFile {
  sourceName: string;
  text: string;
  fileName?: string;
  existing?: boolean;
}

export interface DesktopImportFile {
  sourceName: string;
  text: string;
}

export interface PacingDesktopApi {
  getState(): Promise<DesktopState>;
  pickWorkingDirectory(): Promise<string | null>;
  setWorkingDirectory(directory: string): Promise<DesktopState>;
  setViewMode(mode: LibraryViewMode): Promise<LibraryViewMode>;
  listProjects(): Promise<DesktopProjectSummary[]>;
  readProject(fileName: string): Promise<{ fileName: string; text: string }>;
  saveNewProject(project: Project, desiredName?: string): Promise<DesktopSaveResult>;
  saveProject(fileName: string, project: Project): Promise<DesktopProjectSummary>;
  /** Synchronous last-chance flush used while the window unloads. */
  saveProjectSync?(fileName: string, project: Project): void;
  saveProjectAs(desiredName: string, project: Project): Promise<DesktopSaveResult>;
  renameProject(fileName: string, newTitle: string): Promise<DesktopProjectSummary>;
  moveToTrash(fileName: string): Promise<DesktopTrashItem>;
  listTrash(): Promise<DesktopTrashItem[]>;
  restoreFromTrash(trashId: string): Promise<DesktopProjectSummary>;
  deletePermanently(trashId: string): Promise<void>;
  emptyTrash(): Promise<void>;
  pickImportFiles(): Promise<{ canceled: boolean; files: DesktopImportFile[] }>;
  getLaunchFile(): Promise<DesktopExternalFile | null>;
  onExternalFile(callback: (file: DesktopExternalFile) => void): () => void;
  openWorkingDirectory(): Promise<void>;
  showInFolder(fileName: string): Promise<void>;
}

declare global {
  interface Window {
    pacingDesktop?: PacingDesktopApi;
  }
}

export function getDesktopApi(): PacingDesktopApi | null {
  if (typeof window === 'undefined') return null;
  return window.pacingDesktop ?? null;
}

export function desktopErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '');
  }
  return String(error);
}
