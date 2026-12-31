// Utility to safely escape HTML, render textbook-grade math notation, and wrap
// math expressions, negative numbers, and filenames in LTR bidi isolation so RTL
// Hebrew prose never reverses equations or flips minus signs or punctuation.

import {
  escapeHtml as _escapeHtml,
  renderMathTextHtml,
  renderFormulaHtml,
  renderFormulaDisplayHtml,
  renderPlainMathText
} from './math-render.js';

let activeCourseId = '';

export function setRenderCourseContext(courseId) {
  activeCourseId = courseId ? String(courseId) : '';
}

export function getRenderCourseContext() {
  return activeCourseId;
}

export function escapeHtml(str) {
  return _escapeHtml(str);
}

export function formatRtlSafeHtml(rawText, opts = {}) {
  const courseId = opts.courseId !== undefined ? opts.courseId : activeCourseId;
  return renderMathTextHtml(rawText, { ...opts, courseId });
}

export function formatMathFormulaHtml(rawFormula, opts = {}) {
  const courseId = opts.courseId !== undefined ? opts.courseId : activeCourseId;
  return renderFormulaHtml(rawFormula, { ...opts, courseId });
}

export function formatFormulaDisplayHtml(rawFormula, opts = {}) {
  const courseId = opts.courseId !== undefined ? opts.courseId : activeCourseId;
  return renderFormulaDisplayHtml(rawFormula, { ...opts, courseId });
}

// Wrap a filename (optionally followed by a Hebrew parenthetical note) for clean display
export function formatFilenameHtml(rawValue) {
  const str = String(rawValue);
  // Separate optional trailing parenthetical e.g. "נוסחאון_תשפו.doc.pdf (עמ׳ 2)"
  const parenMatch = str.match(/^(.+?)(\s*\([^)]+\))$/);
  const filename = parenMatch ? parenMatch[1] : str;
  const noteHtml = parenMatch ? ` ${formatRtlSafeHtml(parenMatch[2].trim())}` : '';

  const safe = escapeHtml(filename);
  const hasHebrew = /[\u0590-\u05ff]/.test(filename);
  if (!hasHebrew) {
    return `<bdi dir="ltr" class="ltr-inline">${safe}</bdi>${noteHtml}`;
  }

  // Keep trailing ASCII date + extension (e.g. "18.10.26.pdf" or "doc.pdf") cleanly separated from the RTL base
  const dateTailMatch = safe.match(/([\d.]+\.(?:doc\.pdf|pdf|pptx|docx|csv|xlsx|txt|py|R|md))$/i);
  if (dateTailMatch) {
    const tail = dateTailMatch[1];
    const base = safe.slice(0, safe.length - tail.length);
    return `<span class="filename-he">${base}<bdi dir="ltr" class="ltr-ext">${tail}</bdi></span>${noteHtml}`;
  }
  const extMatch = safe.match(/\.((?:doc\.pdf|pdf|pptx|docx|csv|xlsx|txt|py|R|md))$/i);
  if (extMatch) {
    const ext = extMatch[1];
    const base = safe.slice(0, safe.length - extMatch[0].length);
    return `<span class="filename-he">${base}.<bdi dir="ltr" class="ltr-ext">${ext}</bdi></span>${noteHtml}`;
  }
  return `<bdi dir="rtl">${safe}</bdi>${noteHtml}`;
}

// Unicode LRI..PDI isolation + clean Unicode math symbols for plain-text contexts like <option>
export function isolateLtrPlain(text, opts = {}) {
  const courseId = opts.courseId !== undefined ? opts.courseId : activeCourseId;
  return renderPlainMathText(text, { ...opts, courseId });
}
