import type { Project } from '../types';
import { tryParseProject } from '../validate';

export const PCHART_EXTENSION = '.pchart';
export const PCHART_FORMAT = 'pacing-chart';
export const PCHART_FORMAT_VERSION = 1;
export const APP_VERSION = '0.1.0';

export interface PchartEnvelope {
  format: typeof PCHART_FORMAT;
  formatVersion: typeof PCHART_FORMAT_VERSION;
  appVersion: string;
  savedAt: string;
  project: Project;
}

/** Build the on-disk wrapper for a project saved by the desktop application. */
export function createPchartEnvelope(
  project: Project,
  savedAt: string = new Date().toISOString(),
  appVersion: string = APP_VERSION,
): PchartEnvelope {
  return {
    format: PCHART_FORMAT,
    formatVersion: PCHART_FORMAT_VERSION,
    appVersion,
    savedAt,
    project,
  };
}

export function serializePchart(
  project: Project,
  savedAt: string = new Date().toISOString(),
  appVersion: string = APP_VERSION,
): string {
  return `${JSON.stringify(createPchartEnvelope(project, savedAt, appVersion), null, 2)}\n`;
}

/**
 * Parse either a `.pchart` envelope or a legacy project JSON object.
 * Unknown envelopes (different format/version) are rejected instead of silently interpreted.
 */
export function parsePchart(input: unknown): Project | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const object = input as Record<string, unknown>;
  const isEnvelope = 'format' in object || 'formatVersion' in object || 'project' in object;
  if (isEnvelope) {
    if (object.format !== PCHART_FORMAT) return null;
    if (object.formatVersion !== PCHART_FORMAT_VERSION) return null;
    if (!('project' in object)) return null;
    return tryParseProject(object.project);
  }
  return tryParseProject(object);
}

export function parsePchartText(text: string): Project | null {
  try {
    return parsePchart(JSON.parse(text));
  } catch {
    return null;
  }
}

export function isPchartFileName(fileName: string): boolean {
  return fileName.toLowerCase().endsWith(PCHART_EXTENSION);
}
