// Utility to safely escape HTML and wrap math expressions, negative numbers,
// and English technical terms in LTR bidi isolation so RTL Hebrew prose never
// reverses equations or flips minus signs.

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Wrap math/LTR snippets inside <bdi dir="ltr" class="ltr-math">...</bdi>
// Careful NOT to capture Hebrew prefix hyphens like ה-150, ל-0, כ-95%, מ-100%,
// and always leave surrounding spaces/punctuation outside <bdi>.
const LTR_TOKEN_RE = /(?:\b(?:x̄'|x̄_Z|x̄|x'|Md'|Md|Mo'|Mo|S_Z|S'|S|V'|V|Q1|Q3|IQR|C_\d+|Z|b|a|n|f)\s*(?:=|≠|<|>|≤|≥|·)\s*[^\u0590-\u05ff,;:!?()\[\]\s]+(?:\s*[+\-−·/]\s*[^\u0590-\u05ff,;:!?()\[\]\s]+)*|\|(?:[+\-−]?\d+(?:\.\d+)?|[a-zA-Z])\s*\|\s*(?:=\s*\d+(?:\.\d+)?)?|\([\-−]\d+(?:\.\d+)?\)\s*²\s*(?:=\s*\d+(?:\.\d+)?)?|(?<![\u0590-\u05ff])[\-−]\d+(?:\.\d+)?\s*·\s*[A-Za-z̄']+(?:\s*[+\-−]\s*\d+(?:\.\d+)?)?|\d+\s*·\s*[A-Za-z̄']+(?:\s*[+\-−]\s*\d+(?:\.\d+)?)?|b²\s*·\s*V|n-1|\([A-Za-z0-9\-+·/\s'̄²=|]+\)|(?<![\u0590-\u05ff])[+\-−]\d+(?:\.\d+)?%?(?![\u0590-\u05ff]))/g;

export function formatRtlSafeHtml(rawText) {
  const escaped = escapeHtml(rawText);
  return escaped.replace(LTR_TOKEN_RE, (match) => {
    const trimmed = match.trim();
    if (!trimmed) return match;
    const leadMatch = match.match(/^(\s+)/);
    const trailMatch = match.match(/([.,;:\s]+)$/);
    const lead = leadMatch ? leadMatch[1] : '';
    const trail = trailMatch ? trailMatch[1] : '';
    const core = match.slice(lead.length, match.length - trail.length);
    if (!core) return match;
    return `${lead}<bdi dir="ltr" class="ltr-math">${core}</bdi>${trail}`;
  });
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

// Unicode LRI..PDI isolation for plain-text contexts like <option>
export function isolateLtrPlain(text) {
  const s = String(text);
  if (/^[\s0-9a-zA-Z+\-−·.,=()²|_/x̄'MdMoSVQ]+$/.test(s)) {
    return `\u2066${s}\u2069`;
  }
  return s;
}
