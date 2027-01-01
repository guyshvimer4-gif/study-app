// Offline textbook-grade mathematical notation renderer & RTL-safe bidi isolator.
// Works 100% locally without external CDNs, preserves Python/R code & linguistics notation,
// and prevents RTL flipping of equations, minus signs, matrices, and punctuation.

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const CODE_COURSES = new Set(['6141', '51033']);
const LINGUISTICS_COURSES = new Set(['6112']);
const SET_REAL_COURSES = new Set(['6116']);

const UPRIGHT_FUNCS = new Set([
  'det', 'dim', 'rank', 'Null', 'Col', 'Row', 'Span', 'span', 'tr', 'diag',
  'cos', 'sin', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan',
  'ln', 'log', 'exp', 'cov', 'Cov', 'Var', 'SD', 'SE', 'IQR', 'MAD', 'Mo', 'Md',
  'min', 'max', 'count', 'gcd', 'lcm', 'mod', 'lim', 'sup', 'inf', 'arg',
  'MP', 'MT', 'RREF', 'PMI', 'DIC', 'AIC', 'BIC', 'SES', 'RL', 'PCR', 'DNA', 'RNA',
  'ATP', 'ADP', 'mV', 'ms', 'nm', 'nt', 'bp', 'Hz', 'kHz', 'MHz', 'mM', 'uM'
]);

const GREEK_MAP = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  theta: 'θ',
  lambda: 'λ',
  mu: 'μ',
  pi: 'π',
  sigma: 'σ',
  tau: 'τ',
  eta: 'η',
  omega: 'ω',
  phi: 'φ',
  psi: 'ψ',
  rho: 'ρ',
  Delta: 'Δ',
  Sigma: 'Σ',
  Omega: 'Ω',
  Lambda: 'Λ',
  Theta: 'Θ',
  Pi: 'Π'
};

const SUP_UNICODE = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
  'n': 'ⁿ', 'i': 'ⁱ', 'T': 'ᵀ', 't': 'ᵗ', 'k': 'ᵏ', 'm': 'ᵐ',
  'a': 'ᵃ', 'b': 'ᵇ', 'c': 'ᶜ', 'd': 'ᵈ', 'x': 'ˣ', 'y': 'ʸ',
  '⊥': '⊥'
};

const SUB_UNICODE = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', '−': '₋', '=': '₌', '(': '₍', ')': '₎',
  'a': 'ₐ', 'e': 'ₑ', 'h': 'ₕ', 'i': 'ᵢ', 'j': 'ⱼ', 'k': 'ₖ',
  'l': 'ₗ', 'm': 'ₘ', 'n': 'ₙ', 'o': 'ₒ', 'p': 'ₚ', 'r': 'ᵣ',
  's': 'ₛ', 't': 'ₜ', 'u': 'ᵤ', 'v': 'ᵥ', 'x': 'ₓ'
};

function toUnicodeScript(str, map) {
  let out = '';
  for (const ch of str) {
    if (!map[ch]) return null;
    out += map[ch];
  }
  return out;
}

function getCourseMode(courseId, explicitMode) {
  if (explicitMode) return explicitMode;
  if (CODE_COURSES.has(courseId)) return 'code';
  if (LINGUISTICS_COURSES.has(courseId)) return 'linguistics';
  return 'math';
}

function findMatchingDelim(str, openIdx, openCh, closeCh) {
  let depth = 0;
  for (let i = openIdx; i < str.length; i++) {
    if (str[i] === openCh) depth += 1;
    else if (str[i] === closeCh) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitTopLevel(str, sep) {
  const parts = [];
  let depthParen = 0;
  let depthBrack = 0;
  let depthBrace = 0;
  let start = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '(') depthParen++;
    else if (ch === ')') depthParen = Math.max(0, depthParen - 1);
    else if (ch === '[') depthBrack++;
    else if (ch === ']') depthBrack = Math.max(0, depthBrack - 1);
    else if (ch === '{') depthBrace++;
    else if (ch === '}') depthBrace = Math.max(0, depthBrace - 1);
    else if (ch === sep && depthParen === 0 && depthBrack === 0 && depthBrace === 0) {
      parts.push(str.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(str.slice(start));
  return parts;
}

// Parse balanced [[r1c1, r1c2], [r2c1, r2c2]] matrix literals
function replaceMatrices(str, stash, opts) {
  let out = '';
  let i = 0;
  while (i < str.length) {
    if (str[i] === '[' && str.slice(i + 1).trimStart().startsWith('[')) {
      const end = findMatchingDelim(str, i, '[', ']');
      if (end > i + 3) {
        const inner = str.slice(i + 1, end).trim();
        const rawRows = splitTopLevel(inner, ',').map((r) => r.trim()).filter(Boolean);
        const allBracketed = rawRows.length >= 1 && rawRows.every((r) => r.startsWith('[') && r.endsWith(']'));
        if (allBracketed) {
          const parsedRows = rawRows.map((r) => splitTopLevel(r.slice(1, -1), ',').map((c) => c.trim()));
          const colCount = parsedRows[0].length;
          // For single-row matrices require >= 2 columns so [[A]_B] is never misread as a 1x1 matrix
          const validShape = (rawRows.length >= 2 && colCount >= 1) || (rawRows.length === 1 && colCount >= 2);
          const rectangular = validShape && parsedRows.every((r) => r.length === colCount);
          const looksQuotedString = parsedRows.some((r) => r.some((c) => /^['"]/.test(c)));
          if (rectangular && !looksQuotedString) {
            const cellsHtml = parsedRows
              .flat()
              .map((cell) => `<span class="mmat-cell">${typesetMathCore(cell, { ...opts, inCell: true })}</span>`)
              .join('');
            const html = `<span class="mmat" role="math" aria-label="${escapeHtml(str.slice(i, end + 1))}"><span class="mmat-grid" style="grid-template-columns:repeat(${colCount},auto)">${cellsHtml}</span></span>`;
            out += stash(html);
            i = end + 1;
            continue;
          }
        }
      }
    }
    out += str[i];
    i += 1;
  }
  return out;
}

// Parse balanced sqrt(...) calls
function replaceSqrt(str, stash, opts) {
  let out = '';
  let i = 0;
  while (i < str.length) {
    const rest = str.slice(i);
    if (rest.startsWith('sqrt(') && (i === 0 || !/[A-Za-z0-9_.]/.test(str[i - 1]))) {
      const openIdx = i + 4;
      const closeIdx = findMatchingDelim(str, openIdx, '(', ')');
      if (closeIdx > openIdx) {
        const inside = str.slice(openIdx + 1, closeIdx);
        const innerHtml = typesetMathCore(inside, opts);
        const html = `<span class="msqrt"><span class="msqrt-rad" aria-hidden="true">√</span><span class="msqrt-body">${innerHtml}</span></span>`;
        out += stash(html);
        i = closeIdx + 1;
        continue;
      }
    }
    out += str[i];
    i += 1;
  }
  return out;
}

// Parse sum_{lower}^{upper}, sum_{lower}^upper, sum_j, and standalone sum before math
function replaceSummations(str, stash, opts) {
  let s = str;
  // sum_{lower}^{upper} or sum_{lower}^u
  s = s.replace(/\bsum_\{([^}]+)\}\^(?:\{([^}]+)\}|([A-Za-z0-9]+))/g, (_, lo, hiB, hiS) => {
    const hi = hiB !== undefined ? hiB : hiS;
    const html = `<span class="msum"><span class="msum-top">${typesetMathCore(hi, opts)}</span><span class="msum-sym">∑</span><span class="msum-bot">${typesetMathCore(lo, opts)}</span></span>`;
    return stash(html);
  });
  // sum_{lower}
  s = s.replace(/\bsum_\{([^}]+)\}/g, (_, lo) => {
    const html = `<span class="msum"><span class="msum-sym">∑</span><span class="msum-bot">${typesetMathCore(lo, opts)}</span></span>`;
    return stash(html);
  });
  // sum_j
  s = s.replace(/\bsum_([A-Za-z0-9]+)/g, (_, lo) => {
    const html = `<span class="mop">∑</span><sub>${typesetMathCore(lo, opts)}</sub>`;
    return stash(html);
  });
  // standalone sum before math variable/paren (not sum_by_category)
  s = s.replace(/\bsum(?=\s*(?:\(|[A-Za-z0-9]))/g, () => stash('<span class="mop">∑</span>'));
  return s;
}

// Replace clean stacked fractions inside math chunks
function replaceFractions(str, stash, opts) {
  let s = str;
  // (num/den) with small integer numerator/denominator (never 4-digit years or 0/1 prose)
  // Preserve outer parentheses when followed by exponent '^' so (3/4)^2 keeps grouping!
  s = s.replace(/\(([+\-−]?\d{1,3})\s*\/\s*(\d{1,3})\)(\^)?/g, (full, num, den, caret) => {
    const nVal = Number(num.replace('−', '-'));
    const dVal = Number(den);
    if (dVal === 0 || (nVal === 0 && dVal === 1)) return full;
    const neg = num.startsWith('-') || num.startsWith('−');
    const cleanNum = num.replace(/^[+\-−]/, '');
    const sign = neg ? '−' : '';
    const fracHtml = `${sign}<span class="mfrac"><span class="mnum">${cleanNum}</span><span class="sr-only">/</span><span class="mden">${den}</span></span>`;
    if (caret) {
      return `${stash(`(${fracHtml})`)}^`;
    }
    return stash(fracHtml);
  });

  // Inside matrix cells: bare small numeric fraction like 1/2 or -3/4
  if (opts.inCell) {
    s = s.replace(/(?<![A-Za-z0-9.])([\-−]?\d{1,3})\s*\/\s*(\d{1,3})(?![A-Za-z0-9.])/g, (full, num, den) => {
      if (den === '0') return full;
      const neg = num.startsWith('-') || num.startsWith('−');
      const cleanNum = num.replace(/^[+\-−]/, '');
      const sign = neg ? '−' : '';
      return stash(`${sign}<span class="mfrac"><span class="mnum">${cleanNum}</span><span class="sr-only">/</span><span class="mden">${den}</span></span>`);
    });
  }

  return s;
}

// Format a single inner subscript or superscript body cleanly
function formatScriptBody(raw, opts) {
  return typesetMathCore(raw, { ...opts, inScript: true });
}

// Core math expression typesetter: raw ASCII/Unicode math -> semantic HTML
export function typesetMathCore(rawExpr, opts = {}) {
  const courseId = opts.courseId || '';
  const mode = getCourseMode(courseId, opts.mode);
  const tokens = [];
  const stash = (html) => {
    const idx = tokens.length;
    tokens.push(html);
    return `\uE000${idx}\uE001`;
  };

  let s = String(rawExpr);

  // 1. Matrices (non-code courses only)
  if (mode !== 'code') {
    s = replaceMatrices(s, stash, opts);
  }

  // 2. Summations (sum_{...}^{...}, sum_j, sum ...)
  if (mode !== 'code') {
    s = replaceSummations(s, stash, opts);
  }

  // 3. Square roots: sqrt(...)
  if (mode !== 'code') {
    s = replaceSqrt(s, stash, opts);
  }

  // 4. Stacked fractions: (3/4), (1/2), matrix cell 1/2
  if (mode !== 'code') {
    s = replaceFractions(s, stash, opts);
  }

  // 5. Combined superscript + subscript on same base: P^B_C, [A]_B^k, x_1^2, ||v_i||^2, σ_x^2, ŷ_i^2
  if (mode !== 'code') {
    // Base^Sup_Sub (e.g. P^B_C, P^E_B)
    s = s.replace(/([A-Za-z][\u0302\u0304\u0303]?|[ŷẑŵ\u0370-\u03ff\uE001\)\]])\^(?:\{([^}]+)\}|([A-Za-z0-9+\-−⊥]+))_(?:\{([^}]+)\}|([A-Za-z0-9,]+))/g,
      (_, base, supB, supS, subB, subS) => {
        const supTxt = supB !== undefined ? supB : supS;
        const subTxt = subB !== undefined ? subB : subS;
        const supHtml = formatScriptBody(supTxt === 'perp' ? '⊥' : supTxt, opts);
        const subHtml = formatScriptBody(subTxt, opts);
        return `${base}${stash(`<span class="msubsup"><sup>${supHtml}</sup><sub>${subHtml}</sub></span>`)}`;
      }
    );

    // Base_Sub^Sup (e.g. x_1^2, [A]_B^k, a_i^2, σ_x^2, ŷ_i^2)
    s = s.replace(/([A-Za-z][\u0302\u0304\u0303]?|[ŷẑŵ\u0370-\u03ff\uE001\)\]])_(?:\{([^}]+)\}|([A-Za-z0-9,]+))\^(?:\{([^}]+)\}|([A-Za-z0-9+\-−⊥]+))/g,
      (_, base, subB, subS, supB, supS) => {
        const subTxt = subB !== undefined ? subB : subS;
        const supTxt = supB !== undefined ? supB : supS;
        const supHtml = formatScriptBody(supTxt === 'perp' ? '⊥' : supTxt, opts);
        const subHtml = formatScriptBody(subTxt, opts);
        return `${base}${stash(`<span class="msubsup"><sup>${supHtml}</sup><sub>${subHtml}</sub></span>`)}`;
      }
    );
  }

  // 6. Blackboard bold number sets in 6116 (and R^n / R_{<n} anywhere in math mode)
  if (mode !== 'code') {
    // R^n, R^2, R^3, R_{<n}[x] -> ℝ^n, ℝ_{<n}[x]
    s = s.replace(/(?<![A-Za-z0-9_])R(?=(?:\^|_\{<))/g, () => stash('<span class="mbb">ℝ</span>'));
    if (SET_REAL_COURSES.has(courseId) || opts.setNotation) {
      // Explicit set-theory chains & membership targets: in R, not in N, subset Z, N = {1, 2, ...}
      s = s.replace(/(?<=(?:\bin|\bnot\s+in|\bsubset|\bsubseteq|∈|∉|⊂|⊆)\s+)([RNZQ])(?![A-Za-z0-9_])/g, (_, ch) => {
        const bb = { R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ' }[ch];
        return stash(`<span class="mbb">${bb}</span>`);
      });
      s = s.replace(/(?<![A-Za-z0-9_])([RNZQ])(?=\s+(?:subset|subseteq|⊂|⊆))/g, (_, ch) => {
        const bb = { R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ' }[ch];
        return stash(`<span class="mbb">${bb}</span>`);
      });
      s = s.replace(/(?<![A-Za-z0-9_])N(?=\s*=\s*\{1)/g, () => stash('<span class="mbb">ℕ</span>'));
    }
  }

  // 7. Standalone braced & simple superscripts
  if (mode !== 'code') {
    // ^{...}
    s = s.replace(/\^\{([^}]+)\}/g, (_, body) => stash(`<sup>${formatScriptBody(body, opts)}</sup>`));
    // ^perp -> ⊥ superscript
    s = s.replace(/\^perp\b/g, () => stash('<sup>⊥</sup>'));
    // ^T, ^2, ^n, ^k, ^-1, etc. (including Greek/hat/bar bases)
    s = s.replace(/(?<=[A-Za-z0-9\)\]\|\u0302\u0304\u0303ŷẑŵ\u0370-\u03ff\uE001])\^([\-−+]?[A-Za-z0-9]+)/g, (_, body) =>
      stash(`<sup>${formatScriptBody(body, opts)}</sup>`)
    );
  }

  // 8. Standalone braced & simple subscripts (including Greek word subscripts like V_lambda and hat/bar/Greek bases)
  if (mode !== 'code') {
    // _{...}
    s = s.replace(/_\{([^}]+)\}/g, (_, body) => stash(`<sub>${formatScriptBody(body, opts)}</sub>`));
    // Greek-word subscripts: V_lambda, c_alpha, etc.
    s = s.replace(/([A-Za-z][\u0302\u0304\u0303]?|[ŷẑŵ\u0370-\u03ff\]\|])_(alpha|beta|gamma|delta|epsilon|theta|lambda|mu|pi|sigma|tau|eta|omega|phi|psi|rho)(?![A-Za-z0-9_])/g,
      (_, base, gword) => `${base}${stash(`<sub>${GREEK_MAP[gword] || gword}</sub>`)}`
    );
    // Simple subscripts: x_1, a_i, S_x, r_s, I_n, R_1, w_ij, V_t, X_max, N_new, V_CMD, V_m, E_ion, x̄_Z, ẑ_y, ŷ_i, λ_1, [v]_C
    // In linguistics mode, skip vowel_vowel phonology environments like a_a, o_u, e_o
    s = s.replace(/([A-Za-z][\u0302\u0304\u0303]?|[ŷẑŵ\u0370-\u03ff\]\|])_([A-Za-z0-9]{1,4})\b/g, (full, base, sub) => {
      if (mode === 'linguistics' && /^[aeiou]$/.test(base) && /^[aeiou]$/.test(sub)) {
        return full;
      }
      return `${base}${stash(`<sub>${formatScriptBody(sub, opts)}</sub>`)}`;
    });
  }

  // 9. Norms ||...|| -> ‖...‖
  if (mode !== 'code') {
    s = s.replace(/\|\|/g, '‖');
  }

  // 10. Set-theory, logic & Greek keywords (inside math chunks only!)
  if (mode !== 'code') {
    s = s.replace(/\bnot\s+in\b/g, '∉');
    // 'in' -> ∈ only between math token and set/space/blackboard/interval token
    s = s.replace(/(?<=[A-Za-z0-9\)\]\u0370-\u03ff\uE001])\s+\bin\b\s+(?=[A-Z\uE000\{]|\[[\s0-9A-Za-z\u0370-\u03ff+\-−.,∞π/]+\])/g, ' ∈ ');
    s = s.replace(/\bsubseteq\b/g, '⊆');
    s = s.replace(/\bsubset\b/g, '⊂');
    s = s.replace(/\bcap\b/g, '∩');
    s = s.replace(/\bcup\b/g, '∪');
    s = s.replace(/\bempty\b/g, '∅');
    s = s.replace(/\bperp\b/g, '⊥');
    if (courseId === '6110') {
      s = s.replace(/\bnot\s+(?=[A-Z]\b)/g, '¬');
      s = s.replace(/~(?=[A-Z]\b)/g, '¬');
    }

    // Greek letter names -> Unicode symbols
    s = s.replace(/\b(alpha|beta|gamma|delta|epsilon|theta|lambda|mu|pi|sigma|tau|eta|omega|phi|psi|rho)\b/g, (m) => {
      if (mode === 'linguistics' && m === 'pi') return m;
      return GREEK_MAP[m] || m;
    });
  }

  // 11. Operators, arrows, comparisons, dimensions, multiplication, minus
  s = s.replace(/<=>/g, '⇔');
  s = s.replace(/=>/g, '⇒');
  s = s.replace(/<->/g, '↔');
  s = s.replace(/->/g, '→');
  if (mode !== 'code') {
    s = s.replace(/(^|\s)<-(?=\s|$)/g, '$1←');
    // Logical turnstile ONLY when standalone (surrounded by start/end or whitespace), NEVER inside |-3| or ||-3v||!
    s = s.replace(/(^|\s)\|-(?=\s|$)/g, '$1⊢');
    s = s.replace(/!=/g, '≠');
    s = s.replace(/<=/g, '≤');
    s = s.replace(/>=/g, '≥');
    s = s.replace(/\+-/g, '±');
    s = s.replace(/\.\.\./g, '…');
    // Matrix dimensions: m x n, 3 x 3, 2 x 4, m x (n+1)
    s = s.replace(/(?<=\b(?:[0-9]+|[mnkpr]))\s+x\s+(?=(?:[0-9]+|[mnkpr]|\())/g, ' × ');
    // Multiplication '*' -> crisp middle dot
    s = s.replace(/\s*\*\s*/g, () => stash('<span class="mdot">·</span>'));
    // Equivalence ~ between uppercase matrices (A ~ I_n)
    s = s.replace(/(?<=[A-Z\uE001])\s+~\s+(?=[A-Z\uE000])/g, ' ∼ ');
    // Typographic minus: unary or binary '-' (including inside |−3| and ‖−3v‖, never inside English hyphenated words)
    s = s.replace(/(^|[\s(\[{=,+≤≥≠<>·×→←↔⇒⇔∈∉⊂∩∪|‖;:])-(?=\s*[A-Za-z0-9(\[\u0370-\u03ffŷẑŵ\uE000√‖])/g, '$1−');
    s = s.replace(/(?<=[A-Za-z0-9\)\]\|\|‖\u0302\u0304\u0303ŷẑŵ\u0370-\u03ff\uE001²³⁰¹])\s+-\s+(?=[A-Za-z0-9(\[\u0370-\u03ffŷẑŵ\uE000√‖])/g, ' − ');
    // Tight binary minus inside scripts (e.g. n-1, p-1)
    if (opts.inScript) {
      s = s.replace(/-/g, '−');
    }
  }

  // 12. Italicize single-letter math variables (keep combining macron/hat x̄/ȳ/x̂/ŷ/ẑ intact, keep upright functions/digits/sets)
  if (mode !== 'code' && !opts.inScript) {
    s = s.replace(/(?<![A-Za-z0-9_])([A-Za-z]+[\u0302\u0304\u0303]?|[ŷẑŵ])(?![A-Za-z0-9_])/g, (word, _, offset) => {
      if (UPRIGHT_FUNCS.has(word)) {
        return stash(`<span class="mfn">${word}</span>`);
      }
      const isSingleVar = word.length === 1 || (word.length === 2 && word.charCodeAt(1) >= 0x0300 && word.charCodeAt(1) <= 0x036f);
      if (isSingleVar) {
        const after = s.slice(offset + word.length);
        const before = s.slice(0, offset);
        if (/^\s+[A-Za-z]{2,}/.test(after) && !UPRIGHT_FUNCS.has((after.match(/^\s+([A-Za-z]+)/) || [])[1])) {
          return word;
        }
        if (/[A-Za-z]{2,}\s+$/.test(before)) {
          return word;
        }
        return stash(`<var class="mvar">${word}</var>`);
      }
      return word;
    });
  }

  // 13. Escape remaining plain text and restore stashed HTML placeholders recursively
  let html = escapeHtml(s);
  // Restore multiple passes in case of nested stashes
  let guard = 0;
  while (html.includes('\uE000') && guard < 12) {
    html = html.replace(/\uE000(\d+)\uE001/g, (_, idx) => tokens[Number(idx)] || '');
    guard += 1;
  }
  return html;
}

// Detect whether a non-Hebrew segment actually contains math notation worth typesetting
const MATH_SIG_RE = /(?:[=≠≤≥<>±≈∼∑√∈∉⊂⊆∩∪∅⊥‖⊢⇒⇔→←↔]|!=|<=|>=|=>|<=>|<->|->|(?:^|\s)\|-(?=\s|$)|\^|\bsqrt\(|\bsum(?:_|\s)|\[\s*\[|\b(?:det|dim|rank|Null|Col|Row|Span|cov|Var|cos|sin|ln|log)\s*\(|\b(?:not\s+in|subset|cap|cup|empty|perp|alpha|beta|gamma|delta|lambda|theta|tau|pi)\b|(?<![A-Za-z])(?:[a-z0-9\)\]\u0370-\u03ff]|theta|alpha|beta|gamma|delta|lambda|mu|sigma|tau|phi|psi|omega)\s+in\s+(?:[A-Zℝℕℤℚ\{](?![a-z])|\[[\s0-9A-Za-z\u0370-\u03ff+\-−.,∞π/]+\])|[A-Za-zŷẑŵ\u0370-\u03ff\]]_[A-Za-z0-9\{]|\(\d{1,3}\/\d{1,3}\)|[A-Za-z0-9\)]\s*\*\s*[A-Za-z0-9\(]|\|[A-Za-z0-9_\-−\.]+\||\{[^}]*[:,][^}]*\}|\b[0-9mnk]\s+x\s+(?:[0-9mnk]|\()|[x̄ȳŷẑŵ]|(?<![A-Za-z])[\-−]\d+(?:\.\d+)?)/;

function hasHebrew(str) {
  return /[\u0590-\u05ff]/.test(str);
}

// Check if a segment is primarily English prose (e.g. "Linear Equation", "Atir, Wald & Epley, 2022")
function isEnglishProseSegment(seg) {
  const words = seg.match(/[A-Za-z]{3,}/g) || [];
  const mathWords = new Set(['det', 'dim', 'rank', 'Null', 'Col', 'Row', 'Span', 'span', 'sqrt', 'sum', 'cap', 'cup', 'not', 'subset', 'subseteq', 'empty', 'perp', 'alpha', 'beta', 'gamma', 'delta', 'lambda', 'theta', 'sigma', 'tau', 'cos', 'sin', 'tan', 'log', 'exp', 'cov', 'Var', 'min', 'max', 'count', 'mod', 'lim', 'new', 'CMD', 'max', 'min']);
  const nonMathWords = words.filter((w) => !mathWords.has(w));
  if (nonMathWords.length >= 2 && !/[=^_∑√∈∉⊂∩∪∅⊥‖⇒⇔→↔*]|!=|<=|>=|\[\s*\[/.test(seg)) {
    return true;
  }
  return false;
}

// Safely render inline Markdown emphasis (**bold** / *italic*) on Hebrew prose without touching
// Python exponentiation (**), R significance stars (**), or linguistics ungrammaticality markers ('*word').
const HE_BOLD_RE = /\*\*([\u0590-\u05ff][^*\n<>]{0,80}?[\u0590-\u05ff"״׳)])\*\*/g;
const HE_EM_RE = /(?<![\w*'"׳״])\*([\u0590-\u05ff][^*\n<>'"]{0,80}?[\u0590-\u05ff"״׳)])\*(?![\w*])/g;

function applyHebrewEmphasisHtml(html) {
  if (!html || !html.includes('*')) return html;
  return html
    .replace(HE_BOLD_RE, '<strong>$1</strong>')
    .replace(HE_EM_RE, '<em>$1</em>');
}

function stripHebrewEmphasisPlain(str) {
  if (!str || !str.includes('*')) return str;
  return str
    .replace(HE_BOLD_RE, '$1')
    .replace(HE_EM_RE, '$1');
}

// Format a single line of mixed Hebrew + math text
function formatLine(line, opts) {
  const courseId = opts.courseId || '';
  const mode = getCourseMode(courseId, opts.mode);
  const trimmed = line.trim();
  if (!trimmed) return '';

  // Pure non-Hebrew line that looks like math (e.g., option "sqrt(7)*x_1 - (3/4)*x_2 + 0*x_3 = -11" or "3*x_1 - 2*x_2 = 13")
  if (!hasHebrew(trimmed) && !isEnglishProseSegment(trimmed)) {
    const looksLikePureMath = MATH_SIG_RE.test(trimmed) ||
      /^[\s0-9A-Za-z+\-−·.,=()\[\]{}|_/\\^'̄²³⁰¹⁺⁻]+$/.test(trimmed);
    if (looksLikePureMath && mode !== 'code') {
      return `<span class="math-expr" dir="ltr">${typesetMathCore(trimmed, opts)}</span>`;
    }
    if (looksLikePureMath && mode === 'code') {
      return `<bdi dir="ltr" class="ltr-math">${escapeHtml(trimmed)}</bdi>`;
    }
  }

  // Code courses (6141 Python / 51033 R): preserve code identifiers cleanly, only isolate LTR expressions & convert prose arrows
  if (mode === 'code') {
    return formatCodeCourseLine(line);
  }

  // Mixed Hebrew + math line:
  // Tokenize into alternating Hebrew prose runs (including Hebrew prefix hyphens like ב-, ל-, מ-, ה-, ו-, ש-, כ-, כש-
  // before Latin/digits/Greek/math symbols OR spaces like "ו-   Av") and non-Hebrew runs.
  const pieces = [];
  const re = /([\u0590-\u05ff][\u0590-\u05ff"'״׳־]*(?:(?:[\s,.:;!?()""״׳–—]+|[-־](?=[\u0590-\u05ff]))[\u0590-\u05ff][\u0590-\u05ff"'״׳־]*)*(?:[-־](?=[A-Za-z0-9(\[{√‖\u0370-\u03ff\u2200-\u22ffŷẑŵ]|\s+[A-Za-z\u0370-\u03ff(\[√]))?)/g;
  let lastIdx = 0;
  let m;
  while ((m = re.exec(line)) !== null) {
    if (m.index > lastIdx) {
      pieces.push({ kind: 'other', text: line.slice(lastIdx, m.index) });
    }
    pieces.push({ kind: 'he', text: m[0] });
    lastIdx = re.lastIndex;
  }
  if (lastIdx < line.length) {
    pieces.push({ kind: 'other', text: line.slice(lastIdx) });
  }

  let out = '';
  for (let idx = 0; idx < pieces.length; idx++) {
    const p = pieces[idx];
    if (p.kind === 'he') {
      out += escapeHtml(p.text);
      continue;
    }

    // Separate leading/trailing whitespace & outer sentence punctuation from the core LTR chunk
    let raw = p.text;
    const prevHe = idx > 0 && pieces[idx - 1].kind === 'he' ? pieces[idx - 1].text : '';
    // Guard: if a Hebrew word ended right before a bare '-' (no space), keep that hyphen as Hebrew prefix punctuation!
    if (prevHe && /[\u0590-\u05ff]$/.test(prevHe) && raw.startsWith('-')) {
      out += '-';
      raw = raw.slice(1);
      if (!raw) continue;
    }
    const leadM = raw.match(/^([\s,;:—–·•"״׳'«»]+)/);
    const trailM = raw.match(/([\s.,;:!?…—–"״׳'«»]+)$/);
    let lead = leadM ? leadM[1] : '';
    let trail = trailM ? trailM[1] : '';
    let core = raw.slice(lead.length, raw.length - trail.length);

    if (!core) {
      out += escapeHtml(raw);
      continue;
    }

    // Check if core is a single-letter set symbol R/N/Z/Q in 6116 preceded by Hebrew context (מעל R, ב-N, מ-R, ל-R, הממשיים R)
    if (SET_REAL_COURSES.has(courseId) && /^[RNZQ]$/.test(core)) {
      const isSetCtx = /(?:מעל|ממשיים|טבעיים|שלמים|רציונליים|קבוצת|ב-|ל-|מ-|ו-|ש-)\s*$/.test(prevHe);
      if (isSetCtx) {
        const bb = { R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ' }[core];
        out += `${escapeHtml(lead)}<bdi dir="ltr" class="math-inline"><span class="mbb">${bb}</span></bdi>${escapeHtml(trail)}`;
        continue;
      }
    }

    // Check if core is a single math variable surrounded by Hebrew (e.g. "המטריצה A", "A הפיכה", "וקטור v", "ש-a")
    const nextHe = idx + 1 < pieces.length && pieces[idx + 1].kind === 'he' ? pieces[idx + 1].text : '';
    if (/^[A-Za-z]$/.test(core)) {
      const mathVarBefore = /(?:מטריצ[הת]|וקטור|סקלר|משתנ[הי]|פרמטר|ממד|בסיס|מרחב|קבוצ[הת]|שורת|עמודת|ערך|מקדם|דרג[הת]|פונקצי[הת]|איבר|ב-|ל-|מ-|ש-|ו-|ה-)\s*$/.test(prevHe);
      const mathVarAfter = /^\s*(?:הפיכ[הת]|סימטרי[ת]?|לכסינ[הת]|אורתוגונלי[ת]?|שקול[הת]|מוכל[הת]|פורש[הת]|בת״ל|פותר|ו-)/.test(nextHe);
      if (mathVarBefore || mathVarAfter) {
        out += `${escapeHtml(lead)}<bdi dir="ltr" class="math-inline"><var class="mvar">${escapeHtml(core)}</var></bdi>${escapeHtml(trail)}`;
        continue;
      }
    }

    // Pure arrow/relation separator between Hebrew clauses (e.g., "כל ההנחות אמיתיות -> המסקנה")
    if (/^(?:<=>|=>|<->|->|\|-|!=|<=|>=)$/.test(core)) {
      const symMap = { '<=>': '⇔', '=>': '⇒', '<->': '↔', '->': '→', '|-': '⊢', '!=': '≠', '<=': '≤', '>=': '≥' };
      out += `${escapeHtml(lead)}<span class="math-op-he">${symMap[core]}</span>${escapeHtml(trail)}`;
      continue;
    }

    // Strip wrapping parens if core starts with '(' and ends with ')' and inner is English prose
    if (isEnglishProseSegment(core)) {
      out += escapeHtml(raw);
      continue;
    }

    // Avoid turning standalone plain numbers attached to Hebrew prefix ("ב-2", "ל-0", "כ-95%") into italic serif unless negative/math
    if (/^\d+(?:\.\d+)?%?$/.test(core)) {
      out += escapeHtml(raw);
      continue;
    }

    // Avoid turning 4-digit year ranges like "(2020/2021)" or "(1980/2007)" or "(0/1)" or "50/50" into math fractions
    if (/^\(?(?:\d{4}\/\d{4}|0\/1|50\/50)\)?$/.test(core)) {
      out += escapeHtml(raw);
      continue;
    }

    // In linguistics mode, skip vowel_vowel phonology environments like "(a_a, o_u, e_o, i_a)"
    if (mode === 'linguistics' && /^[(\s,a-zA-Z_\-)]+$/.test(core) && /\b[aeiou]_[aeiou]\b/.test(core)) {
      out += escapeHtml(raw);
      continue;
    }

    // If core contains math signatures, render as isolated LTR math!
    if (MATH_SIG_RE.test(core)) {
      let extraLead = '';
      let extraTrail = '';
      // Peel orphaned leading ')' and trailing '(' FIRST (e.g. "אורך): ||v|| = sqrt((v, v))" or "A cap B (חיתוך)")
      while (core.startsWith(')') && !hasBalancedParens(core) && countChar(core, ')') > countChar(core, '(')) {
        extraLead += ')';
        core = core.slice(1);
        const sp = core.match(/^([\s:;,.]+)/);
        if (sp) {
          extraLead += sp[1];
          core = core.slice(sp[1].length);
        }
      }
      while (core.endsWith('(') && !hasBalancedParens(core) && countChar(core, '(') > countChar(core, ')')) {
        extraTrail = ' (' + extraTrail;
        core = core.slice(0, -1).trimEnd();
      }
      while (core.startsWith('(') && !hasBalancedParens(core) && countChar(core, '(') > countChar(core, ')')) {
        extraLead += '(';
        core = core.slice(1).trimStart();
      }
      while (core.endsWith(')') && !hasBalancedParens(core) && countChar(core, ')') > countChar(core, '(')) {
        extraTrail = ')' + extraTrail;
        core = core.slice(0, -1).trimEnd();
      }
      // Peel leading/trailing logical arrows connecting adjacent Hebrew clauses (e.g. "A הפיכה <=> A^T הפיכה")
      const arrowSym = { '<=>': '⇔', '=>': '⇒', '<->': '↔', '->': '→', '|-': '⊢' };
      let leadArrowHtml = '';
      let trailArrowHtml = '';
      const leadArrM = core.match(/^(<=>|=>|<->|->|\|-)\s+/);
      if (leadArrM && prevHe) {
        leadArrowHtml = `<span class="math-op-he">${arrowSym[leadArrM[1]]}</span> `;
        core = core.slice(leadArrM[0].length);
      }
      const trailArrM = core.match(/\s+(<=>|=>|<->|->|\|-)$/);
      if (trailArrM && nextHe) {
        trailArrowHtml = ` <span class="math-op-he">${arrowSym[trailArrM[1]]}</span>`;
        core = core.slice(0, core.length - trailArrM[0].length);
      }

      if (!core.trim()) {
        out += `${escapeHtml(lead + extraLead)}${leadArrowHtml}${trailArrowHtml}${escapeHtml(extraTrail + trail)}`;
        continue;
      }
      const rendered = typesetMathCore(core, { ...opts, setNotation: SET_REAL_COURSES.has(courseId) });
      out += `${escapeHtml(lead + extraLead)}${leadArrowHtml}<bdi dir="ltr" class="math-inline">${rendered}</bdi>${trailArrowHtml}${escapeHtml(extraTrail + trail)}`;
      continue;
    }

    // Fallback: normal text (escape cleanly)
    out += escapeHtml(raw);
  }
  return applyHebrewEmphasisHtml(out);
}

function countChar(str, ch) {
  let c = 0;
  for (let i = 0; i < str.length; i++) if (str[i] === ch) c++;
  return c;
}

function hasBalancedParens(str) {
  let d = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === '(') d++;
    else if (str[i] === ')') {
      d--;
      if (d < 0) return false;
    }
  }
  return d === 0;
}

// Conservative LTR isolation for programming courses (6141 Python, 51033 R):
// never alters snake_case identifiers, lists, math.sqrt, math.pi, or R syntax.
const CODE_LTR_RE = /(?:(?<![\u0590-\u05ff])[+\-−]\d+(?:\.\d+)?%?(?![\u0590-\u05ff])|\b[A-Za-z_][A-Za-z0-9_.]*\([^)\u0590-\u05ff]*\)|'(?:\\.|[^'\u0590-\u05ff])*'|"(?:\\.|[^"\u0590-\u05ff])*"|\b\d+\s*(?:\/\/|%|==|!=|<=|>=|\*\*|\^|\*)\s*\d+(?:\s*[+\-*/=<>!^]+\s*\d+)*)/g;

function formatCodeCourseLine(line) {
  let escaped = escapeHtml(line);
  // Render standalone prose arrow " -> " cleanly
  escaped = escaped.replace(/\s-&gt;\s/g, ' → ');
  escaped = escaped.replace(CODE_LTR_RE, (m) => `<bdi dir="ltr" class="ltr-math">${m}</bdi>`);
  return applyHebrewEmphasisHtml(escaped);
}

// Public API 1: Rich HTML rendering for prose, prompts, options, feedback, explanations, tables
export function renderMathTextHtml(rawText, opts = {}) {
  const str = String(rawText ?? '');
  if (!str) return '';
  if (!str.includes('\n')) {
    return formatLine(str, opts);
  }
  const lines = str.split('\n');
  return lines.map((ln) => {
    const trimmed = ln.trim();
    if (!trimmed) return '';
    const html = formatLine(ln, opts);
    // Pure equation line inside multi-line prompt -> block math display line
    if (!hasHebrew(trimmed) && getCourseMode(opts.courseId, opts.mode) !== 'code' && !isEnglishProseSegment(trimmed) && MATH_SIG_RE.test(trimmed)) {
      return `<span class="math-block-line" dir="ltr">${typesetMathCore(trimmed, opts)}</span>`;
    }
    return html;
  }).join('<br>');
}

// Public API 2: Dedicated formula pill / reference cell formatter
export function renderFormulaHtml(rawFormula, opts = {}) {
  const str = String(rawFormula ?? '').trim();
  if (!str) return '';
  const mode = getCourseMode(opts.courseId, opts.mode);
  if (mode === 'code') {
    return `<bdi dir="ltr" class="ltr-inline">${escapeHtml(str)}</bdi>`;
  }
  if (!hasHebrew(str)) {
    return `<span class="math-expr" dir="ltr">${typesetMathCore(str, { ...opts, setNotation: SET_REAL_COURSES.has(opts.courseId) })}</span>`;
  }
  return formatLine(str, { ...opts, setNotation: SET_REAL_COURSES.has(opts.courseId) });
}

// Split a formula into safe top-level clauses (only outside (), [], {}) on " | " or ";  " or ",  "
function splitFormulaClauses(str) {
  const parts = [];
  let depth = 0;
  let start = 0;
  const n = str.length;
  for (let i = 0; i < n; i++) {
    const ch = str[i];
    if (ch === '(' || ch === '[' || ch === '{') { depth++; continue; }
    if (ch === ')' || ch === ']' || ch === '}') { depth = Math.max(0, depth - 1); continue; }
    if (depth !== 0) continue;

    // Match " | " separator (at least 1 space on each side, not "||")
    if (ch === '|' && str[i - 1] !== '|' && str[i + 1] !== '|' && i > start && /\s/.test(str[i - 1]) && /\s/.test(str[i + 1] || '')) {
      const seg = str.slice(start, i).trim();
      if (seg) parts.push(seg);
      start = i + 1;
      continue;
    }
    // Match "; " separator
    if (ch === ';' && /\s/.test(str[i + 1] || '')) {
      const seg = str.slice(start, i).trim();
      if (seg) parts.push(seg);
      start = i + 1;
      continue;
    }
    // Match double-space comma ",  " separator (used in multi-formula linear algebra rows)
    if (ch === ',' && str[i + 1] === ' ' && str[i + 2] === ' ') {
      const seg = str.slice(start, i).trim();
      if (seg) parts.push(seg);
      start = i + 1;
      continue;
    }
  }
  const tail = str.slice(start).trim();
  if (tail) parts.push(tail);
  return parts.length > 0 ? parts : [str];
}

// Public API 2b: Responsive formula-sheet box formatter (wraps RTL prose & multi-clause formulas, scrolls wide atomic equations cleanly on 390px mobile)
export function renderFormulaDisplayHtml(rawFormula, opts = {}) {
  const str = String(rawFormula ?? '').trim();
  if (!str) return '';
  const mode = getCourseMode(opts.courseId, opts.mode);
  const setNotation = SET_REAL_COURSES.has(opts.courseId);

  if (hasHebrew(str)) {
    const clauses = splitFormulaClauses(str);
    const bodyHtml = clauses.length > 1
      ? clauses.map((c) => `<span class="formula-rtl-clause">${formatLine(c, { ...opts, setNotation })}</span>`).join('<span class="formula-clause-sep" aria-hidden="true">|</span>')
      : formatLine(str, { ...opts, setNotation });
    return `
      <div class="formula-box-wrap">
        <div class="formula-pill-box is-rtl" dir="rtl">${bodyHtml}</div>
        <div class="formula-scroll-hint" hidden>↔ גללו אופקית לצפייה בכל הנוסחה</div>
      </div>
    `;
  }

  const clauses = splitFormulaClauses(str);
  const clausesHtml = clauses.map((c) => {
    const inner = mode === 'code'
      ? `<code class="formula-code-expr">${escapeHtml(c)}</code>`
      : `<span class="math-expr" dir="ltr">${typesetMathCore(c, { ...opts, setNotation })}</span>`;
    return `<span class="formula-clause${mode === 'code' ? ' is-code' : ''}" dir="ltr">${inner}</span>`;
  }).join('<span class="formula-clause-sep" aria-hidden="true">·</span>');

  return `
    <div class="formula-box-wrap">
      <div class="formula-pill-box is-ltr${clauses.length > 1 ? ' is-multi' : ''}" dir="ltr">
        <div class="formula-clauses">${clausesHtml}</div>
      </div>
      <div class="formula-scroll-hint" hidden>↔ גללו אופקית לצפייה בכל הנוסחה</div>
    </div>
  `;
}

// Public API 3: Plain-text Unicode math formatter for HTML <option> elements (no HTML tags allowed)
export function renderPlainMathText(rawText, opts = {}) {
  const str = stripHebrewEmphasisPlain(String(rawText ?? ''));
  const mode = getCourseMode(opts.courseId, opts.mode);
  if (mode === 'code') {
    if (/^[\s0-9a-zA-Z+\-−·.,=()²|_/x̄'MdMoSVQ]+$/.test(str)) {
      return `\u2066${str}\u2069`;
    }
    return str;
  }

  let s = str;
  if (SET_REAL_COURSES.has(opts.courseId)) {
    s = s.replace(/(?<![A-Za-z0-9_])R(?=(?:\^|_\{<))/g, 'ℝ');
    s = s.replace(/(?<=(?:\bin|\bnot\s+in|\bsubset|מעל)\s+)([RNZQ])(?![A-Za-z0-9_])/g, (_, ch) => ({ R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ' }[ch]));
  }
  s = s.replace(/\bsqrt\(([^()]+)\)/g, '√($1)');
  s = s.replace(/\bnot\s+in\b/g, '∉');
  s = s.replace(/(?<=[A-Za-z0-9\)\]\u0370-\u03ff])\s+\bin\b\s+(?=[A-Zℝℕℤℚ\{]|\[[\s0-9A-Za-z\u0370-\u03ff+\-−.,∞π/]+\])/g, ' ∈ ');
  s = s.replace(/\bsubseteq\b/g, '⊆');
  s = s.replace(/\bsubset\b/g, '⊂');
  s = s.replace(/\bcap\b/g, '∩');
  s = s.replace(/\bcup\b/g, '∪');
  s = s.replace(/\bempty\b/g, '∅');
  s = s.replace(/\^perp\b/g, '⊥');
  s = s.replace(/\bperp\b/g, '⊥');
  s = s.replace(/\|\|/g, '‖');
  s = s.replace(/<=>/g, '⇔').replace(/=>/g, '⇒').replace(/<->/g, '↔').replace(/->/g, '→');
  s = s.replace(/(^|\s)<-(?=\s|$)/g, '$1←');
  s = s.replace(/(^|\s)\|-(?=\s|$)/g, '$1⊢');
  s = s.replace(/!=/g, '≠').replace(/<=/g, '≤').replace(/>=/g, '≥').replace(/\+-/g, '±');
  s = s.replace(/([A-Za-z\u0370-\u03ff\]])_(alpha|beta|gamma|delta|epsilon|theta|lambda|mu|pi|sigma|tau|eta|omega|phi|psi|rho)(?![A-Za-z0-9_])/g,
    (_, base, gword) => `${base}_${GREEK_MAP[gword] || gword}`
  );
  s = s.replace(/\b(alpha|beta|gamma|delta|epsilon|theta|lambda|mu|pi|sigma|tau|eta|omega)\b/g, (m) => GREEK_MAP[m] || m);
  s = s.replace(/\s*\*\s*/g, '·');

  // Unicode superscripts/subscripts where available
  s = s.replace(/\^\{([^}]+)\}/g, (full, body) => toUnicodeScript(body, SUP_UNICODE) || full);
  s = s.replace(/(?<=[A-Za-z0-9\)\]ℝ‖\u0370-\u03ffŷẑŵ])\^([\-−+]?[A-Za-z0-9]+)/g, (full, body) => toUnicodeScript(body, SUP_UNICODE) || full);
  s = s.replace(/_\{([^}]+)\}/g, (_, body) => toUnicodeScript(body, SUB_UNICODE) || `(${body.replace(/\s+x\s+/g, '×')})`);
  s = s.replace(/([A-Za-z\u0370-\u03ffŷẑŵ\]])_([A-Za-z0-9]{1,3})\b/g, (full, base, sub) => {
    const u = toUnicodeScript(sub, SUB_UNICODE);
    return u ? `${base}${u}` : full;
  });

  if (!hasHebrew(s)) {
    s = s.replace(/(^|[\s(\[{=,+≤≥≠<>·|‖])-(\d|[A-Za-z\u0370-\u03ff])/g, '$1−$2');
    s = s.replace(/\s-\s/g, ' − ');
    return `\u2066${s}\u2069`;
  }
  return s;
}
