import { describe, expect, it } from 'vitest';
import { makeSampleProject } from '../model';
import {
  APP_VERSION,
  PCHART_FORMAT,
  PCHART_FORMAT_VERSION,
  createPchartEnvelope,
  parsePchart,
  parsePchartText,
  serializePchart,
} from './pchart';

describe('pchart container format', () => {
  it('wraps the project with format metadata and round-trips', () => {
    const project = makeSampleProject();
    const savedAt = '2026-12-27T00:00:00.000Z';
    const text = serializePchart(project, savedAt);
    const parsed = JSON.parse(text) as Record<string, unknown>;
    expect(parsed.format).toBe(PCHART_FORMAT);
    expect(parsed.formatVersion).toBe(PCHART_FORMAT_VERSION);
    expect(parsed.appVersion).toBe(APP_VERSION);
    expect(parsed.savedAt).toBe(savedAt);
    expect(parsed.project).toEqual(project);
    expect(parsePchartText(text)).toEqual(project);
  });

  it('accepts a legacy bare project object or JSON text', () => {
    const project = makeSampleProject();
    expect(parsePchart(project)).toEqual(project);
    expect(parsePchartText(JSON.stringify(project))).toEqual(project);
  });

  it('rejects unknown envelopes, wrong versions and broken JSON', () => {
    const project = makeSampleProject();
    const envelope = createPchartEnvelope(project);
    expect(parsePchart({ ...envelope, format: 'other-format' })).toBeNull();
    expect(parsePchart({ ...envelope, formatVersion: 2 })).toBeNull();
    expect(parsePchart({ format: PCHART_FORMAT })).toBeNull();
    expect(parsePchart({ project: { broken: true } })).toBeNull();
    expect(parsePchartText('{not json')).toBeNull();
    expect(parsePchart(null)).toBeNull();
  });
});
