const PCHART_FORMAT = 'pacing-chart';
const PCHART_FORMAT_VERSION = 1;

function createPchartEnvelope(project, appVersion, savedAt = new Date().toISOString()) {
  return {
    format: PCHART_FORMAT,
    formatVersion: PCHART_FORMAT_VERSION,
    appVersion: String(appVersion || '0.0.0'),
    savedAt,
    project,
  };
}

function serializePchart(project, appVersion, savedAt = new Date().toISOString()) {
  return `${JSON.stringify(createPchartEnvelope(project, appVersion, savedAt), null, 2)}\n`;
}

function isProjectShape(project) {
  return Boolean(
    project &&
      typeof project === 'object' &&
      !Array.isArray(project) &&
      Array.isArray(project.beats) &&
      Array.isArray(project.environments) &&
      project.tension &&
      typeof project.tension === 'object' &&
      Array.isArray(project.tension.points) &&
      typeof project.durationMs === 'number' &&
      Number.isFinite(project.durationMs),
  );
}

function parsePchartObject(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const looksLikeEnvelope = 'format' in input || 'formatVersion' in input || 'project' in input;
  if (looksLikeEnvelope) {
    if (input.format !== PCHART_FORMAT) return null;
    if (input.formatVersion !== PCHART_FORMAT_VERSION) return null;
    return isProjectShape(input.project) ? input.project : null;
  }
  return isProjectShape(input) ? input : null;
}

function parsePchartText(text) {
  try {
    return parsePchartObject(JSON.parse(String(text)));
  } catch {
    return null;
  }
}

module.exports = {
  PCHART_FORMAT,
  PCHART_FORMAT_VERSION,
  createPchartEnvelope,
  serializePchart,
  parsePchartObject,
  parsePchartText,
  isProjectShape,
};
