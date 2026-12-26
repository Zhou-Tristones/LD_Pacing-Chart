import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const library = require('../../electron/library.cjs') as Record<string, (...args: unknown[]) => any>;

const tempRoots: string[] = [];
function makeRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pchart-library-test-'));
  tempRoots.push(root);
  return root;
}
function makeProject(title = '测试关卡') {
  return {
    title,
    durationMs: 30000,
    beats: [{ id: 'beat-1', startMs: 0, endMs: 30000, kind: 'traversal' }],
    environments: [{ id: 'env-1', startMs: 0, endMs: 30000, kind: 'environment' }],
    tension: { label: '紧张度', points: [{ id: 'pt-1', t: 0, v: 1 }], strokeWidth: 5.5, pointRadius: 6.5 },
  };
}

afterEach(() => {
  for (const root of tempRoots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('desktop project library', () => {
  it('defaults to grid view and remembers directory plus view mode', () => {
    const root = makeRoot();
    const userData = path.join(root, 'user');
    const docs = path.join(root, 'docs');
    const work = path.join(root, 'library');
    fs.mkdirSync(userData, { recursive: true });
    fs.mkdirSync(docs, { recursive: true });

    let state = library.getState(userData, docs, '0.1.0');
    expect(state.hasWorkingDirectory).toBe(false);
    expect(state.defaultWorkingDirectory).toBe(path.join(docs, 'PacingChartStudio'));
    expect(state.viewMode).toBe('grid');

    state = library.setWorkingDirectory(userData, docs, '0.1.0', work);
    expect(state.hasWorkingDirectory).toBe(true);
    expect(state.workingDirectory).toBe(path.resolve(work));
    expect(fs.statSync(work).isDirectory()).toBe(true);
    expect(library.setViewMode(userData, docs, '0.1.0', 'list')).toBe('list');
    expect(library.getState(userData, docs, '0.1.0').viewMode).toBe('list');
    expect(() => library.setViewMode(userData, docs, '0.1.0', 'columns')).toThrow();
  });

  it('saves new .pchart files at the library root with unique names and envelope format', () => {
    const work = makeRoot();
    const first = library.saveNewProject(work, makeProject('测试关卡'), '测试关卡', '0.1.0');
    expect(first.fileName).toBe('测试关卡.pchart');
    const disk = JSON.parse(fs.readFileSync(path.join(work, first.fileName), 'utf8'));
    expect(disk).toMatchObject({ format: 'pacing-chart', formatVersion: 1, appVersion: '0.1.0' });
    expect(disk.project.title).toBe('测试关卡');

    const second = library.saveNewProject(work, makeProject('测试关卡'), '测试关卡', '0.1.0');
    expect(second.fileName).toBe('测试关卡 (2).pchart');
    expect(library.listProjects(work).map((item: { fileName: string }) => item.fileName).sort()).toEqual([
      '测试关卡 (2).pchart',
      '测试关卡.pchart',
    ]);
    expect(() => library.saveProject(work, '../escape.pchart', makeProject(), '0.1.0')).toThrow();
  });

  it('updates the title on rename and keeps file collisions unique', () => {
    const work = makeRoot();
    const saved = library.saveNewProject(work, makeProject('旧标题'), '旧标题', '0.1.0');
    library.saveNewProject(work, makeProject('重复'), '重复', '0.1.0');

    const renamed = library.renameProject(work, saved.fileName, '重复', '0.1.0');
    expect(renamed.fileName).toBe('重复 (2).pchart');
    expect(renamed.title).toBe('重复');
    expect(fs.existsSync(path.join(work, saved.fileName))).toBe(false);
    expect(JSON.parse(fs.readFileSync(path.join(work, renamed.fileName), 'utf8')).project.title).toBe('重复');
  });

  it('moves projects to an app-managed trash and restores them safely', () => {
    const work = makeRoot();
    const saved = library.saveNewProject(work, makeProject('回收测试'), '回收测试', '0.1.0');
    const trashed = library.moveToTrash(work, saved.fileName);
    expect(fs.existsSync(path.join(work, saved.fileName))).toBe(false);
    expect(library.listProjects(work)).toHaveLength(0);
    expect(library.listTrash(work)).toHaveLength(1);
    expect(library.listTrash(work)[0]).toMatchObject({ title: '回收测试', originalName: '回收测试.pchart' });

    // A new file occupying the original name must not be overwritten on restore.
    library.saveNewProject(work, makeProject('占位'), '回收测试', '0.1.0');
    const restored = library.restoreFromTrash(work, trashed.trashId);
    expect(restored.fileName).toBe('回收测试 (2).pchart');
    expect(library.listTrash(work)).toHaveLength(0);
    expect(library.listProjects(work)).toHaveLength(2);

    const trashedAgain = library.moveToTrash(work, restored.fileName);
    library.deletePermanently(work, trashedAgain.trashId);
    expect(library.listTrash(work)).toHaveLength(0);
    const lastTrash = library.moveToTrash(work, '回收测试.pchart');
    expect(lastTrash.originalName).toBe('回收测试.pchart');
    library.emptyTrash(work);
    expect(library.listTrash(work)).toHaveLength(0);
    expect(fs.readdirSync(path.join(work, '.trash')).filter((name) => name.endsWith('.pchart'))).toHaveLength(0);
  });

  it('supports envelope and legacy plain JSON for external files, and reads plain JSON neither as empty nor as existing root project', () => {
    const root = makeRoot();
    const work = path.join(root, 'library');
    fs.mkdirSync(work, { recursive: true });
    const outside = path.join(root, 'legacy.json');
    fs.writeFileSync(outside, JSON.stringify(makeProject('旧版工程')));
    const legacy = library.readExternalFile(work, outside);
    expect(legacy).toMatchObject({ sourceName: 'legacy.json', existing: false });
    expect(JSON.parse(legacy.text).title).toBe('旧版工程');

    const saved = library.saveNewProject(work, makeProject('已有项目'), '已有项目', '0.1.0');
    const inside = library.readExternalFile(work, path.join(work, saved.fileName));
    expect(inside).toMatchObject({ fileName: saved.fileName, existing: true });
    expect(library.listProjects(work)[0].valid).toBe(true);
  });
});
