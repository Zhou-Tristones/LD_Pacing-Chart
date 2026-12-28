export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Whole-second timestamp used by the chart-style display (negative values clamp to 0). */
function displaySeconds(ms: number): number {
  return Math.max(0, Math.round(ms / 1000));
}

function formatSeconds(totalSec: number): string {
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}'${String(sec).padStart(2, '0')}"`;
}

/** Chart-style time used everywhere, e.g. 528000ms → 8'48". Rounded to whole seconds. */
export function formatTime(ms: number): string {
  return formatSeconds(displaySeconds(ms));
}

/**
 * Displayed span between two timestamps. Both endpoints are rounded to whole
 * seconds first, exactly as they are shown in the start / end time fields, so
 * on screen 持续时间 always equals 结束时间 − 开始时间 even when the stored
 * millisecond timestamps are not whole seconds.
 */
export function formatTimeSpan(startMs: number, endMs: number): string {
  return formatSeconds(Math.max(0, displaySeconds(endMs) - displaySeconds(startMs)));
}

/** Total level duration in the same chart style as every other time. */
export function formatDuration(ms: number): string {
  return formatTime(ms);
}

/**
 * Parse a time input. Accepts:
 *   8'48"   8'48''   8'48   2'   1.5'   0:42.8   1:02:03.5   50''   50"   2   1.5
 * A bare number is minutes: 2 → 2'00", 1.5 → 1'30".
 * A trailing ' marks minutes (2'); a trailing '' or " marks seconds (50'' = 50 seconds).
 * The canonical display format is m'ss"; other notations are kept for tolerant input.
 * Returns milliseconds, or null when invalid.
 */
export function parseTime(input: string): number | null {
  let raw = input.trim();
  if (!raw) return null;
  raw = raw
    .replace(/[：]/g, ':')
    .replace(/[’′]/g, "'")
    .replace(/[”″]/g, '"')
    .replace(/\s+/g, '');

  let minutes = 0;
  let seconds = 0;
  let matched = false;

  // m'ss" (also accept the typed m'ss'' form and omitting the closing mark)
  let m = raw.match(/^(\d+)'(\d{1,2}(?:\.\d+)?)(?:"|'')?$/);
  if (m) {
    minutes = Number(m[1]);
    seconds = Number(m[2]);
    if (seconds >= 60) return null;
    matched = true;
  }

  // m' shorthand: minutes only, e.g. 2' → 2'00" (fractional minutes allowed)
  if (!matched) {
    m = raw.match(/^(\d+(?:\.\d+)?)'$/);
    if (m) {
      minutes = Number(m[1]);
      seconds = 0;
      matched = true;
    }
  }

  // seconds shorthand: 50'' or 50" → 50 seconds (not 50 minutes)
  if (!matched) {
    m = raw.match(/^(\d+(?:\.\d+)?)(?:''|")$/);
    if (m) {
      minutes = 0;
      seconds = Number(m[1]);
      matched = true;
    }
  }

  // [h:]m:ss
  if (!matched) {
    m = raw.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
    if (m) {
      const hours = m[1] !== undefined ? Number(m[1]) : 0;
      const mins = Number(m[2]);
      const secs = Number(m[3]);
      if (mins >= 60 || secs >= 60) return null;
      minutes = hours * 60 + mins;
      seconds = secs;
      matched = true;
    }
  }

  // bare number: minutes (game sections are normally measured in minutes)
  if (!matched) {
    m = raw.match(/^(\d+(?:\.\d+)?)$/);
    if (m) {
      minutes = Number(m[1]);
      seconds = 0;
      matched = true;
    }
  }

  if (!matched) return null;
  const total = (minutes * 60 + seconds) * 1000;
  if (!Number.isFinite(total) || total < 0) return null;
  return Math.round(total);
}

export function sanitizeFilename(name: string, fallback = 'pacing-chart'): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}
