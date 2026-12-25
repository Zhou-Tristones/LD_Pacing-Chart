import { renderToStaticMarkup } from 'react-dom/server';
import { ChartVisuals } from './components/ChartVisuals';
import { EXPORT_FONT_FACE_CSS } from './fonts';
import { formatDuration, sanitizeFilename } from './format';
import { computeLayout } from './layout';
import type { Project } from './types';
import type { Language } from './i18n';

const EXPORT_METADATA_NOTE = 'Pacing chart exported by Pacing Chart Studio';

/** Standalone SVG markup with embedded font data: opens directly in browsers, Figma, etc. */
export function buildSvgMarkup(project: Project, language: Language = 'zh'): string {
  const layout = computeLayout(project);
  // Render the <svg> root itself so React knows it is in SVG namespace while serialising
  // (otherwise it treats camelCase tags like <clipPath> as mis-cased HTML elements).
  const svg = renderToStaticMarkup(
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={layout.width}
      height={layout.height}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
    >
      <title>{`${formatDuration(project.durationMs)} pacing chart`}</title>
      <desc>{EXPORT_METADATA_NOTE}</desc>
      <defs>
        <style>{EXPORT_FONT_FACE_CSS}</style>
      </defs>
      <ChartVisuals project={project} layout={layout} idPrefix="export" language={language} />
    </svg>,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n${svg}\n`;
}

export function buildSvgBlob(project: Project, language: Language = 'zh'): Blob {
  return new Blob([buildSvgMarkup(project, language)], { type: 'image/svg+xml;charset=utf-8' });
}

export function exportBaseName(project: Project): string {
  return sanitizeFilename(project.title || 'pacing-chart', 'pacing-chart');
}

/** Rasterise the exported SVG in the browser at 2x or 3x for crisp print / slides. */
export async function renderPngBlob(project: Project, scale: 2 | 3, language: Language = 'zh'): Promise<Blob> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    throw new Error('PNG 导出需要在浏览器中运行');
  }
  const layout = computeLayout(project);
  const width = Math.round(layout.width * scale);
  const height = Math.round(layout.height * scale);
  const svgBlob = buildSvgBlob(project, language);
  const url = URL.createObjectURL(svgBlob);
  try {
    const image = new Image();
    image.decoding = 'sync';
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('SVG 渲染失败，无法生成 PNG'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('浏览器无法创建画布，PNG 导出失败');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('PNG 生成失败：图片过大或内存不足'));
      }, 'image/png');
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
