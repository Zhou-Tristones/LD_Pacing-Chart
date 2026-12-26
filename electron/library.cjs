const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { serializePchart, parsePchartText } = require('./pchart-format.cjs');

const SNAP_VIEW_MODES = new Set(['grid', 'list']);
const TRASH_DIR = '.trash';
const TRASH_INDEX = 'index.json';

function isDirectory(target) {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

function isFile(target) {
  try {
    return fs.statSync(target).isFile();
  } catch {
    return false;
  }
}

function readJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  try {
    fs.renameSync(temporary, filePath);
  } catch (error) {
    try {
      fs.unlinkSync(temporary);
    } catch {
      // ignore cleanup failure
    }
    throw error;
  }
}

function settingsPath(userData) {
  return path.join(userData, 'settings.json');
}

function loadSettings(userData) {
  const raw = readJson(settingsPath(userData), {});
  const workingDirectory =
    raw && typeof raw.workingDirectory === 'string' && raw.workingDirectory.trim()
      ? raw.workingDirectory
      : null;
  const viewMode = SNAP_VIEW_MODES.has(raw && raw.viewMode) ? raw.viewMode : 'grid';
  return { workingDirectory, viewMode };
}

function saveSettings(userData, settings) {
  writeJsonAtomic(settingsPath(userData), settings);
}

function defaultWorkingDirectory(documentsDir) {
  return path.join(documentsDir, 'PacingChartStudio');
}

function getState(userData, documentsDir, appVersion) {
  const settings = loadSettings(userData);
  const validWorkingDirectory = settings.workingDirectory && isDirectory(settings.workingDirectory);
  return {
    hasWorkingDirectory: Boolean(validWorkingDirectory),
    workingDirectory: validWorkingDirectory ? settings.workingDirectory : null,
    defaultWorkingDirectory: defaultWorkingDirectory(documentsDir),
    viewMode: settings.viewMode,
    version: String(appVersion || '0.0.0'),
  };
}

function setWorkingDirectory(userData, documentsDir, appVersion, directory) {
  if (typeof directory !== 'string' || !directory.trim()) {
    throw new Error('请选择一个有效的工作目录');
  }
  const resolved = path.resolve(directory);
  fs.mkdirSync(resolved, { recursive: true });
  if (!isDirectory(resolved)) throw new Error('工作目录不可用');
  const settings = loadSettings(userData);
  saveSettings(userData, { ...settings, workingDirectory: resolved });
  return getState(userData, documentsDir, appVersion);
}

function setViewMode(userData, documentsDir, appVersion, mode) {
  if (!SNAP_VIEW_MODES.has(mode)) throw new Error('不支持的视图模式');
  const settings = loadSettings(userData);
  saveSettings(userData, { ...settings, viewMode: mode });
  return mode;
}

function requireWorkingDirectory(userData) {
  const settings = loadSettings(userData);
  if (!settings.workingDirectory || !isDirectory(settings.workingDirectory)) {
    throw new Error('尚未设置工作目录');
  }
  return settings.workingDirectory;
}

function safeStem(title) {
  const cleaned = String(title ?? '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '')
    .slice(0, 80)
    .trim();
  return cleaned || '未命名关卡';
}

function ensurePchartFileName(fileName) {
  if (typeof fileName !== 'string' || !fileName.trim()) throw new Error('无效的项目文件名');
  if (fileName !== path.basename(fileName)) throw new Error('无效的项目文件名');
  if (/[\\/]/.test(fileName)) throw new Error('无效的项目文件名');
  if (!/\.pchart$/i.test(fileName)) throw new Error('项目文件必须使用 .pchart 扩展名');
  return fileName;
}

function uniqueFileName(directory, stem, ignoreName = null) {
  const base = safeStem(stem);
  const ignored = ignoreName ? ignoreName.toLowerCase() : null;
  for (let index = 0; index < 10000; index += 1) {
    const candidate = `${base}${index === 0 ? '' : ` (${index + 1})`}.pchart`;
    if (ignored && candidate.toLowerCase() === ignored) return candidate;
    if (!fs.existsSync(path.join(directory, candidate))) return candidate;
  }
  throw new Error('无法生成唯一的项目文件名');
}

function writeProjectFile(directory, fileName, project, appVersion) {
  fs.mkdirSync(directory, { recursive: true });
  const target = path.join(directory, fileName);
  const text = serializePchart(project, appVersion);
  const temporary = `${target}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  fs.writeFileSync(temporary, text, 'utf8');
  try {
    fs.renameSync(temporary, target);
  } catch (error) {
    try {
      fs.unlinkSync(temporary);
    } catch {
      // ignore cleanup failure
    }
    throw error;
  }
}

function summarizeProject(fileName, filePath, text) {
  let updatedAt = Date.now();
  try {
    updatedAt = fs.statSync(filePath).mtimeMs;
  } catch {
    // keep fallback when the file vanished mid-scan
  }
  const fallbackTitle = fileName.replace(/\.pchart$/i, '');
  const parsed = parsePchartText(text);
  if (!parsed) {
    return {
      fileName,
      title: fallbackTitle,
      updatedAt,
      durationMs: 0,
      beatCount: 0,
      environmentCount: 0,
      pointCount: 0,
      beats: [],
      points: [],
      valid: false,
      error: 'INVALID_PROJECT',
    };
  }
  return {
    fileName,
    title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : fallbackTitle,
    updatedAt,
    durationMs: parsed.durationMs,
    beatCount: parsed.beats.length,
    environmentCount: parsed.environments.length,
    pointCount: parsed.tension.points.length,
    beats: parsed.beats.map((beat) => ({
      kind: String(beat.kind || 'traversal'),
      startMs: Number(beat.startMs) || 0,
      endMs: Number(beat.endMs) || 0,
    })),
    points: parsed.tension.points.map((point) => ({
      t: Number(point.t) || 0,
      v: Number(point.v) || 0,
    })),
    valid: true,
  };
}

function summarizeProjectPath(fileName, filePath) {
  let text = '';
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch {
    return {
      fileName,
      title: fileName.replace(/\.pchart$/i, ''),
      updatedAt: Date.now(),
      durationMs: 0,
      beatCount: 0,
      environmentCount: 0,
      pointCount: 0,
      beats: [],
      points: [],
      valid: false,
      error: 'READ_FAILED',
    };
  }
  return summarizeProject(fileName, filePath, text);
}

function listProjects(directory) {
  if (!directory || !isDirectory(directory)) return [];
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && /\.pchart$/i.test(entry.name))
    .map((entry) => summarizeProjectPath(entry.name, path.join(directory, entry.name)))
    .sort((left, right) => right.updatedAt - left.updatedAt || left.fileName.localeCompare(right.fileName));
}

function readProject(directory, fileName) {
  const safeName = ensurePchartFileName(fileName);
  const target = path.join(directory, safeName);
  if (!isFile(target)) throw new Error('项目文件不存在');
  return { fileName: safeName, text: fs.readFileSync(target, 'utf8') };
}

function saveNewProject(directory, project, desiredName, appVersion) {
  fs.mkdirSync(directory, { recursive: true });
  const stem = safeStem(desiredName || (project && project.title) || '未命名关卡');
  const fileName = uniqueFileName(directory, stem);
  writeProjectFile(directory, fileName, project, appVersion);
  return { fileName, item: summarizeProjectPath(fileName, path.join(directory, fileName)) };
}

function saveProject(directory, fileName, project, appVersion) {
  const safeName = ensurePchartFileName(fileName);
  writeProjectFile(directory, safeName, project, appVersion);
  return summarizeProjectPath(safeName, path.join(directory, safeName));
}

function saveProjectAs(directory, desiredName, project, appVersion) {
  const requested = String(desiredName || (project && project.title) || '未命名关卡').replace(/\.pchart$/i, '');
  const stem = safeStem(requested);
  const fileName = uniqueFileName(directory, stem);
  writeProjectFile(directory, fileName, project, appVersion);
  return { fileName, item: summarizeProjectPath(fileName, path.join(directory, fileName)) };
}

function renameProject(directory, oldFileName, newTitle, appVersion) {
  const safeOld = ensurePchartFileName(oldFileName);
  const oldPath = path.join(directory, safeOld);
  if (!isFile(oldPath)) throw new Error('项目文件不存在');
  const parsed = parsePchartText(fs.readFileSync(oldPath, 'utf8'));
  if (!parsed) throw new Error('项目文件已损坏，无法重命名');
  const normalizedTitle = String(newTitle || '').trim().slice(0, 80) || '未命名关卡';
  const stem = safeStem(normalizedTitle);
  const targetFileName = uniqueFileName(directory, stem, safeOld);
  const nextProject = { ...parsed, title: normalizedTitle };
  writeProjectFile(directory, targetFileName, nextProject, appVersion);
  if (targetFileName.toLowerCase() !== safeOld.toLowerCase()) {
    fs.unlinkSync(oldPath);
  }
  return summarizeProjectPath(targetFileName, path.join(directory, targetFileName));
}

function trashRoot(directory) {
  return path.join(directory, TRASH_DIR);
}
function trashIndexPath(directory) {
  return path.join(trashRoot(directory), TRASH_INDEX);
}
function readTrashIndex(directory) {
  const raw = readJson(trashIndexPath(directory), { items: [] });
  return Array.isArray(raw && raw.items) ? raw.items.filter((item) => item && item.id && item.storedName) : [];
}
function writeTrashIndex(directory, items) {
  writeJsonAtomic(trashIndexPath(directory), { items });
}

function moveToTrash(directory, fileName) {
  const safeName = ensurePchartFileName(fileName);
  const source = path.join(directory, safeName);
  if (!isFile(source)) throw new Error('项目文件不存在');
  fs.mkdirSync(trashRoot(directory), { recursive: true });
  const storedName = `trash-${Date.now()}-${randomUUID().slice(0, 8)}.pchart`;
  const storedPath = path.join(trashRoot(directory), storedName);
  const summary = summarizeProjectPath(safeName, source);
  fs.renameSync(source, storedPath);
  const id = randomUUID();
  const trashedAt = Date.now();
  const items = readTrashIndex(directory);
  items.push({ id, originalName: safeName, storedName, trashedAt });
  writeTrashIndex(directory, items);
  return {
    ...summary,
    trashId: id,
    originalName: safeName,
    trashedAt,
  };
}

function listTrash(directory) {
  if (!directory || !isDirectory(directory)) return [];
  const items = readTrashIndex(directory).filter((item) =>
    isFile(path.join(trashRoot(directory), item.storedName)),
  );
  return items
    .map((item) => {
      const storedPath = path.join(trashRoot(directory), item.storedName);
      const summary = summarizeProjectPath(item.originalName, storedPath);
      return {
        ...summary,
        trashId: item.id,
        originalName: item.originalName,
        trashedAt: item.trashedAt,
      };
    })
    .sort((left, right) => right.trashedAt - left.trashedAt);
}

function restoreFromTrash(directory, trashId) {
  const items = readTrashIndex(directory);
  const entry = items.find((item) => item.id === trashId);
  if (!entry) throw new Error('回收站中找不到这个项目');
  const storedPath = path.join(trashRoot(directory), entry.storedName);
  if (!isFile(storedPath)) throw new Error('回收站文件已经丢失');
  const originalName = ensurePchartFileName(entry.originalName);
  const originalPath = path.join(directory, originalName);
  const targetName = fs.existsSync(originalPath)
    ? uniqueFileName(directory, originalName.replace(/\.pchart$/i, ''))
    : originalName;
  const targetPath = path.join(directory, targetName);
  fs.renameSync(storedPath, targetPath);
  writeTrashIndex(directory, items.filter((item) => item.id !== trashId));
  return summarizeProjectPath(targetName, targetPath);
}

function deletePermanently(directory, trashId) {
  const items = readTrashIndex(directory);
  const entry = items.find((item) => item.id === trashId);
  if (!entry) throw new Error('回收站中找不到这个项目');
  const storedPath = path.join(trashRoot(directory), entry.storedName);
  if (isFile(storedPath)) fs.unlinkSync(storedPath);
  writeTrashIndex(directory, items.filter((item) => item.id !== trashId));
}

function emptyTrash(directory) {
  const items = readTrashIndex(directory);
  for (const entry of items) {
    const storedPath = path.join(trashRoot(directory), entry.storedName);
    if (isFile(storedPath)) {
      try {
        fs.unlinkSync(storedPath);
      } catch {
        // keep emptying the remaining items
      }
    }
  }
  writeTrashIndex(directory, []);
}

function readExternalFile(directory, filePath) {
  if (typeof filePath !== 'string' || !/\.(pchart|json)$/i.test(filePath)) return null;
  if (!isFile(filePath)) return null;
  const text = fs.readFileSync(filePath, 'utf8');
  const sourceName = path.basename(filePath);
  if (directory && /\.pchart$/i.test(filePath)) {
    const parent = path.dirname(path.resolve(filePath));
    if (parent.toLowerCase() === path.resolve(directory).toLowerCase()) {
      return { sourceName, text, fileName: sourceName, existing: true };
    }
  }
  return { sourceName, text, existing: false };
}

module.exports = {
  loadSettings,
  saveSettings,
  getState,
  setWorkingDirectory,
  setViewMode,
  requireWorkingDirectory,
  safeStem,
  ensurePchartFileName,
  writeProjectFile,
  listProjects,
  readProject,
  saveNewProject,
  saveProject,
  saveProjectAs,
  renameProject,
  moveToTrash,
  listTrash,
  restoreFromTrash,
  deletePermanently,
  emptyTrash,
  readExternalFile,
  defaultWorkingDirectory,
  summarizeProject,
};
