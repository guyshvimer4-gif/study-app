// Additional interactive widgets for courses 6116, 6141, 6112, 51101, 51033, 6164, 6110, 51184.
import { escapeHtml, formatRtlSafeHtml } from './bidi.js';

export function renderExtraWidget(box, widgetConfig) {
  switch (widgetConfig.type) {
    case 'matrix_param_explorer':
      mountMatrixParamExplorer(box);
      return true;
    case 'eigen_transform_sim':
      mountEigenTransformSim(box);
      return true;
    case 'python_trace_stepper':
      mountPythonTraceStepper(box, widgetConfig.config || {});
      return true;
    case 'syntax_tree_toggle':
      mountSyntaxTreeToggle(box);
      return true;
    case 'phonology_env_lab':
      mountPhonologyEnvLab(box);
      return true;
    case 'experiment_designer_lab':
      mountExperimentDesignerLab(box);
      return true;
    case 'r_pipeline_sim':
      mountRPipelineSim(box);
      return true;
    case 'action_potential_curve':
      mountActionPotentialCurve(box);
      return true;
    case 'nernst_ohm_calc':
      mountNernstOhmCalc(box);
      return true;
    case 'argument_map_explorer':
      mountArgumentMapExplorer(box);
      return true;
    case 'dual_process_scenario_lab':
      mountDualProcessScenarioLab(box);
      return true;
    default:
      return false;
  }
}

/* 1. 6116 — Linear system with parameter k */
function mountMatrixParamExplorer(box) {
  // System: x + 2y = 3  ;  2x + k*y = k + 4
  // After R2 <- R2 - 2*R1: [1, 2 | 3] ; [0, k-4 | k-2]
  // Wait let's use classic 3-case symmetric parameter:
  // k*x + 2y = k + 2  ;  2x + k*y = 4
  // det = k^2 - 4 = (k-2)(k+2)
  // k = 2 -> 2x + 2y = 4, 2x + 2y = 4 -> infinite solutions (x + y = 2)
  // k = -2 -> -2x + 2y = 0, 2x - 2y = 4 -> 0 = 4 -> no solution!
  // k != +-2 -> unique: x = (k(k+2)-8)/(k^2-4) = (k^2+2k-8)/((k-2)(k+2)) = (k+4)/(k+2), y = (4k-2(k+2))/(k^2-4) = 2(k-2)/((k-2)(k+2)) = 2/(k+2)
  let k = 0;

  const controls = document.createElement('div');
  controls.className = 'sim-controls';
  controls.innerHTML = `
    <div class="slider-field">
      <label for="mat-k-slider">
        <span>ערך הפרמטר (<bdi dir="ltr">k</bdi>)</span>
        <span id="mat-k-val" class="formula-pill">k = 0</span>
      </label>
      <input id="mat-k-slider" type="range" min="-4" max="4" step="1" value="0" />
    </div>
  `;
  box.appendChild(controls);

  const presets = document.createElement('div');
  presets.className = 'sim-presets';
  presets.innerHTML = `
    <button type="button" class="btn btn-secondary btn-sm" data-k="2">אינסוף פתרונות (<bdi dir="ltr">k = 2</bdi>)</button>
    <button type="button" class="btn btn-secondary btn-sm" data-k="-2">אין פתרון (<bdi dir="ltr">k = −2</bdi>)</button>
    <button type="button" class="btn btn-secondary btn-sm" data-k="0">פתרון יחיד (<bdi dir="ltr">k = 0</bdi>)</button>
    <button type="button" class="btn btn-secondary btn-sm" data-k="3">פתרון יחיד (<bdi dir="ltr">k = 3</bdi>)</button>
  `;
  box.appendChild(presets);

  const out = document.createElement('div');
  box.appendChild(out);

  const slider = controls.querySelector('#mat-k-slider');
  const kVal = controls.querySelector('#mat-k-val');

  function update() {
    kVal.textContent = `k = ${k}`;
    const det = k * k - 4;
    let statusBadge = '';
    let statusTitle = '';
    let solDetail = '';
    let rankA = 2;
    let rankAug = 2;

    if (k === 2) {
      rankA = 1; rankAug = 1;
      statusBadge = 'badge-warn';
      statusTitle = 'אינסוף פתרונות (דרגה 1 = דרגת מורחבת < 2)';
      solDetail = 'השורה השנייה מתאפסת לחלוטין (0 = 0). מקבלים x + y = 2, כלומר (x, y) = (2 − t, t) לכל t ∈ ℝ.';
    } else if (k === -2) {
      rankA = 1; rankAug = 2;
      statusBadge = 'badge-err';
      statusTitle = 'אין פתרון (שורת סתירה 0 = 4)';
      solDetail = 'חיבור שתי המשוואות נותן 0·x + 0·y = 4 — סתירה! לכן rank(A) = 1 < rank([A|b]) = 2.';
    } else {
      const x = (k + 4) / (k + 2);
      const y = 2 / (k + 2);
      statusBadge = 'badge-active';
      statusTitle = 'פתרון יחיד (det(A) ≠ 0, המטריצה הפיכה)';
      solDetail = `x = (k+4)/(k+2) = ${x.toFixed(2)},  y = 2/(k+2) = ${y.toFixed(2)}`;
    }

    out.innerHTML = `
      <div class="widget-split">
        <div class="metric-card" style="text-align:start;">
          <div class="metric-label">מערכת המשוואות (<bdi dir="ltr">k = ${k}</bdi>)</div>
          <pre class="code-block" dir="ltr" style="margin:0.4rem 0 0;"><code>${k}·x + 2·y = ${k + 2}
2·x + ${k}·y = 4</code></pre>
        </div>
        <div class="metric-card" style="text-align:start;">
          <div class="metric-label">אחרי פעולת דירוג (R₂ ← k·R₂ − 2·R₁)</div>
          <pre class="code-block" dir="ltr" style="margin:0.4rem 0 0;"><code>[ ${k}   2   | ${k + 2} ]
[ 0  ${det} | ${2 * (k - 2)} ]</code></pre>
        </div>
      </div>
      <div class="sim-metrics" style="margin-block-start:0.75rem;">
        <div class="metric-card">
          <div class="metric-label">דטרמיננטה (<bdi dir="ltr">k² − 4</bdi>)</div>
          <div class="metric-val ltr-inline">${det}</div>
          <div class="metric-before">${det === 0 ? 'סינגולרית (לא הפיכה)' : 'הפיכה'}</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">דרגות</div>
          <div class="metric-val ltr-inline">rank(A)=${rankA}, [A|b]=${rankAug}</div>
          <div class="metric-before">מספר נעלמים: 2</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">סיווג המקרה</div>
          <div><span class="badge ${statusBadge}">${escapeHtml(statusTitle)}</span></div>
          <div class="metric-before" style="margin-block-start:0.3rem;">${formatRtlSafeHtml(solDetail)}</div>
        </div>
      </div>
    `;
  }

  slider.addEventListener('input', () => { k = parseInt(slider.value, 10); update(); });
  presets.querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => {
      k = parseInt(b.dataset.k, 10);
      slider.value = String(k);
      update();
    });
  });
  update();
}

/* 2. 6116 — 2x2 Eigenvalue & Transformation Simulator */
function mountEigenTransformSim(box) {
  const presetsData = [
    {
      id: 'diag_distinct',
      label: 'לכסינה (2 ע״ע שונים)',
      a: 2, b: 0, c: 0, d: 0.5,
      eigText: 'λ₁ = 2 (v₁ = (1, 0)), λ₂ = 0.5 (v₂ = (0, 1))',
      diagNote: 'לכסינה מעל ℝ: שני ערכים עצמיים שונים ולכן שני ו״ע בת״ל.'
    },
    {
      id: 'sym_shear',
      label: 'סימטרית (ו״ע מאונכים)',
      a: 1.5, b: 0.5, c: 0.5, d: 1.5,
      eigText: 'λ₁ = 2 (v₁ = (1, 1)), λ₂ = 1 (v₂ = (1, −1))',
      diagNote: 'מטריצה סימטרית תמיד לכסינה אורתוגונלית מעל ℝ.'
    },
    {
      id: 'shear_nondiag',
      label: 'גזירה (לא לכסינה!)',
      a: 1, b: 1, c: 0, d: 1,
      eigText: 'λ = 1 (ריבוי אלגברי 2, ריבוי גאומטרי 1: רק span{(1,0)})',
      diagNote: 'אינה לכסינה! הריבוי הגאומטרי (1) קטן מהריבוי האלגברי (2).'
    },
    {
      id: 'rot90',
      label: 'סיבוב 90° (ללא ע״ע ממשיים)',
      a: 0, b: -1, c: 1, d: 0,
      eigText: 'p(λ) = λ² + 1 = 0 ← אין שורשים ממשיים (מעל ℂ: ±i)',
      diagNote: 'אינה לכסינה מעל ℝ כי אף וקטור לא-אפס אינו שומר על כיוונו.'
    }
  ];
  let active = presetsData[0];

  const btns = document.createElement('div');
  btns.className = 'sim-presets';
  presetsData.forEach((p, idx) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = idx === 0 ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
    b.textContent = p.label;
    b.addEventListener('click', () => {
      active = p;
      btns.querySelectorAll('button').forEach((x, xi) => {
        x.className = xi === idx ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
      });
      render();
    });
    btns.appendChild(b);
  });
  box.appendChild(btns);

  const stage = document.createElement('div');
  box.appendChild(stage);

  function render() {
    const { a, b, c, d, eigText, diagNote } = active;
    const tr = a + d;
    const det = a * d - b * c;
    const cx = 190, cy = 115, sc = 36;
    const pt = (x, y) => `${(cx + x * sc).toFixed(1)},${(cy - y * sc).toFixed(1)}`;
    // Unit square corners transformed
    const sq = [
      [0, 0], [a, c], [a + b, c + d], [b, d]
    ].map(([x, y]) => pt(x, y)).join(' ');

    stage.innerHTML = `
      <svg class="widget-svg" viewBox="0 0 380 230" role="img" aria-label="הדמיית טרנספורמציה לינארית 2 על 2">
        <line x1="20" y1="${cy}" x2="360" y2="${cy}" stroke="var(--border-strong)" stroke-width="1" />
        <line x1="${cx}" y1="15" x2="${cx}" y2="215" stroke="var(--border-strong)" stroke-width="1" />
        <polygon points="${pt(0,0)} ${pt(1,0)} ${pt(1,1)} ${pt(0,1)}" fill="none" stroke="var(--ink-muted)" stroke-dasharray="4 3" stroke-width="1.5" />
        <polygon points="${sq}" fill="var(--bg-accent-soft)" fill-opacity="0.7" stroke="var(--primary)" stroke-width="2" />
        <line x1="${cx}" y1="${cy}" x2="${cx + a * sc}" y2="${cy - c * sc}" stroke="var(--ok)" stroke-width="2.6" />
        <line x1="${cx}" y1="${cy}" x2="${cx + b * sc}" y2="${cy - d * sc}" stroke="var(--amber)" stroke-width="2.6" />
        <circle cx="${cx + a * sc}" cy="${cy - c * sc}" r="4" fill="var(--ok)" />
        <circle cx="${cx + b * sc}" cy="${cy - d * sc}" r="4" fill="var(--amber)" />
        <text x="18" y="24" fill="var(--ink-secondary)" font-size="11.5" direction="ltr">A = [${a}, ${b} ; ${c}, ${d}]</text>
        <text x="18" y="42" fill="var(--ok-ink)" font-size="11" direction="ltr">A·e₁ = (${a}, ${c})</text>
        <text x="18" y="58" fill="var(--amber-ink)" font-size="11" direction="ltr">A·e₂ = (${b}, ${d})</text>
      </svg>
      <div class="sim-metrics" style="margin-block-start:0.6rem;">
        <div class="metric-card"><div class="metric-label">עקבה (<bdi dir="ltr">tr(A)</bdi>)</div><div class="metric-val ltr-inline">${tr.toFixed(1)}</div><div class="metric-before">סכום ע״ע</div></div>
        <div class="metric-card"><div class="metric-label">דטרמיננטה (<bdi dir="ltr">det(A)</bdi>)</div><div class="metric-val ltr-inline">${det.toFixed(2)}</div><div class="metric-before">מכפלת ע״ע</div></div>
        <div class="metric-card"><div class="metric-label">ערכים ווקטורים עצמיים</div><div style="font-size:0.86rem;font-weight:700;">${formatRtlSafeHtml(eigText)}</div><div class="metric-before">${formatRtlSafeHtml(diagNote)}</div></div>
      </div>
    `;
  }
  render();
}

/* 3. 6141 — Step-by-step Python Trace Table Stepper */
function mountPythonTraceStepper(box, cfg) {
  const PRESETS = {
    loop_sum: {
      title: 'לולאת for וצבירה מותנית',
      code: [
        'nums = [4, 7, 2, 9]',
        'total = 0',
        'for x in nums:',
        '    if x > 3:',
        '        total += x',
        'print(total)'
      ],
      steps: [
        { line: 0, vars: { nums: '[4, 7, 2, 9]' }, out: '', note: 'אתחול הרשימה nums.' },
        { line: 1, vars: { nums: '[4, 7, 2, 9]', total: 0 }, out: '', note: 'אתחול הצובר total ל-0.' },
        { line: 3, vars: { x: 4, total: 0 }, out: '', note: 'איטרציה 1: x = 4. בודקים 4 > 3 ← True.' },
        { line: 4, vars: { x: 4, total: 4 }, out: '', note: 'מוסיפים 4 ל-total ← כעת 4.' },
        { line: 3, vars: { x: 7, total: 4 }, out: '', note: 'איטרציה 2: x = 7. בודקים 7 > 3 ← True.' },
        { line: 4, vars: { x: 7, total: 11 }, out: '', note: 'מוסיפים 7 ל-total ← כעת 11.' },
        { line: 3, vars: { x: 2, total: 11 }, out: '', note: 'איטרציה 3: x = 2. בודקים 2 > 3 ← False (מדלגים!).' },
        { line: 3, vars: { x: 9, total: 11 }, out: '', note: 'איטרציה 4: x = 9. בודקים 9 > 3 ← True.' },
        { line: 4, vars: { x: 9, total: 20 }, out: '', note: 'מוסיפים 9 ל-total ← כעת 20.' },
        { line: 5, vars: { total: 20 }, out: '20', note: 'סיום הלולאה והדפסת 20.' }
      ]
    },
    fn_stack: {
      title: 'מעקב קריאות פונקציה ו-scope מקומי',
      code: [
        'def double_plus(n, bonus):',
        '    res = n * 2 + bonus',
        '    return res',
        'a = 3',
        'b = double_plus(a, 5)',
        'print(a, b)'
      ],
      steps: [
        { line: 3, vars: { 'global a': 3 }, out: '', note: 'הגדרת הפונקציה דולגה לביצוע מאוחר; a מקבל 3.' },
        { line: 4, vars: { 'global a': 3, call: 'double_plus(3, 5)' }, out: '', note: 'קריאה לפונקציה עם n=3, bonus=5.' },
        { line: 1, vars: { 'local n': 3, 'local bonus': 5, 'local res': 11 }, out: '', note: 'חישוב מקומי בתוך הפונקציה: 3*2 + 5 = 11.' },
        { line: 2, vars: { 'return': 11 }, out: '', note: 'החזרת 11 אל הקורא; המשתנים המקומיים נמחקים.' },
        { line: 4, vars: { 'global a': 3, 'global b': 11 }, out: '', note: 'b מקבל את הערך המוחזר 11; a נשאר 3.' },
        { line: 5, vars: { 'global a': 3, 'global b': 11 }, out: '3 11', note: 'הדפסת 3 11.' }
      ]
    },
    dict_freq: {
      title: 'בניית מילון שכיחויות (מונים)',
      code: [
        'word = "aba"',
        'counts = {}',
        'for ch in word:',
        '    counts[ch] = counts.get(ch, 0) + 1',
        'print(counts)'
      ],
      steps: [
        { line: 1, vars: { word: '"aba"', counts: '{}' }, out: '', note: 'מילון ריק counts.' },
        { line: 3, vars: { ch: '"a"', counts: '{"a": 1}' }, out: '', note: '"a" לא קיים ← get מחזיר 0 ← 0+1 = 1.' },
        { line: 3, vars: { ch: '"b"', counts: '{"a": 1, "b": 1}' }, out: '', note: '"b" לא קיים ← get מחזיר 0 ← 1.' },
        { line: 3, vars: { ch: '"a"', counts: '{"a": 2, "b": 1}' }, out: '', note: '"a" כבר קיים (1) ← 1+1 = 2.' },
        { line: 4, vars: { counts: '{"a": 2, "b": 1}' }, out: "{'a': 2, 'b': 1}", note: 'הדפסת מילון השכיחויות.' }
      ]
    },
    nested_grid: {
      title: 'לולאה מקוננת (שורות ועמודות)',
      code: [
        'pairs = []',
        'for r in range(2):',
        '    for c in range(2):',
        '        pairs.append((r, c))',
        'print(len(pairs))'
      ],
      steps: [
        { line: 0, vars: { pairs: '[]' }, out: '', note: 'רשימה ריקה.' },
        { line: 3, vars: { r: 0, c: 0, pairs: '[(0,0)]' }, out: '', note: 'שורה 0, עמודה 0.' },
        { line: 3, vars: { r: 0, c: 1, pairs: '[(0,0), (0,1)]' }, out: '', note: 'שורה 0, עמודה 1 — הלולאה הפנימית מסיימת.' },
        { line: 3, vars: { r: 1, c: 0, pairs: '[(0,0), (0,1), (1,0)]' }, out: '', note: 'עוברים ל-r=1 ומאתחלים c=0.' },
        { line: 3, vars: { r: 1, c: 1, pairs: '[(0,0), (0,1), (1,0), (1,1)]' }, out: '', note: '4 זוגות סה״כ (2×2).' },
        { line: 4, vars: { 'len(pairs)': 4 }, out: '4', note: 'הדפסת 4.' }
      ]
    },
    list_comp: {
      title: 'תחביר רשימות מקוצר (List Comprehension)',
      code: [
        'vals = [1, 2, 3, 4, 5]',
        'res = [x * x for x in vals if x % 2 == 1]',
        'print(res)'
      ],
      steps: [
        { line: 0, vars: { vals: '[1, 2, 3, 4, 5]' }, out: '', note: 'קלט של 5 מספרים.' },
        { line: 1, vars: { x: 1, 'cond': 'True', res: '[1]' }, out: '', note: '1 אי-זוגי ← 1*1 = 1.' },
        { line: 1, vars: { x: 2, 'cond': 'False', res: '[1]' }, out: '', note: '2 זוגי ← מסונן החוצה.' },
        { line: 1, vars: { x: 3, 'cond': 'True', res: '[1, 9]' }, out: '', note: '3 אי-זוגי ← 3*3 = 9.' },
        { line: 1, vars: { x: 4, 'cond': 'False', res: '[1, 9]' }, out: '', note: '4 זוגי ← מסונן.' },
        { line: 1, vars: { x: 5, 'cond': 'True', res: '[1, 9, 25]' }, out: '', note: '5 אי-זוגי ← 25.' },
        { line: 2, vars: { res: '[1, 9, 25]' }, out: '[1, 9, 25]', note: 'פלט סופי: [1, 9, 25].' }
      ]
    }
  };

  let presetKey = cfg.preset && PRESETS[cfg.preset] ? cfg.preset : 'loop_sum';
  let stepIdx = 0;

  const topBtns = document.createElement('div');
  topBtns.className = 'sim-presets';
  Object.entries(PRESETS).forEach(([k, p]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = k === presetKey ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
    b.textContent = p.title;
    b.dataset.pk = k;
    b.addEventListener('click', () => {
      presetKey = k;
      stepIdx = 0;
      topBtns.querySelectorAll('button').forEach((x) => {
        x.className = x.dataset.pk === presetKey ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
      });
      render();
    });
    topBtns.appendChild(b);
  });
  box.appendChild(topBtns);

  const stage = document.createElement('div');
  box.appendChild(stage);

  const nav = document.createElement('div');
  nav.className = 'sim-presets';
  nav.style.marginBlockStart = '0.7rem';
  nav.innerHTML = `
    <button type="button" class="btn btn-secondary btn-sm" id="tr-prev">→ צעד קודם</button>
    <button type="button" class="btn btn-primary btn-sm" id="tr-next">צעד הבא ←</button>
    <button type="button" class="btn btn-ghost btn-sm" id="tr-reset">התחלה</button>
    <span id="tr-counter" class="formula-pill"></span>
  `;
  box.appendChild(nav);

  function render() {
    const p = PRESETS[presetKey];
    const st = p.steps[stepIdx];
    const codeHtml = p.code.map((ln, idx) =>
      `<div class="trace-line ${idx === st.line ? 'is-active' : ''}"><span class="trace-lno">${idx + 1}</span><span>${escapeHtml(ln)}</span></div>`
    ).join('');
    const varRows = Object.entries(st.vars).map(([k, v]) =>
      `<tr><td><code class="ltr-inline">${escapeHtml(k)}</code></td><td><code class="ltr-inline">${escapeHtml(String(v))}</code></td></tr>`
    ).join('');

    stage.innerHTML = `
      <div class="widget-split">
        <div class="trace-code" dir="ltr">${codeHtml}</div>
        <div class="data-table-wrap" style="margin:0;">
          <table class="data-table">
            <thead><tr><th>משתנה</th><th>ערך נוכחי</th></tr></thead>
            <tbody>${varRows}</tbody>
          </table>
          ${st.out ? `<p style="margin:0.5rem 0 0;font-size:0.86rem;"><strong>פלט מודפס:</strong> <code class="ltr-inline">${escapeHtml(st.out)}</code></p>` : ''}
        </div>
      </div>
      <p style="margin:0.65rem 0 0;font-size:0.9rem;color:var(--ink-secondary);"><strong>הסבר צעד:</strong> ${formatRtlSafeHtml(st.note)}</p>
    `;
    nav.querySelector('#tr-counter').textContent = `${stepIdx + 1} / ${p.steps.length}`;
    nav.querySelector('#tr-prev').disabled = stepIdx === 0;
    nav.querySelector('#tr-next').disabled = stepIdx === p.steps.length - 1;
  }

  nav.querySelector('#tr-prev').addEventListener('click', () => { if (stepIdx > 0) { stepIdx--; render(); } });
  nav.querySelector('#tr-next').addEventListener('click', () => { if (stepIdx < PRESETS[presetKey].steps.length - 1) { stepIdx++; render(); } });
  nav.querySelector('#tr-reset').addEventListener('click', () => { stepIdx = 0; render(); });
  render();
}

/* 4. 6112 — Structural Ambiguity Syntax Tree Toggle */
function mountSyntaxTreeToggle(box) {
  let mode = 'vp'; // 'vp' or 'np'

  const btns = document.createElement('div');
  btns.className = 'sim-presets';
  btns.innerHTML = `
    <button type="button" class="btn btn-primary btn-sm" data-m="vp">קריאה 1: חיבור ל-VP (כלי הראייה)</button>
    <button type="button" class="btn btn-secondary btn-sm" data-m="np">קריאה 2: חיבור ל-NP (תכונת הדמות)</button>
  `;
  box.appendChild(btns);

  const stage = document.createElement('div');
  box.appendChild(stage);

  function render() {
    const isVP = mode === 'vp';
    const meaning = isVP
      ? 'משמעות: החוקר השתמש בטלסקופ כדי להביט במטייל — הצירוף [PP with a telescope] מתאר את הפועל [V spotted] (אחות ל-V בתוך VP).'
      : 'משמעות: החוקר הבחין במטייל שהחזיק טלסקופ — הצירוף [PP with a telescope] הוא חלק מהצירוף השמני [NP the hiker with a telescope].';
    const bracket = isVP
      ? '[S [NP The researcher] [VP [V spotted] [NP the hiker] [PP with a telescope]]]'
      : '[S [NP The researcher] [VP [V spotted] [NP [NP the hiker] [PP with a telescope]]]]';
    const testNote = isVP
      ? 'מבחן החלפה (Substitution): "The researcher spotted [him] with a telescope" — תקין! כי [the hiker] הוא צירוף שלם בלי ה-PP.'
      : 'מבחן החלפה (Substitution): "The researcher spotted [him]" — [him] מחליף את כל [the hiker with a telescope] כיחידה אחת!';

    const treeSvg = isVP ? `
      <svg class="widget-svg" viewBox="0 0 540 215" role="img" aria-label="עץ תחביר עם חיבור PP ל-VP">
        <line x1="270" y1="26" x2="110" y2="70" stroke="var(--border-strong)" stroke-width="2" />
        <line x1="270" y1="26" x2="360" y2="70" stroke="var(--border-strong)" stroke-width="2" />
        <line x1="360" y1="84" x2="235" y2="140" stroke="var(--border-strong)" stroke-width="2" />
        <line x1="360" y1="84" x2="355" y2="140" stroke="var(--border-strong)" stroke-width="2" />
        <line x1="360" y1="84" x2="465" y2="140" stroke="var(--primary)" stroke-width="2.6" />
        <text x="270" y="20" text-anchor="middle" font-weight="700" fill="var(--ink)" font-size="13">S</text>
        <text x="110" y="84" text-anchor="middle" font-weight="700" fill="var(--ink)" font-size="12">NP</text>
        <text x="110" y="106" text-anchor="middle" fill="var(--ink-secondary)" font-size="11.5" direction="ltr">The researcher</text>
        <text x="360" y="82" text-anchor="middle" font-weight="700" fill="var(--primary)" font-size="12.5">VP</text>
        <text x="235" y="156" text-anchor="middle" font-weight="700" fill="var(--ink)" font-size="12">V</text>
        <text x="235" y="178" text-anchor="middle" fill="var(--ink-secondary)" font-size="11.5" direction="ltr">spotted</text>
        <text x="355" y="156" text-anchor="middle" font-weight="700" fill="var(--ink)" font-size="12">NP</text>
        <text x="355" y="178" text-anchor="middle" fill="var(--ink-secondary)" font-size="11.5" direction="ltr">the hiker</text>
        <text x="465" y="156" text-anchor="middle" font-weight="700" fill="var(--primary)" font-size="12">PP</text>
        <text x="465" y="178" text-anchor="middle" fill="var(--primary)" font-size="11.5" direction="ltr">with a telescope</text>
      </svg>
    ` : `
      <svg class="widget-svg" viewBox="0 0 540 235" role="img" aria-label="עץ תחביר עם חיבור PP ל-NP">
        <line x1="260" y1="24" x2="105" y2="66" stroke="var(--border-strong)" stroke-width="2" />
        <line x1="260" y1="24" x2="345" y2="66" stroke="var(--border-strong)" stroke-width="2" />
        <line x1="345" y1="80" x2="230" y2="128" stroke="var(--border-strong)" stroke-width="2" />
        <line x1="345" y1="80" x2="405" y2="128" stroke="var(--primary)" stroke-width="2.4" />
        <line x1="405" y1="142" x2="340" y2="188" stroke="var(--primary)" stroke-width="2.2" />
        <line x1="405" y1="142" x2="465" y2="188" stroke="var(--primary)" stroke-width="2.2" />
        <text x="260" y="19" text-anchor="middle" font-weight="700" fill="var(--ink)" font-size="13">S</text>
        <text x="105" y="80" text-anchor="middle" font-weight="700" fill="var(--ink)" font-size="12">NP</text>
        <text x="105" y="102" text-anchor="middle" fill="var(--ink-secondary)" font-size="11.5" direction="ltr">The researcher</text>
        <text x="345" y="78" text-anchor="middle" font-weight="700" fill="var(--ink)" font-size="12">VP</text>
        <text x="230" y="144" text-anchor="middle" font-weight="700" fill="var(--ink)" font-size="12">V</text>
        <text x="230" y="166" text-anchor="middle" fill="var(--ink-secondary)" font-size="11.5" direction="ltr">spotted</text>
        <text x="405" y="140" text-anchor="middle" font-weight="700" fill="var(--primary)" font-size="12.5">NP (מורחב)</text>
        <text x="340" y="204" text-anchor="middle" font-weight="700" fill="var(--ink)" font-size="11.5">NP</text>
        <text x="340" y="222" text-anchor="middle" fill="var(--ink-secondary)" font-size="11" direction="ltr">the hiker</text>
        <text x="465" y="204" text-anchor="middle" font-weight="700" fill="var(--primary)" font-size="11.5">PP</text>
        <text x="465" y="222" text-anchor="middle" fill="var(--primary)" font-size="11" direction="ltr">with a telescope</text>
      </svg>
    `;

    stage.innerHTML = `
      ${treeSvg}
      <pre class="code-block" dir="ltr" style="margin-block-start:0.5rem;"><code>${escapeHtml(bracket)}</code></pre>
      <p style="margin:0.45rem 0 0.25rem;font-size:0.9rem;">${formatRtlSafeHtml(meaning)}</p>
      <p style="margin:0;font-size:0.86rem;color:var(--ink-secondary);">${formatRtlSafeHtml(testNote)}</p>
    `;
  }

  btns.querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => {
      mode = b.dataset.m;
      btns.querySelectorAll('button').forEach((x) => {
        x.className = x.dataset.m === mode ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
      });
      render();
    });
  });
  render();
}

/* 5. 6112 — Phonology Distribution Lab */
function mountPhonologyEnvLab(box) {
  let mode = 'complementary';
  const btns = document.createElement('div');
  btns.className = 'sim-presets';
  btns.innerHTML = `
    <button type="button" class="btn btn-primary btn-sm" data-m="complementary">תפוצה משלימה ← אלופונים</button>
    <button type="button" class="btn btn-secondary btn-sm" data-m="contrastive">זוג מינימלי ← פונמות נפרדות</button>
  `;
  box.appendChild(btns);
  const out = document.createElement('div');
  box.appendChild(out);

  function render() {
    if (mode === 'complementary') {
      out.innerHTML = `
        <div class="data-table-wrap">
          <table class="data-table">
            <caption>שפה סינתטית א׳: בדיקת [s] מול [z]</caption>
            <thead><tr><th>מילה</th><th>תרגום</th><th>הסביבה של [s] / [z]</th></tr></thead>
            <tbody>
              <tr><td><bdi dir="ltr">[sapi]</bdi></td><td>אבן</td><td><bdi dir="ltr"># __ a</bdi> (תחילת מילה)</td></tr>
              <tr><td><bdi dir="ltr">[kazu]</bdi></td><td>נהר</td><td><bdi dir="ltr">a __ u</bdi> (בין שתי תנועות V__V)</td></tr>
              <tr><td><bdi dir="ltr">[tuso]</bdi> ← לא קיים; קיים <bdi dir="ltr">[tuzo]</bdi></td><td>רוח</td><td><bdi dir="ltr">u __ o</bdi> (בין שתי תנועות V__V)</td></tr>
              <tr><td><bdi dir="ltr">[miks]</bdi></td><td>חול</td><td><bdi dir="ltr">k __ #</bdi> (סוף מילה)</td></tr>
            </tbody>
          </table>
        </div>
        <p style="margin:0.5rem 0 0;font-size:0.9rem;"><strong>מסקנה:</strong> הסביבות לא חופפות! <bdi dir="ltr">[z]</bdi> מופיע רק בין תנועות (<bdi dir="ltr">V__V</bdi>), ו-<bdi dir="ltr">[s]</bdi> בכל מקום אחר. לכן הם <strong>אלופונים של אותה פונמה</strong> <bdi dir="ltr">/s/</bdi> עם הכלל: <span class="formula-pill">/s/ → [z] / V __ V</span>.</p>
      `;
    } else {
      out.innerHTML = `
        <div class="data-table-wrap">
          <table class="data-table">
            <caption>שפה סינתטית ב׳: בדיקת [p] מול [b]</caption>
            <thead><tr><th>מילה</th><th>תרגום</th><th>השוואה</th></tr></thead>
            <tbody>
              <tr><td><bdi dir="ltr">[pala]</bdi></td><td>עלה</td><td><bdi dir="ltr"># __ a</bdi></td></tr>
              <tr><td><bdi dir="ltr">[bala]</bdi></td><td>גשר</td><td><bdi dir="ltr"># __ a</bdi> (אותה סביבה בדיוק!)</td></tr>
            </tbody>
          </table>
        </div>
        <p style="margin:0.5rem 0 0;font-size:0.9rem;"><strong>מסקנה:</strong> <bdi dir="ltr">[pala] / [bala]</bdi> הוא <strong>זוג מינימלי (Minimal Pair)</strong> — החלפת צליל אחד בלבד באותה סביבה שינתה משמעות. לכן מדובר בתפוצה ניגודית ושתי <strong>פונמות נפרדות</strong> <bdi dir="ltr">/p/</bdi> ו-<bdi dir="ltr">/b/</bdi>.</p>
      `;
    }
  }
  btns.querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => {
      mode = b.dataset.m;
      btns.querySelectorAll('button').forEach((x) => {
        x.className = x.dataset.m === mode ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
      });
      render();
    });
  });
  render();
}

/* 6. 51101 — Experimental Design & Controls Lab */
function mountExperimentDesignerLab(box) {
  let randomAssign = true;
  let controlGroup = true;
  let doubleBlind = false;

  const ctrl = document.createElement('div');
  ctrl.className = 'sim-presets';
  ctrl.innerHTML = `
    <label class="toggle-chip"><input type="checkbox" id="exp-rand" checked /> הקצאה אקראית (Random Assignment)</label>
    <label class="toggle-chip"><input type="checkbox" id="exp-ctrl" checked /> קבוצת ביקורת (Control Group)</label>
    <label class="toggle-chip"><input type="checkbox" id="exp-blind" /> סמיות כפולה (Double-Blind)</label>
  `;
  box.appendChild(ctrl);
  const out = document.createElement('div');
  box.appendChild(out);

  function update() {
    let verdict = '';
    let badge = 'badge-active';
    const risks = [];

    if (!randomAssign) risks.push('הבדלים מוקדמים בין קבוצות (Selection bias) עלולים לשמש כמשתנה מתערב (Confounder).');
    if (!controlGroup) risks.push('ללא קבוצת ביקורת אי אפשר לדעת אם השיפור נבע מההתערבות, מאפקט תרגול או ממעבר הזמן.');
    if (!doubleBlind) risks.push('ציפיות הנסיין או אפקט פלצבו (Expectancy / Placebo) עלולים להטות את המדידה.');

    if (randomAssign && controlGroup && doubleBlind) {
      verdict = 'תוקף פנימי גבוה מאוד — מותר לבחון הסקה סיבתית!';
      badge = 'badge-active';
    } else if (randomAssign && controlGroup) {
      verdict = 'ניסוי מבוקר בסיסי — ניתן לבחון סיבתיות, אך כדאי להיזהר מהטיית נסיין/פלצבו.';
      badge = 'badge-warn';
    } else {
      verdict = 'אי אפשר להסיק סיבתיות בבטחה (דומה יותר למחקר מתאמי / קוואזי-ניסוי).';
      badge = 'badge-err';
    }

    out.innerHTML = `
      <div class="sim-metrics">
        <div class="metric-card">
          <div class="metric-label">מסקנה מתודולוגית</div>
          <div><span class="badge ${badge}">${escapeHtml(verdict)}</span></div>
        </div>
        <div class="metric-card" style="text-align:start;">
          <div class="metric-label">סיכונים פתוחים לתוקף פנימי</div>
          ${risks.length === 0
            ? '<p style="margin:0.3rem 0 0;font-size:0.86rem;color:var(--ok-ink);">✓ שלושת מנגנוני הבקרה המרכזיים פעילים.</p>'
            : `<ul style="margin:0.3rem 0 0;padding-inline-start:1.1rem;font-size:0.84rem;">${risks.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>`}
        </div>
      </div>
    `;
  }

  ctrl.querySelector('#exp-rand').addEventListener('change', (e) => { randomAssign = e.target.checked; update(); });
  ctrl.querySelector('#exp-ctrl').addEventListener('change', (e) => { controlGroup = e.target.checked; update(); });
  ctrl.querySelector('#exp-blind').addEventListener('change', (e) => { doubleBlind = e.target.checked; update(); });
  update();
}

/* 7. 51033 — Synthetic R Tidyverse Pipeline Simulator */
function mountRPipelineSim(box) {
  const RAW = [
    { id: 1, group: 'Sun', week1: 12, week2: 18 },
    { id: 2, group: 'Sun', week1: 14, week2: 22 },
    { id: 3, group: 'Sun', week1: 10, week2: null },
    { id: 4, group: 'Shade', week1: 9, week2: 13 },
    { id: 5, group: 'Shade', week1: 11, week2: 15 },
    { id: 6, group: 'Shade', week1: 8, week2: 12 }
  ];
  let step = 'raw';
  const btns = document.createElement('div');
  btns.className = 'sim-presets';
  const steps = [
    { id: 'raw', label: '1. טבלה גולמית (נתונים סינתטיים)' },
    { id: 'filter', label: '2. filter(!is.na(week2))' },
    { id: 'mutate', label: '3. mutate(growth = week2 - week1)' },
    { id: 'summarise', label: '4. group_by(group) |> summarise()' },
    { id: 'pivot', label: '5. pivot_longer(week1:week2)' }
  ];
  steps.forEach((s, idx) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = idx === 0 ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
    b.textContent = s.label;
    b.dataset.s = s.id;
    b.addEventListener('click', () => {
      step = s.id;
      btns.querySelectorAll('button').forEach((x) => {
        x.className = x.dataset.s === step ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
      });
      render();
    });
    btns.appendChild(b);
  });
  box.appendChild(btns);
  const out = document.createElement('div');
  box.appendChild(out);

  function render() {
    let code = '';
    let headers = [];
    let rows = [];
    let note = '';

    if (step === 'raw') {
      code = 'plants  # טבלה סינתטית של 6 צמחים (שימו לב ל-NA בשורה 3)';
      headers = ['id', 'group', 'week1', 'week2'];
      rows = RAW.map((r) => [r.id, r.group, r.week1, r.week2 === null ? 'NA' : r.week2]);
      note = 'טבלה בפורמט רחב (Wide) עם ערך חסר אחד (NA).';
    } else if (step === 'filter') {
      code = 'plants |>\n  filter(!is.na(week2))';
      headers = ['id', 'group', 'week1', 'week2'];
      rows = RAW.filter((r) => r.week2 !== null).map((r) => [r.id, r.group, r.week1, r.week2]);
      note = 'שורה 3 הוסרה כי week2 היה NA. נשארו 5 שורות.';
    } else if (step === 'mutate') {
      code = 'plants |>\n  filter(!is.na(week2)) |>\n  mutate(growth = week2 - week1)';
      headers = ['id', 'group', 'week1', 'week2', 'growth'];
      rows = RAW.filter((r) => r.week2 !== null).map((r) => [r.id, r.group, r.week1, r.week2, r.week2 - r.week1]);
      note = 'mutate() יוצר עמודה נגזרת חדשה לכל שורה בלי לצמצם את מספר השורות.';
    } else if (step === 'summarise') {
      code = 'plants |>\n  filter(!is.na(week2)) |>\n  mutate(growth = week2 - week1) |>\n  group_by(group) |>\n  summarise(n = n(), mean_growth = mean(growth))';
      headers = ['group', 'n', 'mean_growth'];
      rows = [['Shade', 3, '4.00'], ['Sun', 2, '7.00']];
      note = 'group_by() + summarise() מצמצמים את הטבלה לשורה אחת לכל קבוצה.';
    } else {
      code = 'plants |>\n  pivot_longer(cols = c(week1, week2),\n               names_to = "week",\n               values_to = "height_cm")';
      headers = ['id', 'group', 'week', 'height_cm'];
      rows = RAW.slice(0, 3).flatMap((r) => [
        [r.id, r.group, 'week1', r.week1],
        [r.id, r.group, 'week2', r.week2 === null ? 'NA' : r.week2]
      ]);
      note = 'pivot_longer() הופך עמודות מדידה לפורמט ארוך (Long) — מתאים במיוחד ל-ggplot2 (מוצגות 6 השורות הראשונות).';
    }

    out.innerHTML = `
      <pre class="code-block" dir="ltr"><code>${escapeHtml(code)}</code></pre>
      <div class="data-table-wrap">
        <table class="data-table">
          <thead><tr>${headers.map((h) => `<th><bdi dir="ltr">${escapeHtml(h)}</bdi></th>`).join('')}</tr></thead>
          <tbody>${rows.map((r) => `<tr>${r.map((c) => `<td><bdi dir="ltr">${escapeHtml(String(c))}</bdi></td>`).join('')}</tr>`).join('')}</tbody>
        </table>
      </div>
      <p style="margin:0.4rem 0 0;font-size:0.88rem;color:var(--ink-secondary);">${formatRtlSafeHtml(note)}</p>
    `;
  }
  render();
}

/* 8. 6164 — Action Potential Interactive Curve */
function mountActionPotentialCurve(box) {
  const PHASES = [
    { t: 0.4, vm: -70, name: 'מתח מנוחה (Resting)', na: 'סגורות', k: 'סגורות (תעלות דלף K⁺ פתוחות)', ref: 'לא בתקופה רפרקטורית', desc: 'חדירות גבוהה ל-K⁺ במנוחה שומרת על הממברנה קרוב ל-E_K (סביב −70 mV); משאבת Na⁺/K⁺ משמרת מפלי ריכוזים.' },
    { t: 1.0, vm: -55, name: 'סף עירור (Threshold)', na: 'מתחילות להיפתח (משוב חיובי)', k: 'סגורות', ref: 'תחילת ירי', desc: 'חציית הסף (−55 mV) מפעילה פתיחה מואצת של תעלות Na⁺ תלויות-מתח — חוק הכול-או-לא-כלום.' },
    { t: 1.5, vm: 38, name: 'דה-פולריזציה ושיא (Depolarization / Peak)', na: 'פתוחות → מתבטלות (Inactivated) בשיא', k: 'מתחילות להיפתח לאט', ref: 'תקופה רפרקטורית מוחלטת', desc: 'זרם Na⁺ פנימה דוחף את V_m לכיוון E_Na (חיובי). בשיא, שער האינאקטיבציה של Na⁺ נסגר.' },
    { t: 2.2, vm: -30, name: 'רה-פולריזציה (Repolarization)', na: 'במצב אינאקטיבציה (חסומות)', k: 'פתוחות לרווחה', ref: 'תקופה רפרקטורית מוחלטת', desc: 'יציאת K⁺ החוצה מחזירה את המתח מטה במהירות; כל עוד תעלות Na⁺ באינאקטיבציה, שום גירוי לא יפיק AP נוסף.' },
    { t: 3.1, vm: -82, name: 'היפר-פולריזציה (Undershoot / AHP)', na: 'חוזרות למצב סגור (זמין)', k: 'נסגרות באיטיות', ref: 'תקופה רפרקטורית יחסית', desc: 'מוליכות K⁺ גבוהה זמנית מורידה את V_m מתחת למנוחה. נדרש גירוי חזק מהרגיל כדי להגיע שוב לסף.' },
    { t: 4.3, vm: -70, name: 'חזרה למנוחה (Recovery)', na: 'סגורות וזמינות', k: 'סגורות', ref: 'מוכן לירי חדש', desc: 'תעלות K⁺ תלויות-מתח נסגרו, והממברנה שבה למתח המנוחה (−70 mV).' }
  ];
  let idx = 0;

  const sliderWrap = document.createElement('div');
  sliderWrap.className = 'sim-controls';
  sliderWrap.innerHTML = `
    <div class="slider-field">
      <label for="ap-phase-slider">
        <span>בחרו שלב לאורך עקומת פוטנציאל הפעולה</span>
        <span id="ap-phase-pill" class="formula-pill">0.4 ms · −70 mV</span>
      </label>
      <input id="ap-phase-slider" type="range" min="0" max="${PHASES.length - 1}" step="1" value="0" />
    </div>
  `;
  box.appendChild(sliderWrap);

  const stage = document.createElement('div');
  box.appendChild(stage);

  const slider = sliderWrap.querySelector('#ap-phase-slider');
  const pill = sliderWrap.querySelector('#ap-phase-pill');

  // Map t in [0, 5] -> x in [58, 560], vm in [-95, 55] -> y in [185, 22]
  const mapX = (t) => 58 + (t / 5.0) * 500;
  const mapY = (vm) => 185 - ((vm + 95) / 150) * 163;
  const curvePts = [
    [0.0, -70], [0.7, -70], [1.0, -55], [1.25, -10], [1.5, 38],
    [1.75, 18], [2.2, -30], [2.6, -70], [3.1, -82], [3.7, -75], [4.3, -70], [5.0, -70]
  ].map(([t, v], i) => `${i === 0 ? 'M' : 'L'} ${mapX(t).toFixed(1)} ${mapY(v).toFixed(1)}`).join(' ');

  function render() {
    const p = PHASES[idx];
    pill.textContent = `${p.t.toFixed(1)} ms · ${p.vm > 0 ? '+' : ''}${p.vm} mV`;
    const cx = mapX(p.t);
    const cy = mapY(p.vm);

    stage.innerHTML = `
      <svg class="widget-svg" viewBox="0 0 600 215" role="img" aria-label="עקומת פוטנציאל פעולה">
        <line x1="58" y1="${mapY(0)}" x2="560" y2="${mapY(0)}" stroke="var(--border)" stroke-dasharray="3 4" />
        <line x1="58" y1="${mapY(-55)}" x2="560" y2="${mapY(-55)}" stroke="var(--amber)" stroke-dasharray="5 4" stroke-width="1.3" />
        <line x1="58" y1="${mapY(-70)}" x2="560" y2="${mapY(-70)}" stroke="var(--border-strong)" stroke-dasharray="2 3" />
        <line x1="58" y1="18" x2="58" y2="188" stroke="var(--border-strong)" stroke-width="1.5" />
        <line x1="58" y1="188" x2="565" y2="188" stroke="var(--border-strong)" stroke-width="1.5" />
        <text x="50" y="${mapY(40) + 4}" text-anchor="end" fill="var(--ink-muted)" font-size="10.5" direction="ltr">+40</text>
        <text x="50" y="${mapY(0) + 4}" text-anchor="end" fill="var(--ink-muted)" font-size="10.5" direction="ltr">0</text>
        <text x="50" y="${mapY(-55) + 4}" text-anchor="end" fill="var(--amber-ink)" font-size="10.5" direction="ltr">−55</text>
        <text x="50" y="${mapY(-70) + 4}" text-anchor="end" fill="var(--ink-muted)" font-size="10.5" direction="ltr">−70</text>
        <text x="50" y="${mapY(-90) + 4}" text-anchor="end" fill="var(--ink-muted)" font-size="10.5" direction="ltr">mV</text>
        <text x="560" y="204" text-anchor="end" fill="var(--ink-muted)" font-size="10.5" direction="ltr">Time (ms)</text>
        <path d="${curvePts}" fill="none" stroke="var(--primary)" stroke-width="3" />
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="7" fill="var(--amber)" stroke="var(--bg-elevated)" stroke-width="2" />
      </svg>
      <div class="sim-metrics" style="margin-block-start:0.65rem;">
        <div class="metric-card"><div class="metric-label">שלב פעיל</div><div style="font-weight:700;font-size:0.92rem;">${formatRtlSafeHtml(p.name)}</div><div class="metric-before">${formatRtlSafeHtml(p.ref)}</div></div>
        <div class="metric-card"><div class="metric-label">תעלות <bdi dir="ltr">Na⁺</bdi> תלויות-מתח</div><div style="font-weight:700;font-size:0.9rem;">${formatRtlSafeHtml(p.na)}</div></div>
        <div class="metric-card"><div class="metric-label">תעלות <bdi dir="ltr">K⁺</bdi> תלויות-מתח</div><div style="font-weight:700;font-size:0.9rem;">${formatRtlSafeHtml(p.k)}</div></div>
      </div>
      <p style="margin:0.55rem 0 0;font-size:0.9rem;color:var(--ink-secondary);">${formatRtlSafeHtml(p.desc)}</p>
    `;
  }

  slider.addEventListener('input', () => { idx = parseInt(slider.value, 10); render(); });
  render();
}

/* 9. 6164 — Driving Force & Ohm's Law Explorer */
function mountNernstOhmCalc(box) {
  let vm = -70;
  let eIon = -90;
  let g = 2; // nS

  const ctrl = document.createElement('div');
  ctrl.className = 'sim-controls';
  ctrl.innerHTML = `
    <div class="slider-field">
      <label for="no-vm"><span>${formatRtlSafeHtml('מתח ממברנה (V_m)', { courseId: '6164' })}</span><span id="no-vm-v" class="formula-pill">−70 mV</span></label>
      <input id="no-vm" type="range" min="-95" max="60" step="5" value="-70" />
    </div>
    <div class="slider-field">
      <label for="no-e"><span>${formatRtlSafeHtml('מתח שיווי משקל (E_ion)', { courseId: '6164' })}</span><span id="no-e-v" class="formula-pill">−90 mV</span></label>
      <input id="no-e" type="range" min="-95" max="65" step="5" value="-90" />
    </div>
    <div class="slider-field">
      <label for="no-g"><span>${formatRtlSafeHtml('מוליכות (g ב-nS)', { courseId: '6164' })}</span><span id="no-g-v" class="formula-pill">2 nS</span></label>
      <input id="no-g" type="range" min="1" max="5" step="1" value="2" />
    </div>
  `;
  box.appendChild(ctrl);

  const presets = document.createElement('div');
  presets.className = 'sim-presets';
  presets.innerHTML = `
    <button type="button" class="btn btn-secondary btn-sm" data-e="-90">${formatRtlSafeHtml('אשלגן (E_K ≈ −90 mV)', { courseId: '6164' })}</button>
    <button type="button" class="btn btn-secondary btn-sm" data-e="60">${formatRtlSafeHtml('נתרן (E_Na ≈ +60 mV)', { courseId: '6164' })}</button>
    <button type="button" class="btn btn-secondary btn-sm" data-e="-70">${formatRtlSafeHtml('כלור (E_Cl ≈ −70 mV)', { courseId: '6164' })}</button>
  `;
  box.appendChild(presets);

  const metrics = document.createElement('div');
  metrics.className = 'sim-metrics';
  box.appendChild(metrics);

  const fmtSigned = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');

  function update() {
    const df = vm - eIon; // mV
    const current = g * df; // pA (nS * mV = pA)
    ctrl.querySelector('#no-vm-v').textContent = `${fmtSigned(vm)} mV`;
    ctrl.querySelector('#no-e-v').textContent = `${fmtSigned(eIon)} mV`;
    ctrl.querySelector('#no-g-v').textContent = `${g} nS`;

    const dirText = df === 0
      ? 'שיווי משקל — אין זרם נטו (I = 0)'
      : df > 0
        ? 'זרם חיובי (החוצה עבור קטיון כמו K⁺/Na⁺)'
        : 'זרם שלילי (פנימה עבור קטיון כמו Na⁺/K⁺)';

    metrics.innerHTML = `
      <div class="metric-card"><div class="metric-label">${formatRtlSafeHtml('כוח מניע (V_m − E_ion)', { courseId: '6164' })}</div><div class="metric-val ltr-inline">${fmtSigned(df)} mV</div></div>
      <div class="metric-card"><div class="metric-label">${formatRtlSafeHtml('זרם (I = g · (V_m − E_ion))', { courseId: '6164' })}</div><div class="metric-val ltr-inline">${fmtSigned(current)} pA</div></div>
      <div class="metric-card"><div class="metric-label">כיוון תנועה (לקטיון)</div><div style="font-weight:700;font-size:0.88rem;">${formatRtlSafeHtml(dirText, { courseId: '6164' })}</div></div>
    `;
  }

  ctrl.querySelector('#no-vm').addEventListener('input', (e) => { vm = parseInt(e.target.value, 10); update(); });
  ctrl.querySelector('#no-e').addEventListener('input', (e) => { eIon = parseInt(e.target.value, 10); update(); });
  ctrl.querySelector('#no-g').addEventListener('input', (e) => { g = parseInt(e.target.value, 10); update(); });
  presets.querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => {
      eIon = parseInt(b.dataset.e, 10);
      ctrl.querySelector('#no-e').value = String(eIon);
      update();
    });
  });
  update();
}

/* 10. 6110 — Philosophical Argument Map Explorer */
function mountArgumentMapExplorer(box) {
  const ARGS = [
    {
      title: 'ריבוי מימושים (פוטנם / פודור)',
      premises: [
        'הנחה 1: תורת זהות-סוג טוענת שכל סוג מנטלי (למשל כאב) זהה לסוג פיזיקלי אחד (למשל ירי סיבי C).',
        'הנחה 2: יצורים בעלי מבנה פיזי שונה לחלוטין (כגון יונקים, תמנונים או מערכות מלאכותיות) יכולים לחוות כאב למרות מוח שונה.'
      ],
      conclusion: 'מסקנה: סוג מנטלי אינו יכול להיות זהה לסוג פיזיקלי יחיד — לכן תורת זהות-סוג נדחית לטובת פונקציונליזם.',
      objection: 'התנגדות (זהות מקומית / species-specific): אולי "כאב-אדם" זהה למצב פיזיקלי א׳ ו"כאב-תמנון" למצב פיזיקלי ב׳.',
      reply: 'תשובה: פיצול כזה מאבד את ההכללות הפסיכולוגיות המשותפות לכל היצורים החווים כאב.'
    },
    {
      title: 'דואליזם של עצמים (דקארט) והתנגדות אליזבת',
      premises: [
        'הנחה 1: ניתן להעלות על הדעת באופן ברור ומובחן נפש חושבת ללא גוף.',
        'הנחה 2: מה שניתן לתפיסה ברורה ומובחנת כנפרד יכול להתקיים בנפרד (לכן אינם זהים).'
      ],
      conclusion: 'מסקנה: הנפש והגוף הם שני עצמים נפרדים — עצם חושב לא-חומרי ועצם מתפשט במרחב.',
      objection: 'בעיית האינטראקציה (הנסיכה אליזבת): כיצד עצם לא-פיזיקלי וחסר מיקום מרחבי יכול להפעיל כוח סיבתי על גוף חומרי?',
      reply: 'הקושי המרכזי: שמירת אנרגיה וסגירות סיבתית של הפיזיקה הופכות דואליזם אינטראקציוניסטי לקשה במיוחד להגנה.'
    },
    {
      title: 'אומה סינית / קווליה (נד בלוק)',
      premises: [
        'הנחה 1: פונקציונליזם קובע שארגון פונקציונלי זהה (קלט-פלט ומצבים פנימיים) מספיק לקיום מצב מנטלי.',
        'הנחה 2: ניתן לדמות את המבנה הפונקציונלי של מוח אנושי באמצעות מיליארד אנשים המחליפים אותות רדיו למשך שעה.'
      ],
      conclusion: 'מסקנה: לפי הפונקציונליזם למערכת כולה יש חוויה מודעת (Qualia), אך אינטואיטיבית אין לה — ולכן הפונקציונליזם "ליברלי מדי".',
      objection: 'תגובת הפונקציונליסט: האינטואיציה שלנו מוטה בגלל גודל ומהירות; לו המערכת עבדה לאורך זמן, אולי כן היו לה מצבים חווייתיים.',
      reply: 'תוצאה: הוויכוח ממקד את ההבחנה בין תפקוד קוגניטיבי לבין מודעות פנומנלית (Qualia).'
    },
    {
      title: 'שלוש רמות ההסבר (דיוויד מאר)',
      premises: [
        'רמה חישובית (Computational): מה המטרה של המערכת ואיזו פונקציה היא ממפה מקלט לפלט?',
        'רמה אלגוריתמית (Algorithmic): באילו ייצוגים ובאיזה תהליך/אלגוריתם המערכת מבצעת זאת?',
        'רמת מימוש (Implementation): איך האלגוריתם ממומש פיזית (נוירונים / שבב סיליקון)?'
      ],
      conclusion: 'מסקנה: להבנה מלאה של מערכת קוגניטיבית לא מספיק להסתכל רק על נוירונים — חייבים הסבר בכל שלוש הרמות.',
      objection: 'ביקורת: במערכות ביולוגיות שלוש הרמות אינן תמיד בלתי-תלויות לגמרי — אילוצי חומרה מעצבים את האלגוריתם.',
      reply: 'יישום: למרות קשרי הגומלין, חלוקת מאר נשארת מסגרת חיונית להפרדה בין "מה המערכת עושה" לבין "איך היא עושה זאת".'
    }
  ];
  let idx = 0;

  const btns = document.createElement('div');
  btns.className = 'sim-presets';
  ARGS.forEach((a, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = i === 0 ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
    b.textContent = a.title;
    b.addEventListener('click', () => {
      idx = i;
      btns.querySelectorAll('button').forEach((x, xi) => {
        x.className = xi === i ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
      });
      render();
    });
    btns.appendChild(b);
  });
  box.appendChild(btns);
  const out = document.createElement('div');
  box.appendChild(out);

  function render() {
    const a = ARGS[idx];
    out.innerHTML = `
      <div class="arg-map">
        <div class="arg-step arg-premises">
          <strong>1. הנחות הטיעון</strong>
          <ul>${a.premises.map((p) => `<li>${formatRtlSafeHtml(p)}</li>`).join('')}</ul>
        </div>
        <div class="arg-step arg-conclusion">
          <strong>2. מסקנה</strong>
          <p>${formatRtlSafeHtml(a.conclusion)}</p>
        </div>
        <div class="arg-step arg-objection">
          <strong>3. התנגדות מרכזית</strong>
          <p>${formatRtlSafeHtml(a.objection)}</p>
        </div>
        <div class="arg-step arg-reply">
          <strong>4. מענה / הערכת ראיות</strong>
          <p>${formatRtlSafeHtml(a.reply)}</p>
        </div>
      </div>
    `;
  }
  render();
}

/* 11. 51184 — Dual-Process & Predictive Perception Lab */
function mountDualProcessScenarioLab(box) {
  let priorWeight = 70; // % weight on top-down prediction vs bottom-up sensory signal

  const ctrl = document.createElement('div');
  ctrl.className = 'sim-controls';
  ctrl.innerHTML = `
    <div class="slider-field">
      <label for="dp-prior">
        <span>משקל הציפייה המוקדמת (Top-Down Prior) מול הקלט החושי (Bottom-Up)</span>
        <span id="dp-prior-v" class="formula-pill">ציפייה 70% / קלט 30%</span>
      </label>
      <input id="dp-prior" type="range" min="10" max="90" step="10" value="70" />
    </div>
  `;
  box.appendChild(ctrl);
  const out = document.createElement('div');
  box.appendChild(out);

  function update() {
    const sens = 100 - priorWeight;
    ctrl.querySelector('#dp-prior-v').textContent = `ציפייה ${priorWeight}% / קלט ${sens}%`;
    let desc = '';
    let sysNote = '';
    if (priorWeight >= 70) {
      desc = 'המוח נשען חזק על ציפיות מוקדמות (תפיסה מנבאת / Controlled Hallucination): קל יותר "לראות" מה שציפינו לראות גם כשהקלט עמום — סיכון מוגבר להטיות תפיסתיות וחברתיות.';
      sysNote = 'חשיבה מהירה (מערכת 1) שולטת — זולה אנרגטית ומהירה, אך חשופה להטיות.';
    } else if (priorWeight <= 30) {
      desc = 'שגיאת חיזוי חזקה (Prediction Error) מעדכנת את התפיסה לפי הקלט החושי החדש מהעולם.';
      sysNote = 'נדרש מאמץ ובקרה של חשיבה מושכלת (מערכת 2) כדי לבלום תגובה אינטואיטיבית ראשונית.';
    } else {
      desc = 'איזון בין ידע מוקדם לראיות חושיות חדשות — עדכון תפיסתי מבוקר.';
      sysNote = 'מערכת 1 מציעה אינטואיציה ראשונית, ומערכת 2 מנטרת ומתקנת בעת הצורך.';
    }

    out.innerHTML = `
      <div class="sim-metrics">
        <div class="metric-card"><div class="metric-label">ציפייה מוקדמת (Top-Down)</div><div class="metric-val ltr-inline">${priorWeight}%</div></div>
        <div class="metric-card"><div class="metric-label">קלט חושי (Bottom-Up)</div><div class="metric-val ltr-inline">${sens}%</div></div>
        <div class="metric-card" style="text-align:start;"><div class="metric-label">השפעה קוגניטיבית-חברתית</div><div style="font-size:0.86rem;">${formatRtlSafeHtml(sysNote)}</div></div>
      </div>
      <p style="margin:0.55rem 0 0;font-size:0.88rem;color:var(--ink-secondary);">${formatRtlSafeHtml(desc)}</p>
    `;
  }

  ctrl.querySelector('#dp-prior').addEventListener('input', (e) => { priorWeight = parseInt(e.target.value, 10); update(); });
  update();
}
