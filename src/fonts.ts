// The chart uses Barlow Semi Condensed (SIL OFL 1.1), shipped inside the app bundle.
// The Latin 500 / 600 cuts are inlined as data URLs so exported SVG and PNG files are
// fully self-contained: no network, no remembered font paths.
import font500 from '@fontsource/barlow-semi-condensed/files/barlow-semi-condensed-latin-500-normal.woff2?inline';
import font600 from '@fontsource/barlow-semi-condensed/files/barlow-semi-condensed-latin-600-normal.woff2?inline';

export const EXPORT_FONT_FACE_CSS = [
  "@font-face{font-family:'Barlow Semi Condensed';font-style:normal;font-weight:500;font-display:block;src:url('" +
    font500 +
    "') format('woff2');}",
  "@font-face{font-family:'Barlow Semi Condensed';font-style:normal;font-weight:600;font-display:block;src:url('" +
    font600 +
    "') format('woff2');}",
].join('');
