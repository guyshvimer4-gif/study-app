import { renderExtraWidget } from './widgets-extra.js';
import { formatRtlSafeHtml } from './bidi.js';

// Abramowitz & Stegun approximation for standard normal CDF Φ(z)
export function normalCdf(z) {
  const absZ = Math.abs(z);
  const t = 1 / (1 + 0.2316419 * absZ);
  const d = 0.3989422804014327 * Math.exp(-0.5 * absZ * absZ);
  const poly = t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const p = 1 - d * poly;
  return z >= 0 ? p : 1 - p;
}

function normalPdf(x, mean, sd) {
  const z = (x - mean) / sd;
  return (1 / (sd * Math.sqrt(2 * Math.PI))) * Math.exp(-0.5 * z * z);
}

function buildCurvePath(xMin, xMax, mean, sd, w, h, padX, padBottom, maxPdf) {
  const pts = [];
  const steps = 120;
  const usableW = w - padX * 2;
  const usableH = h - padBottom - 26;
  for (let i = 0; i <= steps; i++) {
    const xVal = xMin + ((xMax - xMin) * i) / steps;
    const yVal = normalPdf(xVal, mean, sd);
    const px = padX + (i / steps) * usableW;
    const py = h - padBottom - (yVal / maxPdf) * usableH;
    pts.push(`${i === 0 ? 'M' : 'L'} ${px.toFixed(2)} ${py.toFixed(2)}`);
  }
  return pts.join(' ');
}

export function renderWidget(container, widgetConfig) {
  if (!widgetConfig) return;
  const box = document.createElement('section');
  box.className = 'widget-box';
  box.setAttribute('aria-label', widgetConfig.title || 'הדמיה אינטראקטיבית');

  const h3 = document.createElement('h3');
  h3.innerHTML = formatRtlSafeHtml(widgetConfig.title || '');
  box.appendChild(h3);

  if (widgetConfig.description) {
    const p = document.createElement('p');
    p.className = 'widget-desc';
    p.innerHTML = formatRtlSafeHtml(widgetConfig.description);
    box.appendChild(p);
  }

  switch (widgetConfig.type) {
    case 'linear_transform_sim':
      mountLinearTransformSim(box);
      break;
    case 'z_ruler_compare':
      mountZRulerCompare(box);
      break;
    case 'skew_vs_normal_svg':
      mountSkewVsNormal(box);
      break;
    case 'normal_z_explorer':
      mountNormalZExplorer(box);
      break;
    case 'scales_explorer':
      mountScalesExplorer(box);
      break;
    case 'mean_median_tug':
      mountMeanMedianTug(box);
      break;
    case 'dispersion_explorer':
      mountDispersionExplorer(box);
      break;
    case 'shape_boxplot_sync':
      mountShapeBoxplotSync(box);
      break;
    case 'correlation_explorer':
      mountCorrelationExplorer(box);
      break;
    case 'regression_variance_sim':
      mountRegressionVarianceSim(box);
      break;
    case 'cramer_table_explorer':
      mountCramerTableExplorer(box);
      break;
    case 'venn_probability_explorer':
      mountVennProbabilityExplorer(box);
      break;
    case 'cond_prob_tree_sim':
      mountCondProbTreeSim(box);
      break;
    default:
      if (!renderExtraWidget(box, widgetConfig)) return;
      break;
  }

  container.appendChild(box);
}

function mountLinearTransformSim(box) {
  const baseMean = 10;
  const baseSd = 2;
  const baseVar = 4;
  let b = 1;
  let a = 0;

  const controls = document.createElement('div');
  controls.className = 'sim-controls';
  controls.innerHTML = `
    <div class="slider-field">
      <label for="sim-b-slider">
        <span>מקדם מתיחה/היפוך (<span class="ltr-inline">b</span>)</span>
        <span id="sim-b-val" class="formula-pill">1</span>
      </label>
      <input id="sim-b-slider" type="range" min="-2" max="3" step="0.5" value="1" />
    </div>
    <div class="slider-field">
      <label for="sim-a-slider">
        <span>קבוע הזזה (<span class="ltr-inline">a</span>)</span>
        <span id="sim-a-val" class="formula-pill">0</span>
      </label>
      <input id="sim-a-slider" type="range" min="-10" max="10" step="1" value="0" />
    </div>
  `;
  box.appendChild(controls);

  const presets = document.createElement('div');
  presets.className = 'sim-presets';
  presets.innerHTML = `
    <button type="button" class="btn btn-secondary btn-sm" data-b="1" data-a="6">הזזה בלבד (<bdi dir="ltr" class="ltr-math">x + 6</bdi>)</button>
    <button type="button" class="btn btn-secondary btn-sm" data-b="2" data-a="0">מתיחה בלבד (<bdi dir="ltr" class="ltr-math">2x</bdi>)</button>
    <button type="button" class="btn btn-secondary btn-sm" data-b="-1" data-a="10">היפוך סקאלה (<bdi dir="ltr" class="ltr-math">−x + 10</bdi>)</button>
    <button type="button" class="btn btn-secondary btn-sm" data-b="1" data-a="0">איפוס</button>
  `;
  box.appendChild(presets);

  const svgWrap = document.createElement('div');
  box.appendChild(svgWrap);

  const metrics = document.createElement('div');
  metrics.className = 'sim-metrics';
  box.appendChild(metrics);

  const bSlider = controls.querySelector('#sim-b-slider');
  const aSlider = controls.querySelector('#sim-a-slider');
  const bLabel = controls.querySelector('#sim-b-val');
  const aLabel = controls.querySelector('#sim-a-val');

  function update() {
    bLabel.textContent = String(b);
    aLabel.textContent = String(a);

    const newMean = b * baseMean + a;
    const newSd = Math.abs(b) * baseSd;
    const newVar = b * b * baseVar;

    const w = 680;
    const h = 210;
    const padX = 40;
    const padBottom = 36;
    const xMin = -32;
    const xMax = 44;
    const mapX = (val) => padX + ((val - xMin) / (xMax - xMin)) * (w - padX * 2);

    const baseMaxPdf = normalPdf(baseMean, baseMean, baseSd);
    const origPath = buildCurvePath(xMin, xMax, baseMean, baseSd, w, h, padX, padBottom, baseMaxPdf);

    let newCurveMarkup = '';
    if (Math.abs(b) > 0.01) {
      const newPath = buildCurvePath(xMin, xMax, newMean, newSd, w, h, padX, padBottom, baseMaxPdf * 1.15);
      newCurveMarkup = `<path d="${newPath}" fill="var(--bg-accent-soft)" fill-opacity="0.72" stroke="var(--primary)" stroke-width="2.6" />`;
    } else {
      const px = mapX(newMean);
      newCurveMarkup = `<line x1="${px}" y1="30" x2="${px}" y2="${h - padBottom}" stroke="var(--primary)" stroke-width="3" />`;
    }

    const ticks = [-30, -20, -10, 0, 10, 20, 30, 40].map((t) => {
      const tx = mapX(t);
      return `<g>
        <line x1="${tx}" y1="${h - padBottom}" x2="${tx}" y2="${h - padBottom + 6}" stroke="var(--ink-muted)" stroke-width="1"/>
        <text x="${tx}" y="${h - padBottom + 20}" text-anchor="middle" fill="var(--ink-muted)" font-size="11" direction="ltr">${t}</text>
      </g>`;
    }).join('');

    const formulaText = `x' = ${b}·x ${a >= 0 ? '+ ' + a : '− ' + Math.abs(a)}`;

    svgWrap.innerHTML = `
      <svg class="widget-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="גרף משווה בין ההתפלגות המקורית להתפלגות אחרי ${formulaText}">
        <line x1="${padX}" y1="${h - padBottom}" x2="${w - padX}" y2="${h - padBottom}" stroke="var(--border-strong)" stroke-width="1.5" />
        ${ticks}
        <path d="${origPath}" fill="none" stroke="var(--ink-muted)" stroke-width="2" stroke-dasharray="6 4" />
        ${newCurveMarkup}
        <circle cx="${mapX(baseMean)}" cy="${h - padBottom}" r="4.5" fill="var(--ink-muted)" />
        <circle cx="${mapX(newMean)}" cy="${h - padBottom}" r="5.5" fill="var(--primary)" />
        <g transform="translate(${padX + 10}, 18)">
          <line x1="0" y1="0" x2="24" y2="0" stroke="var(--ink-muted)" stroke-width="2" stroke-dasharray="5 3" />
          <text x="32" y="4" fill="var(--ink-secondary)" font-size="12" direction="ltr" text-anchor="start">Original (x)</text>
          <line x1="115" y1="0" x2="139" y2="0" stroke="var(--primary)" stroke-width="2.6" />
          <text x="147" y="4" fill="var(--primary)" font-size="12" font-weight="700" direction="ltr" text-anchor="start">${formulaText}</text>
        </g>
      </svg>
    `;

    metrics.innerHTML = `
      <div class="metric-card">
        <div class="metric-label">ממוצע חדש (<span class="ltr-inline">x̄'</span>)</div>
        <div class="metric-val ltr-inline">${newMean.toFixed(1)}</div>
        <div class="metric-before">לפני: <span class="ltr-inline">10.0</span></div>
      </div>
      <div class="metric-card">
        <div class="metric-label">סטיית תקן חדשה (<span class="ltr-inline">S'</span>)</div>
        <div class="metric-val ltr-inline">${newSd.toFixed(1)}</div>
        <div class="metric-before">לפני: <span class="ltr-inline">2.0</span> (<span class="ltr-inline">|b| · S</span>)</div>
      </div>
      <div class="metric-card">
        <div class="metric-label">שונות חדשה (<span class="ltr-inline">V'</span>)</div>
        <div class="metric-val ltr-inline">${newVar.toFixed(1)}</div>
        <div class="metric-before">לפני: <span class="ltr-inline">4.0</span> (<span class="ltr-inline">b² · V</span>)</div>
      </div>
    `;
  }

  bSlider.addEventListener('input', () => { b = parseFloat(bSlider.value); update(); });
  aSlider.addEventListener('input', () => { a = parseFloat(aSlider.value); update(); });
  presets.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      b = parseFloat(btn.dataset.b);
      a = parseFloat(btn.dataset.a);
      bSlider.value = String(b);
      aSlider.value = String(a);
      update();
    });
  });

  update();
}

function mountZRulerCompare(box) {
  const w = 700;
  const h = 215;
  const padX = 148;
  const usableW = w - padX - 42;
  const zToX = (z) => padX + ((z + 3) / 6) * usableW;

  const zTicks = [-3, -2, -1, 0, 1, 2, 3].map((z) => {
    const x = zToX(z);
    return `
      <line x1="${x}" y1="42" x2="${x}" y2="178" stroke="var(--border)" stroke-dasharray="${z === 0 ? '' : '3 4'}" stroke-width="${z === 0 ? 2 : 1}" />
      <text x="${x}" y="196" text-anchor="middle" fill="var(--primary)" font-weight="700" font-size="12" direction="ltr">${z > 0 ? '+' + z : z}</text>
      <text x="${x}" y="70" text-anchor="middle" fill="var(--ink-secondary)" font-size="11" direction="ltr">${60 + z * 5}</text>
      <text x="${x}" y="124" text-anchor="middle" fill="var(--ink-secondary)" font-size="11" direction="ltr">${110 + z * 8}</text>
    `;
  }).join('');

  box.insertAdjacentHTML('beforeend', `
    <svg class="widget-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="סרגל השוואה בין מבחן זיכרון עבודה ומבחן זיהוי דפוסים באמצעות ציוני תקן Z">
      <text x="${padX - 16}" y="53" text-anchor="start" fill="var(--ink)" font-size="12.5" font-weight="700" direction="rtl">זיכרון עבודה</text>
      <text x="${padX - 16}" y="70" text-anchor="end" fill="var(--ink-muted)" font-size="10.5" direction="ltr">x̄=60, S=5</text>
      <line x1="${padX}" y1="54" x2="${w - 42}" y2="54" stroke="var(--border-strong)" stroke-width="2" />

      <text x="${padX - 16}" y="107" text-anchor="start" fill="var(--ink)" font-size="12.5" font-weight="700" direction="rtl">זיהוי דפוסים</text>
      <text x="${padX - 16}" y="124" text-anchor="end" fill="var(--ink-muted)" font-size="10.5" direction="ltr">x̄=110, S=8</text>
      <line x1="${padX}" y1="108" x2="${w - 42}" y2="108" stroke="var(--border-strong)" stroke-width="2" />

      <text x="${padX - 16}" y="179" text-anchor="start" fill="var(--primary)" font-size="13" font-weight="800" direction="rtl">סרגל Z אחיד</text>
      <line x1="${padX}" y1="176" x2="${w - 42}" y2="176" stroke="var(--primary)" stroke-width="2.5" />

      ${zTicks}

      <circle cx="${zToX(1.6)}" cy="54" r="6.5" fill="var(--amber)" />
      <text x="${zToX(1.6)}" y="34" text-anchor="middle" fill="var(--amber-ink)" font-size="11.5" font-weight="700" direction="ltr">68 → Z=+1.6</text>

      <circle cx="${zToX(2.0)}" cy="108" r="6.5" fill="var(--ok)" />
      <text x="${zToX(2.0)}" y="92" text-anchor="middle" fill="var(--ok-ink)" font-size="11.5" font-weight="700" direction="ltr">126 → Z=+2.0</text>
    </svg>
  `);
}

function mountSkewVsNormal(box) {
  const w = 680;
  const h = 190;
  const normBaseY = 152;
  const normPath = buildCurvePath(-3.2, 3.2, 0, 1, 310, 180, 24, 28, 0.42);

  // Shaded left half of normal
  const leftPts = [];
  for (let i = 0; i <= 40; i++) {
    const z = -3.2 + (3.2 * i) / 40;
    const px = 24 + ((z + 3.2) / 6.4) * (310 - 48);
    const py = 180 - 28 - (normalPdf(z, 0, 1) / 0.42) * (180 - 54);
    leftPts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
  }
  const normLeftFill = `M 24,${normBaseY} L ${leftPts.join(' L ')} L 155,${normBaseY} Z`;

  // Right-skewed synthetic curve (shifted right panel x+350)
  const skewFn = (t) => (t <= 0 ? 0 : Math.pow(t, 1.8) * Math.exp(-1.15 * t));
  const skewMax = skewFn(1.8 / 1.15);
  const skewMeanT = 2.8 / 1.15; // gamma(k+1, theta) mean = 2.8 / 1.15 ≈ 2.43
  const sPts = [];
  const sFill = [];
  const sLeft = 365;
  const sW = 290;
  const mapSx = (t) => sLeft + (t / 7.5) * sW;
  const mapSy = (val) => normBaseY - (val / skewMax) * 105;

  for (let i = 0; i <= 90; i++) {
    const t = (7.5 * i) / 90;
    const px = mapSx(t);
    const py = mapSy(skewFn(t));
    sPts.push(`${i === 0 ? 'M' : 'L'} ${px.toFixed(1)} ${py.toFixed(1)}`);
    if (t <= skewMeanT) sFill.push(`${px.toFixed(1)},${py.toFixed(1)}`);
  }
  const meanX = mapSx(skewMeanT);
  const skewLeftFill = `M ${sLeft},${normBaseY} L ${sFill.join(' L ')} L ${meanX.toFixed(1)},${normBaseY} Z`;

  box.insertAdjacentHTML('beforeend', `
    <svg class="widget-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="השוואת מיקום הממוצע Z=0 בהתפלגות נורמלית (50%) לעומת אסימטרית ימנית (מעל 50%)">
      <!-- Panel 1: Normal -->
      <text x="155" y="22" text-anchor="middle" fill="var(--ink)" font-size="13" font-weight="700">התפלגות נורמלית (סימטרית)</text>
      <path d="${normLeftFill}" fill="var(--bg-accent-soft)" />
      <path d="${normPath}" fill="none" stroke="var(--primary)" stroke-width="2.4" />
      <line x1="24" y1="${normBaseY}" x2="286" y2="${normBaseY}" stroke="var(--border-strong)" stroke-width="1.5" />
      <line x1="155" y1="40" x2="155" y2="${normBaseY}" stroke="var(--primary)" stroke-width="2" stroke-dasharray="4 3" />
      <text x="115" y="128" text-anchor="middle" fill="var(--primary)" font-weight="800" font-size="13">50%</text>
      <text x="155" y="172" text-anchor="middle" fill="var(--ink-secondary)" font-size="11.5" direction="ltr">Z = 0 (Md = x̄)</text>

      <!-- Divider -->
      <line x1="336" y1="16" x2="336" y2="176" stroke="var(--border)" stroke-width="1" />

      <!-- Panel 2: Right skewed -->
      <text x="510" y="22" text-anchor="middle" fill="var(--ink)" font-size="13" font-weight="700">התפלגות אסימטרית (זנב ימני)</text>
      <path d="${skewLeftFill}" fill="var(--bg-warn-soft)" />
      <path d="${sPts.join(' ')}" fill="none" stroke="var(--amber)" stroke-width="2.4" />
      <line x1="${sLeft}" y1="${normBaseY}" x2="${sLeft + sW}" y2="${normBaseY}" stroke="var(--border-strong)" stroke-width="1.5" />
      <line x1="${meanX.toFixed(1)}" y1="46" x2="${meanX.toFixed(1)}" y2="${normBaseY}" stroke="var(--amber)" stroke-width="2" stroke-dasharray="4 3" />
      <text x="${(sLeft + 62)}" y="128" text-anchor="middle" fill="var(--amber-ink)" font-weight="800" font-size="13">~59%</text>
      <text x="${meanX.toFixed(1)}" y="172" text-anchor="middle" fill="var(--ink-secondary)" font-size="11.5" direction="ltr">Z = 0 (x̄ &gt; Md)</text>
    </svg>
  `);
}

function mountNormalZExplorer(box) {
  let zVal = 1.5;
  let mode = 'left'; // 'left' | 'right'

  const controls = document.createElement('div');
  controls.className = 'sim-controls';
  controls.innerHTML = `
    <div class="slider-field">
      <label for="norm-z-slider">
        <span>ציון תקן (<span class="ltr-inline">Z</span>)</span>
        <span id="norm-z-val" class="formula-pill">1.50</span>
      </label>
      <input id="norm-z-slider" type="range" min="-3" max="3" step="0.05" value="1.5" />
    </div>
    <div style="display:flex;align-items:flex-end;gap:0.6rem;flex-wrap:wrap;">
      <div class="segmented-toggle" role="group" aria-label="בחירת שטח מוצלל">
        <button type="button" data-mode="left" class="is-selected">שטח משמאל (אחוזון)</button>
        <button type="button" data-mode="right">שטח מימין (מעל Z)</button>
      </div>
    </div>
  `;
  box.appendChild(controls);

  const svgWrap = document.createElement('div');
  box.appendChild(svgWrap);

  const readout = document.createElement('div');
  readout.className = 'sim-metrics';
  box.appendChild(readout);

  const slider = controls.querySelector('#norm-z-slider');
  const valLabel = controls.querySelector('#norm-z-val');
  const modeBtns = controls.querySelectorAll('.segmented-toggle button');

  function update() {
    const zStr = (zVal > 0 ? '+' : '') + zVal.toFixed(2);
    valLabel.textContent = zStr;

    const leftPct = normalCdf(zVal) * 100;
    const rightPct = 100 - leftPct;

    const w = 680;
    const h = 195;
    const padX = 36;
    const padBottom = 34;
    const baseY = h - padBottom;
    const usableW = w - padX * 2;
    const usableH = h - padBottom - 24;
    const xMin = -3.4;
    const xMax = 3.4;
    const mapX = (z) => padX + ((z - xMin) / (xMax - xMin)) * usableW;
    const mapY = (p) => baseY - (p / 0.42) * usableH;

    const curvePath = buildCurvePath(xMin, xMax, 0, 1, w, h, padX, padBottom, 0.42);

    const startZ = mode === 'left' ? xMin : zVal;
    const endZ = mode === 'left' ? zVal : xMax;
    const fillPts = [];
    const steps = 60;
    for (let i = 0; i <= steps; i++) {
      const z = startZ + ((endZ - startZ) * i) / steps;
      fillPts.push(`${mapX(z).toFixed(2)},${mapY(normalPdf(z, 0, 1)).toFixed(2)}`);
    }
    const shadePath = `M ${mapX(startZ).toFixed(2)},${baseY} L ${fillPts.join(' L ')} L ${mapX(endZ).toFixed(2)},${baseY} Z`;

    const ticks = [-3, -2, -1, 0, 1, 2, 3].map((t) => {
      const tx = mapX(t);
      return `<g>
        <line x1="${tx}" y1="${baseY}" x2="${tx}" y2="${baseY + 5}" stroke="var(--ink-muted)" stroke-width="1"/>
        <text x="${tx}" y="${baseY + 19}" text-anchor="middle" fill="var(--ink-muted)" font-size="11.5" direction="ltr">${t > 0 ? '+' + t : t}</text>
      </g>`;
    }).join('');

    const zx = mapX(zVal);
    const zy = mapY(normalPdf(zVal, 0, 1));

    svgWrap.innerHTML = `
      <svg class="widget-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="עקומה נורמלית תקנית עם הצללה עבור Z=${zStr}">
        <path d="${shadePath}" fill="var(--primary)" fill-opacity="0.28" />
        <path d="${curvePath}" fill="none" stroke="var(--primary)" stroke-width="2.6" />
        <line x1="${padX}" y1="${baseY}" x2="${w - padX}" y2="${baseY}" stroke="var(--border-strong)" stroke-width="1.5" />
        <line x1="${zx}" y1="${zy}" x2="${zx}" y2="${baseY}" stroke="var(--primary)" stroke-width="2" stroke-dasharray="4 3" />
        <circle cx="${zx}" cy="${zy}" r="4.5" fill="var(--primary)" />
        ${ticks}
      </svg>
    `;

    readout.innerHTML = `
      <div class="metric-card">
        <div class="metric-label">שטח משמאל (אחוזון)</div>
        <div class="metric-val ltr-inline">${leftPct.toFixed(2)}%</div>
        <div class="metric-before">נקרא ישירות מטבלת Z</div>
      </div>
      <div class="metric-card">
        <div class="metric-label">שטח מימין (מעל Z)</div>
        <div class="metric-val ltr-inline">${rightPct.toFixed(2)}%</div>
        <div class="metric-before"><span class="ltr-inline">100% − ${leftPct.toFixed(2)}%</span></div>
      </div>
    `;
  }

  slider.addEventListener('input', () => {
    zVal = parseFloat(slider.value);
    update();
  });

  modeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      mode = btn.dataset.mode;
      modeBtns.forEach((b) => b.classList.toggle('is-selected', b === btn));
      update();
    });
  });

  update();
}

// ============================================================================
// Lesson 1: Measurement Scales Explorer
// ============================================================================
function mountScalesExplorer(box) {
  const scales = {
    nominal: {
      name: 'שמי (Nominal)',
      relations: 'שווה / שונה בלבד (אין סדר ואין מרחק)',
      examples: 'סוג מנוי, קוד סניף, קבוצת טיפול בניסוי',
      center: 'שכיח (Mode) בלבד',
      dispersion: 'אחוז טעויות מהשכיח (%Error)',
      association: 'מדד קרמר (V) וחי בריבוע',
      charts: 'דיאגרמת עמודות; עוגה רק למעט רמות'
    },
    ordinal: {
      name: 'סדר (Ordinal)',
      relations: 'שווה/שונה + גדול/קטן (אין משמעות להפרשים)',
      examples: 'דרגת קושי, חגורה באמנות לחימה, רמת שביעות רצון קצרה',
      center: 'שכיח, חציון (Median)',
      dispersion: 'אחוז טעויות (ובזהירות רבעונים)',
      association: 'מתאם ספירמן (r_s) או קרמר',
      charts: 'עמודות לפי סדר הרמות (לא עוגה!)'
    },
    quasi: {
      name: 'קוואזי-רווח (Quasi-interval)',
      relations: 'פורמלית סולם סדר, אך עם לפחות 5 רמות — מטפלים בו כרווח לצרכים מעשיים',
      examples: 'שאלון דירוג 1–7, הערכת שביעות רצון 1–10',
      center: 'שכיח, חציון, ממוצע (בהנחת עבודה)',
      dispersion: 'IQR, MAD, סטיית תקן (בהנחת עבודה)',
      association: 'ספירמן (בטוח) או פירסון (נפוץ במחקר)',
      charts: 'Boxplot או עמודות עם קווי שגיאה'
    },
    intervalRatio: {
      name: 'רווח-מנה (Interval / Ratio)',
      relations: 'סדר + מרחקים שווים ואמיתיים (במנה יש גם אפס מוחלט)',
      examples: 'זמן תגובה, אורך, כמות שעות שינה, טמפרטורה',
      center: 'שכיח, חציון, ממוצע',
      dispersion: 'Range, IQR, MAD, שונות, סטיית תקן',
      association: 'פירסון (r), ספירמן (r_s), רגרסיה לינארית',
      charts: 'היסטוגרמה, Boxplot, דיאגרמת פיזור (לשני משתנים)'
    }
  };

  let active = 'nominal';
  const toggle = document.createElement('div');
  toggle.className = 'sim-presets';
  for (const [k, s] of Object.entries(scales)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-sm ' + (k === active ? 'btn-primary' : 'btn-secondary');
    btn.textContent = s.name;
    btn.dataset.scale = k;
    toggle.appendChild(btn);
  }
  box.appendChild(toggle);

  const card = document.createElement('div');
  card.className = 'scales-card';
  box.appendChild(card);

  function render() {
    const s = scales[active];
    card.innerHTML = `
      <div class="scales-card-item"><strong>יחסים מותרים</strong><span>${s.relations}</span></div>
      <div class="scales-card-item"><strong>דוגמאות</strong><span>${s.examples}</span></div>
      <div class="scales-card-item"><strong>מדדי מרכז</strong><span>${s.center}</span></div>
      <div class="scales-card-item"><strong>מדדי פיזור</strong><span>${s.dispersion}</span></div>
      <div class="scales-card-item"><strong>מדדי קשר</strong><span>${formatRtlSafeHtml(s.association, { courseId: '51102' })}</span></div>
      <div class="scales-card-item"><strong>גרפים מתאימים</strong><span>${s.charts}</span></div>
    `;
    toggle.querySelectorAll('button').forEach((b) => {
      const sel = b.dataset.scale === active;
      b.classList.toggle('btn-primary', sel);
      b.classList.toggle('btn-secondary', !sel);
    });
  }

  toggle.querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => { active = b.dataset.scale; render(); });
  });
  render();
}

// ============================================================================
// Lesson 2: Mean vs Median Tug-of-War
// ============================================================================
function mountMeanMedianTug(box) {
  const fixed = [10, 12, 14, 16];
  let outlier = 18;

  const ctrl = document.createElement('div');
  ctrl.className = 'slider-field';
  ctrl.innerHTML = `
    <label for="mm-slider">
      <span>ערך התצפית החמישית (<bdi dir="ltr" class="ltr-math">[10, 12, 14, 16, X]</bdi>)</span>
      <span id="mm-x-val" class="formula-pill">18</span>
    </label>
    <input id="mm-slider" type="range" min="16" max="80" step="2" value="18" />
  `;
  box.appendChild(ctrl);

  const svgWrap = document.createElement('div');
  svgWrap.style.marginBlockStart = '0.75rem';
  box.appendChild(svgWrap);

  const metrics = document.createElement('div');
  metrics.className = 'sim-metrics';
  box.appendChild(metrics);

  const slider = ctrl.querySelector('#mm-slider');
  const xLabel = ctrl.querySelector('#mm-x-val');

  function update() {
    xLabel.textContent = String(outlier);
    const arr = [...fixed, outlier];
    const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
    const median = 14;
    const saeMed = arr.reduce((a, v) => a + Math.abs(v - median), 0);
    const saeMean = arr.reduce((a, v) => a + Math.abs(v - mean), 0);
    const sseMed = arr.reduce((a, v) => a + (v - median) ** 2, 0);
    const sseMean = arr.reduce((a, v) => a + (v - mean) ** 2, 0);

    const w = 680, h = 140, padX = 40, axisY = 86;
    const mapX = (v) => padX + (v / 85) * (w - padX * 2);

    const ticks = [0, 10, 20, 30, 40, 50, 60, 70, 80].map((t) => `
      <line x1="${mapX(t)}" y1="${axisY}" x2="${mapX(t)}" y2="${axisY + 6}" stroke="var(--ink-muted)" stroke-width="1"/>
      <text x="${mapX(t)}" y="${axisY + 21}" text-anchor="middle" fill="var(--ink-muted)" font-size="11" direction="ltr">${t}</text>
    `).join('');

    const dots = fixed.map((v) => `<circle cx="${mapX(v)}" cy="${axisY}" r="5.5" fill="var(--ink-secondary)" />`).join('')
      + `<circle cx="${mapX(outlier)}" cy="${axisY}" r="7" fill="var(--err)" />`;

    svgWrap.innerHTML = `
      <svg class="widget-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="השוואת תזוזת הממוצע מול החציון הקבוע">
        <line x1="${padX}" y1="${axisY}" x2="${w - padX}" y2="${axisY}" stroke="var(--border-strong)" stroke-width="2" />
        ${ticks}
        ${dots}
        <line x1="${mapX(median)}" y1="28" x2="${mapX(median)}" y2="${axisY - 8}" stroke="var(--ok)" stroke-width="2.6" />
        <text x="${mapX(median)}" y="20" text-anchor="middle" fill="var(--ok-ink)" font-size="12" font-weight="700" direction="ltr">Md = 14</text>
        <line x1="${mapX(mean)}" y1="44" x2="${mapX(mean)}" y2="${axisY - 8}" stroke="var(--primary)" stroke-width="2.6" stroke-dasharray="5 3" />
        <text x="${mapX(mean)}" y="39" text-anchor="middle" fill="var(--primary)" font-size="12" font-weight="700" direction="ltr">x̄ = ${mean.toFixed(1)}</text>
      </svg>
    `;

    metrics.innerHTML = `
      <div class="metric-card"><div class="metric-label">ממוצע (<bdi dir="ltr">x̄</bdi>)</div><div class="metric-val ltr-inline">${mean.toFixed(1)}</div><div class="metric-before">נמשך עם הקיצון</div></div>
      <div class="metric-card"><div class="metric-label">חציון (<bdi dir="ltr">Md</bdi>)</div><div class="metric-val ltr-inline">${median}</div><div class="metric-before">עמיד לערך הקיצון</div></div>
      <div class="metric-card"><div class="metric-label">סכום סטיות מוחלטות</div><div class="metric-val ltr-inline" style="font-size:0.9rem;">Md:${saeMed.toFixed(0)} | x̄:${saeMean.toFixed(1)}</div><div class="metric-before">החציון תמיד ממזער</div></div>
      <div class="metric-card"><div class="metric-label">סכום סטיות ריבועיות</div><div class="metric-val ltr-inline" style="font-size:0.9rem;">x̄:${sseMean.toFixed(0)} | Md:${sseMed.toFixed(0)}</div><div class="metric-before">הממוצע תמיד ממזער</div></div>
    `;
  }

  slider.addEventListener('input', () => { outlier = parseFloat(slider.value); update(); });
  update();
}

// ============================================================================
// Lesson 3: Dispersion Explorer (Range vs IQR vs S vs V)
// ============================================================================
function mountDispersionExplorer(box) {
  const base = [10, 12, 13, 14, 15, 16];
  let maxVal = 18;

  const ctrl = document.createElement('div');
  ctrl.className = 'slider-field';
  ctrl.innerHTML = `
    <label for="disp-slider">
      <span>שנו את הערך הגבוה ביותר (<bdi dir="ltr" class="ltr-math">[10, 12, 13, 14, 15, 16, X]</bdi>)</span>
      <span id="disp-x-val" class="formula-pill">18</span>
    </label>
    <input id="disp-slider" type="range" min="16" max="50" step="1" value="18" />
  `;
  box.appendChild(ctrl);

  const svgWrap = document.createElement('div');
  svgWrap.style.marginBlockStart = '0.75rem';
  box.appendChild(svgWrap);

  const metrics = document.createElement('div');
  metrics.className = 'sim-metrics';
  box.appendChild(metrics);

  const slider = ctrl.querySelector('#disp-slider');
  const xLabel = ctrl.querySelector('#disp-x-val');

  function update() {
    xLabel.textContent = String(maxVal);
    const arr = [...base, maxVal];
    const n = arr.length;
    const mean = arr.reduce((a, b) => a + b, 0) / n;
    const variance = arr.reduce((a, v) => a + (v - mean) ** 2, 0) / n;
    const sd = Math.sqrt(variance);
    const range = maxVal - arr[0];
    // For n=7, median=arr[3]=14; lower half [10,12,13] -> Q1=12; upper half [15,16,maxVal] -> Q3=16
    const q1 = 12, q3 = 16, iqr = q3 - q1;

    const w = 680, h = 135, padX = 36, y = 78;
    const mapX = (v) => padX + ((v - 8) / 44) * (w - padX * 2);

    svgWrap.innerHTML = `
      <svg class="widget-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="תרשים נקודות של פיזור וטווח בין רבעוני">
        <line x1="${padX}" y1="${y}" x2="${w - padX}" y2="${y}" stroke="var(--border-strong)" stroke-width="2" />
        <rect x="${mapX(q1)}" y="${y - 22}" width="${mapX(q3) - mapX(q1)}" height="44" fill="var(--bg-accent-soft)" stroke="var(--primary)" stroke-width="2" rx="4" />
        <text x="${(mapX(q1) + mapX(q3)) / 2}" y="${y - 30}" text-anchor="middle" fill="var(--primary)" font-size="11.5" font-weight="700" direction="ltr">IQR = 4 (Q1=12..Q3=16)</text>
        ${base.map((v) => `<circle cx="${mapX(v)}" cy="${y}" r="5.5" fill="var(--ink)" />`).join('')}
        <circle cx="${mapX(maxVal)}" cy="${y}" r="7" fill="var(--err)" />
        <text x="${mapX(10)}" y="${y + 28}" text-anchor="middle" fill="var(--ink-muted)" font-size="11" direction="ltr">10</text>
        <text x="${mapX(25)}" y="${y + 28}" text-anchor="middle" fill="var(--ink-muted)" font-size="11" direction="ltr">25</text>
        <text x="${mapX(40)}" y="${y + 28}" text-anchor="middle" fill="var(--ink-muted)" font-size="11" direction="ltr">40</text>
        <text x="${mapX(50)}" y="${y + 28}" text-anchor="middle" fill="var(--ink-muted)" font-size="11" direction="ltr">50</text>
      </svg>
    `;

    metrics.innerHTML = `
      <div class="metric-card"><div class="metric-label">טווח (<bdi dir="ltr">Range</bdi>)</div><div class="metric-val ltr-inline">${range}</div><div class="metric-before">קופץ מיד עם החריג</div></div>
      <div class="metric-card"><div class="metric-label">טווח בין-רבעוני (<bdi dir="ltr">IQR</bdi>)</div><div class="metric-val ltr-inline">${iqr}</div><div class="metric-before">קבוע לחלוטין!</div></div>
      <div class="metric-card"><div class="metric-label">שונות (<bdi dir="ltr">S²</bdi>, ב־<bdi dir="ltr">n</bdi>)</div><div class="metric-val ltr-inline">${variance.toFixed(1)}</div><div class="metric-before">יחידות בריבוע</div></div>
      <div class="metric-card"><div class="metric-label">סטיית תקן (<bdi dir="ltr">S</bdi>)</div><div class="metric-val ltr-inline">${sd.toFixed(2)}</div><div class="metric-before">יחידות המקור</div></div>
    `;
  }

  slider.addEventListener('input', () => { maxVal = parseFloat(slider.value); update(); });
  update();
}

// ============================================================================
// Lesson 4: Distribution Shape synced with Boxplot
// ============================================================================
function mountShapeBoxplotSync(box) {
  const modes = {
    sym: { label: 'סימטרית', note: 'Mo = Md = x̄ · החציון במרכז הקופסה והשפמים שווים באורכם.' },
    pos: { label: 'אסימטרית חיובית (זנב ימני)', note: 'Mo < Md < x̄ · החציון קרוב ל-Q1 והשפם הימני ארוך.' },
    neg: { label: 'אסימטרית שלילית (זנב שמאלי)', note: 'x̄ < Md < Mo · החציון קרוב ל-Q3 והשפם השמאלי ארוך.' },
    bi:  { label: 'דו-שיאית (מסתתרת מאחורי Boxplot!)', note: 'Boxplot סימטרי לחלוטין יכול להסתיר שני שיאים נפרדים!' }
  };
  let active = 'pos';

  const btns = document.createElement('div');
  btns.className = 'sim-presets';
  for (const [k, m] of Object.entries(modes)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-sm ' + (k === active ? 'btn-primary' : 'btn-secondary');
    b.textContent = m.label;
    b.dataset.mode = k;
    btns.appendChild(b);
  }
  box.appendChild(btns);

  const svgWrap = document.createElement('div');
  box.appendChild(svgWrap);

  const caption = document.createElement('p');
  caption.className = 'widget-desc';
  caption.style.marginBlockStart = '0.6rem';
  caption.style.marginBlockEnd = '0';
  box.appendChild(caption);

  function render() {
    const w = 680, h = 230, baseY = 128, padX = 50, uW = w - padX * 2;
    const mapX = (t) => padX + t * uW;
    let fn, q1, q2, q3, wMin, wMax, mo, md, mean;

    if (active === 'sym') {
      fn = (t) => Math.exp(-Math.pow((t - 0.5) / 0.16, 2));
      q1 = 0.39; q2 = 0.50; q3 = 0.61; wMin = 0.14; wMax = 0.86; mo = 0.50; md = 0.50; mean = 0.50;
    } else if (active === 'pos') {
      fn = (t) => (t <= 0.04 ? 0 : Math.pow(t - 0.04, 1.4) * Math.exp(-7.5 * (t - 0.04)) * 26);
      q1 = 0.18; q2 = 0.28; q3 = 0.45; wMin = 0.06; wMax = 0.90; mo = 0.20; md = 0.28; mean = 0.37;
    } else if (active === 'neg') {
      fn = (t) => { const u = 1 - t; return u <= 0.04 ? 0 : Math.pow(u - 0.04, 1.4) * Math.exp(-7.5 * (u - 0.04)) * 26; };
      q1 = 0.55; q2 = 0.72; q3 = 0.82; wMin = 0.10; wMax = 0.94; mo = 0.80; md = 0.72; mean = 0.63;
    } else {
      fn = (t) => 0.9 * Math.exp(-Math.pow((t - 0.26) / 0.10, 2)) + 0.9 * Math.exp(-Math.pow((t - 0.74) / 0.10, 2));
      q1 = 0.26; q2 = 0.50; q3 = 0.74; wMin = 0.08; wMax = 0.92; mo = 0.26; md = 0.50; mean = 0.50;
    }

    const pts = [];
    for (let i = 0; i <= 120; i++) {
      const t = i / 120;
      const y = baseY - Math.min(1, fn(t)) * 90;
      pts.push(`${i === 0 ? 'M' : 'L'} ${mapX(t).toFixed(1)} ${y.toFixed(1)}`);
    }

    const boxY = 162, boxH = 38;
    svgWrap.innerHTML = `
      <svg class="widget-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="עקומת צפיפות מסונכרנת מעל Boxplot">
        <path d="${pts.join(' ')}" fill="var(--bg-accent-soft)" fill-opacity="0.7" stroke="var(--primary)" stroke-width="2.5" />
        <line x1="${padX}" y1="${baseY}" x2="${w - padX}" y2="${baseY}" stroke="var(--border-strong)" stroke-width="1.5" />

        <line x1="${mapX(mo)}" y1="26" x2="${mapX(mo)}" y2="${baseY}" stroke="var(--ink-muted)" stroke-width="1.8" stroke-dasharray="3 3" />
        <text x="${mapX(mo)}" y="20" text-anchor="middle" fill="var(--ink-secondary)" font-size="11" font-weight="700" direction="ltr">Mo</text>

        <line x1="${mapX(md)}" y1="36" x2="${mapX(md)}" y2="${baseY}" stroke="var(--ok)" stroke-width="2" stroke-dasharray="4 3" />
        <text x="${mapX(md)}" y="143" text-anchor="middle" fill="var(--ok-ink)" font-size="11" font-weight="700" direction="ltr">Md</text>

        <line x1="${mapX(mean)}" y1="42" x2="${mapX(mean)}" y2="${baseY}" stroke="var(--amber)" stroke-width="2.2" />
        <text x="${mapX(mean)}" y="34" text-anchor="middle" fill="var(--amber-ink)" font-size="11" font-weight="700" direction="ltr">x̄</text>

        <!-- Boxplot synced underneath -->
        <line x1="${mapX(wMin)}" y1="${boxY + boxH / 2}" x2="${mapX(q1)}" y2="${boxY + boxH / 2}" stroke="var(--ink)" stroke-width="2" />
        <line x1="${mapX(q3)}" y1="${boxY + boxH / 2}" x2="${mapX(wMax)}" y2="${boxY + boxH / 2}" stroke="var(--ink)" stroke-width="2" />
        <line x1="${mapX(wMin)}" y1="${boxY + 8}" x2="${mapX(wMin)}" y2="${boxY + boxH - 8}" stroke="var(--ink)" stroke-width="2" />
        <line x1="${mapX(wMax)}" y1="${boxY + 8}" x2="${mapX(wMax)}" y2="${boxY + boxH - 8}" stroke="var(--ink)" stroke-width="2" />
        <rect x="${mapX(q1)}" y="${boxY}" width="${mapX(q3) - mapX(q1)}" height="${boxH}" fill="var(--bg-accent-soft)" stroke="var(--primary)" stroke-width="2.2" rx="4" />
        <line x1="${mapX(q2)}" y1="${boxY}" x2="${mapX(q2)}" y2="${boxY + boxH}" stroke="var(--ok)" stroke-width="3" />
        <text x="${mapX(q1)}" y="${boxY + boxH + 16}" text-anchor="middle" fill="var(--ink-muted)" font-size="10.5" direction="ltr">Q1</text>
        <text x="${mapX(q2)}" y="${boxY + boxH + 16}" text-anchor="middle" fill="var(--ok-ink)" font-size="10.5" font-weight="700" direction="ltr">Q2</text>
        <text x="${mapX(q3)}" y="${boxY + boxH + 16}" text-anchor="middle" fill="var(--ink-muted)" font-size="10.5" direction="ltr">Q3</text>
      </svg>
    `;
    caption.textContent = modes[active].note;
    btns.querySelectorAll('button').forEach((b) => {
      const sel = b.dataset.mode === active;
      b.classList.toggle('btn-primary', sel);
      b.classList.toggle('btn-secondary', !sel);
    });
  }

  btns.querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => { active = b.dataset.mode; render(); });
  });
  render();
}

// ============================================================================
// Lesson 6: Correlation Explorer (Pearson vs Spearman)
// ============================================================================
function calcPearson(xs, ys) {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, dx2 = 0, dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx, dy = ys[i] - my;
    num += dx * dy; dx2 += dx * dx; dy2 += dy * dy;
  }
  return dx2 === 0 || dy2 === 0 ? 0 : num / Math.sqrt(dx2 * dy2);
}

function rankArray(vals) {
  const indexed = vals.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = new Array(vals.length);
  for (let i = 0; i < indexed.length; ) {
    let j = i;
    while (j < indexed.length && indexed[j].v === indexed[i].v) j++;
    const avgRank = (i + 1 + j) / 2;
    for (let k = i; k < j; k++) ranks[indexed[k].i] = avgRank;
    i = j;
  }
  return ranks;
}

function mountCorrelationExplorer(box) {
  const presets = {
    pos: { label: 'לינארי חיובי', pts: [[1,2],[2,3],[3,4.2],[4,5],[5,6.4],[6,7.1],[7,8.5],[8,9.2]] },
    neg: { label: 'לינארי שלילי', pts: [[1,9],[2,8.1],[3,6.8],[4,5.7],[5,5.1],[6,3.6],[7,2.8],[8,1.5]] },
    mono: { label: 'מונוטוני לא-לינארי', pts: [[1,1],[2,1.2],[3,1.6],[4,2.2],[5,3.4],[6,5.2],[7,7.8],[8,11]] },
    u: { label: 'עקמומי (U)', pts: [[1,10],[2,5.5],[3,2.5],[4,1.2],[5,1.2],[6,2.5],[7,5.5],[8,10]] },
    outlier: { label: 'נקודה חריגה', pts: [[1,4],[2,5],[3,4],[4,5],[5,4],[6,5],[7,4],[12,12]] }
  };
  let active = 'mono';

  const btns = document.createElement('div');
  btns.className = 'sim-presets';
  for (const [k, p] of Object.entries(presets)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-sm ' + (k === active ? 'btn-primary' : 'btn-secondary');
    b.textContent = p.label;
    b.dataset.preset = k;
    btns.appendChild(b);
  }
  box.appendChild(btns);

  const svgWrap = document.createElement('div');
  box.appendChild(svgWrap);

  const metrics = document.createElement('div');
  metrics.className = 'sim-metrics';
  box.appendChild(metrics);

  function render() {
    const pts = presets[active].pts;
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const rP = calcPearson(xs, ys);
    const rS = calcPearson(rankArray(xs), rankArray(ys));

    const xMax = Math.max(...xs) + 1;
    const yMax = Math.max(...ys) + 1;
    const w = 680, h = 210, padX = 50, padY = 28;
    const mapX = (x) => padX + (x / xMax) * (w - padX - 30);
    const mapY = (y) => h - padY - (y / yMax) * (h - padY - 22);

    const dots = pts.map((p, idx) => {
      const isOut = active === 'outlier' && idx === pts.length - 1;
      return `<circle cx="${mapX(p[0]).toFixed(1)}" cy="${mapY(p[1]).toFixed(1)}" r="${isOut ? 7.5 : 5.5}" fill="${isOut ? 'var(--err)' : 'var(--primary)'}" />`;
    }).join('');

    svgWrap.innerHTML = `
      <svg class="widget-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="דיאגרמת פיזור להשוואת מתאם פירסון וספירמן">
        <line x1="${padX}" y1="${h - padY}" x2="${w - 25}" y2="${h - padY}" stroke="var(--border-strong)" stroke-width="1.6" />
        <line x1="${padX}" y1="${h - padY}" x2="${padX}" y2="16" stroke="var(--border-strong)" stroke-width="1.6" />
        ${dots}
        <text x="${w / 2}" y="${h - 6}" text-anchor="middle" fill="var(--ink-muted)" font-size="11.5" direction="ltr">X</text>
        <text x="20" y="${h / 2}" text-anchor="middle" fill="var(--ink-muted)" font-size="11.5" direction="ltr">Y</text>
      </svg>
    `;

    metrics.innerHTML = `
      <div class="metric-card"><div class="metric-label">${formatRtlSafeHtml('מתאם פירסון (r)', { courseId: '51102' })}</div><div class="metric-val ltr-inline">${rP.toFixed(2)}</div><div class="metric-before">קשר לינארי בלבד</div></div>
      <div class="metric-card"><div class="metric-label">${formatRtlSafeHtml('מתאם ספירמן (r_s)', { courseId: '51102' })}</div><div class="metric-val ltr-inline">${rS.toFixed(2)}</div><div class="metric-before">פירסון על דירוגים</div></div>
    `;

    btns.querySelectorAll('button').forEach((b) => {
      const sel = b.dataset.preset === active;
      b.classList.toggle('btn-primary', sel);
      b.classList.toggle('btn-secondary', !sel);
    });
  }

  btns.querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => { active = b.dataset.preset; render(); });
  });
  render();
}

// ============================================================================
// Lesson 7: Regression & Variance Decomposition (r² vs 1 - r²)
// ============================================================================
function mountRegressionVarianceSim(box) {
  let r = 0.7;
  const ctrl = document.createElement('div');
  ctrl.className = 'slider-field';
  ctrl.innerHTML = `
    <label for="reg-r-slider">
      <span>מתאם פירסון (<bdi dir="ltr" class="ltr-math">r</bdi>)</span>
      <span id="reg-r-val" class="formula-pill">0.70</span>
    </label>
    <input id="reg-r-slider" type="range" min="-1" max="1" step="0.05" value="0.7" />
  `;
  box.appendChild(ctrl);

  const svgWrap = document.createElement('div');
  svgWrap.style.marginBlockStart = '0.75rem';
  box.appendChild(svgWrap);

  const barWrap = document.createElement('div');
  box.appendChild(barWrap);

  const metrics = document.createElement('div');
  metrics.className = 'sim-metrics';
  box.appendChild(metrics);

  const slider = ctrl.querySelector('#reg-r-slider');
  const rLabel = ctrl.querySelector('#reg-r-val');

  // Fixed standardized residuals for reproducible visual cloud
  const baseZ = [-1.4, -1.0, -0.6, -0.2, 0.2, 0.6, 1.0, 1.4];
  const baseE = [0.6, -0.9, 0.8, -0.5, 0.4, -0.7, 0.5, -0.2];

  function update() {
    const rStr = (r > 0 ? '+' : '') + r.toFixed(2);
    rLabel.textContent = rStr;
    const r2 = r * r;
    const expPct = Math.round(r2 * 100);
    const resPct = 100 - expPct;

    const w = 680, h = 210, padX = 48, padY = 26;
    const mapX = (z) => padX + ((z + 2.2) / 4.4) * (w - padX - 30);
    const mapY = (z) => h - padY - ((z + 2.2) / 4.4) * (h - padY - 20);
    const noiseScale = Math.sqrt(Math.max(0, 1 - r2));

    const ptsMarkup = baseZ.map((zx, i) => {
      const zy = r * zx + noiseScale * baseE[i] * 1.15;
      const yHat = r * zx;
      return `
        <line x1="${mapX(zx).toFixed(1)}" y1="${mapY(zy).toFixed(1)}" x2="${mapX(zx).toFixed(1)}" y2="${mapY(yHat).toFixed(1)}" stroke="var(--err)" stroke-opacity="0.55" stroke-width="1.5" stroke-dasharray="3 2" />
        <circle cx="${mapX(zx).toFixed(1)}" cy="${mapY(zy).toFixed(1)}" r="5" fill="var(--ink)" />
      `;
    }).join('');

    svgWrap.innerHTML = `
      <svg class="widget-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="קו רגרסיה בציוני תקן ושגיאות ניבוי">
        <line x1="${mapX(-2.1)}" y1="${mapY(0)}" x2="${mapX(2.1)}" y2="${mapY(0)}" stroke="var(--border)" stroke-width="1.2" />
        <line x1="${mapX(0)}" y1="${mapY(-2.1)}" x2="${mapX(0)}" y2="${mapY(2.1)}" stroke="var(--border)" stroke-width="1.2" />
        <line x1="${mapX(-2)}" y1="${mapY(-2 * r)}" x2="${mapX(2)}" y2="${mapY(2 * r)}" stroke="var(--primary)" stroke-width="2.6" />
        ${ptsMarkup}
        <circle cx="${mapX(0)}" cy="${mapY(0)}" r="5.5" fill="var(--ok)" />
        <text x="${mapX(0) + 10}" y="${mapY(0) - 8}" fill="var(--ok-ink)" font-size="11" font-weight="700" direction="ltr">(x̄, ȳ)</text>
      </svg>
    `;

    barWrap.innerHTML = `
      <div class="variance-bar" role="img" aria-label="פירוק שונות: ${expPct}% מוסברת, ${resPct}% לא מוסברת">
        <div class="variance-bar-exp" style="inline-size:${expPct}%">${expPct >= 14 ? `מוסברת ${expPct}%` : ''}</div>
        <div class="variance-bar-res" style="inline-size:${resPct}%">${resPct >= 14 ? `לא מוסברת ${resPct}%` : ''}</div>
      </div>
    `;

    metrics.innerHTML = `
      <div class="metric-card"><div class="metric-label">${formatRtlSafeHtml('שיפוע בציוני תקן (ẑ_y = r·z_x)', { courseId: '51102' })}</div><div class="metric-val ltr-inline">${rStr}</div><div class="metric-before">עובר תמיד ב־<bdi dir="ltr">(x̄, ȳ)</bdi></div></div>
      <div class="metric-card"><div class="metric-label">אחוז שונות מוסברת (<bdi dir="ltr">r²</bdi>)</div><div class="metric-val ltr-inline">${expPct}%</div><div class="metric-before">תמיד חיובי או 0</div></div>
      <div class="metric-card"><div class="metric-label">אחוז שונות לא מוסברת (<bdi dir="ltr">1 − r²</bdi>)</div><div class="metric-val ltr-inline">${resPct}%</div><div class="metric-before">גורמים אחרים ורעש</div></div>
    `;
  }

  slider.addEventListener('input', () => { r = parseFloat(slider.value); update(); });
  update();
}

// ============================================================================
// Lesson 8: Chi-Square & Cramér's V Table Explorer (Fixed Margins)
// ============================================================================
function mountCramerTableExplorer(box) {
  let a = 35;
  let mult = 1;

  const controls = document.createElement('div');
  controls.className = 'sim-controls';
  controls.innerHTML = `
    <div class="slider-field">
      <label for="cr-slider">
        <span>השכיחות בתא העליון-ימני (<bdi dir="ltr">O₁₁</bdi>) — שוליים קבועים</span>
        <span id="cr-a-val" class="formula-pill">35</span>
      </label>
      <input id="cr-slider" type="range" min="10" max="50" step="1" value="35" />
    </div>
    <div style="display:flex;align-items:flex-end;gap:0.5rem;">
      <button type="button" id="cr-mult-btn" class="btn btn-secondary btn-sm">הכפל גודל מדגם פי 2 (n = 200)</button>
    </div>
  `;
  box.appendChild(controls);

  const tableWrap = document.createElement('div');
  tableWrap.className = 'data-table-wrap';
  box.appendChild(tableWrap);

  const metrics = document.createElement('div');
  metrics.className = 'sim-metrics';
  box.appendChild(metrics);

  const slider = controls.querySelector('#cr-slider');
  const aLabel = controls.querySelector('#cr-a-val');
  const multBtn = controls.querySelector('#cr-mult-btn');

  function update() {
    const o11 = a * mult;
    const o12 = (50 - a) * mult;
    const o21 = (60 - a) * mult;
    const o22 = (a - 10) * mult;
    const n = 100 * mult;
    const e11 = 30 * mult, e12 = 20 * mult, e21 = 30 * mult, e22 = 20 * mult;
    const chi2 =
      ((o11 - e11) ** 2) / e11 +
      ((o12 - e12) ** 2) / e12 +
      ((o21 - e21) ** 2) / e21 +
      ((o22 - e22) ** 2) / e22;
    const v = Math.sqrt(chi2 / (n * 1));

    aLabel.textContent = String(o11);
    tableWrap.innerHTML = `
      <table class="data-table">
        <thead><tr><th></th><th>עמודה 1 (נצפה / צפוי)</th><th>עמודה 2 (נצפה / צפוי)</th><th>סה״כ שורה</th></tr></thead>
        <tbody>
          <tr><th>שורה 1</th><td><bdi dir="ltr">${o11} / ${e11}</bdi></td><td><bdi dir="ltr">${o12} / ${e12}</bdi></td><td>${50 * mult}</td></tr>
          <tr><th>שורה 2</th><td><bdi dir="ltr">${o21} / ${e21}</bdi></td><td><bdi dir="ltr">${o22} / ${e22}</bdi></td><td>${50 * mult}</td></tr>
          <tr><th>סה״כ עמודה</th><td>${60 * mult}</td><td>${40 * mult}</td><td><strong>${n}</strong></td></tr>
        </tbody>
      </table>
    `;

    metrics.innerHTML = `
      <div class="metric-card"><div class="metric-label">חי בריבוע (<bdi dir="ltr">χ²</bdi>)</div><div class="metric-val ltr-inline">${chi2.toFixed(2)}</div><div class="metric-before">מוכפל עם גודל המדגם!</div></div>
      <div class="metric-card"><div class="metric-label">מדד קרמר (<bdi dir="ltr">V</bdi>)</div><div class="metric-val ltr-inline">${v.toFixed(3)}</div><div class="metric-before">קבוע כשהיחסים נשמרים</div></div>
      <div class="metric-card"><div class="metric-label">גודל מדגם (<bdi dir="ltr">n</bdi>)</div><div class="metric-val ltr-inline">${n}</div><div class="metric-before"><bdi dir="ltr">L = 2</bdi></div></div>
    `;
  }

  slider.addEventListener('input', () => { a = parseInt(slider.value, 10); update(); });
  multBtn.addEventListener('click', () => {
    mult = mult === 1 ? 2 : 1;
    multBtn.textContent = mult === 1 ? 'הכפל גודל מדגם פי 2 (n = 200)' : 'חזור לגודל מדגם רגיל (n = 100)';
    multBtn.classList.toggle('btn-primary', mult === 2);
    multBtn.classList.toggle('btn-secondary', mult === 1);
    update();
  });
  update();
}

// ============================================================================
// Lesson 9: Venn Probability Explorer
// ============================================================================
function mountVennProbabilityExplorer(box) {
  let pa = 0.5, pb = 0.4, pab = 0.15;

  const controls = document.createElement('div');
  controls.className = 'sim-controls';
  controls.innerHTML = `
    <div class="slider-field">
      <label for="vn-pa"><span><bdi dir="ltr">P(A)</bdi></span><span id="vn-pa-v" class="formula-pill">0.50</span></label>
      <input id="vn-pa" type="range" min="0" max="1" step="0.05" value="0.5" />
    </div>
    <div class="slider-field">
      <label for="vn-pb"><span><bdi dir="ltr">P(B)</bdi></span><span id="vn-pb-v" class="formula-pill">0.40</span></label>
      <input id="vn-pb" type="range" min="0" max="1" step="0.05" value="0.4" />
    </div>
    <div class="slider-field">
      <label for="vn-pab"><span><bdi dir="ltr">P(A ∩ B)</bdi></span><span id="vn-pab-v" class="formula-pill">0.15</span></label>
      <input id="vn-pab" type="range" min="0" max="1" step="0.05" value="0.15" />
    </div>
  `;
  box.appendChild(controls);

  const svgWrap = document.createElement('div');
  box.appendChild(svgWrap);

  const metrics = document.createElement('div');
  metrics.className = 'sim-metrics';
  box.appendChild(metrics);

  const sA = controls.querySelector('#vn-pa');
  const sB = controls.querySelector('#vn-pb');
  const sAB = controls.querySelector('#vn-pab');

  function update() {
    const minAB = Math.max(0, Number((pa + pb - 1).toFixed(2)));
    const maxAB = Number(Math.min(pa, pb).toFixed(2));
    sAB.min = String(minAB);
    sAB.max = String(maxAB);
    if (pab < minAB) pab = minAB;
    if (pab > maxAB) pab = maxAB;
    sAB.value = String(pab);

    const pUnion = pa + pb - pab;
    const pOnlyA = pa - pab;
    const pOnlyB = pb - pab;
    const pNone = 1 - pUnion;
    const disjoint = pab < 1e-6;

    controls.querySelector('#vn-pa-v').textContent = pa.toFixed(2);
    controls.querySelector('#vn-pb-v').textContent = pb.toFixed(2);
    controls.querySelector('#vn-pab-v').textContent = pab.toFixed(2);

    const sep = disjoint ? 175 : 95;
    const cxA = 340 - sep / 2;
    const cxB = 340 + sep / 2;
    svgWrap.innerHTML = `
      <svg class="widget-svg" viewBox="0 0 680 185" role="img" aria-label="דיאגרמת ון אינטראקטיבית">
        <rect x="24" y="14" width="632" height="156" rx="12" fill="var(--bg-subtle)" stroke="var(--border-strong)" stroke-width="1.6" />
        <text x="642" y="34" text-anchor="end" fill="var(--ink-muted)" font-size="13" font-weight="700" direction="ltr">Ω = 1.00</text>
        <circle cx="${cxA}" cy="92" r="64" fill="var(--primary)" fill-opacity="0.22" stroke="var(--primary)" stroke-width="2.4" />
        <circle cx="${cxB}" cy="92" r="64" fill="var(--amber)" fill-opacity="0.22" stroke="var(--amber)" stroke-width="2.4" />
        <text x="${cxA - 28}" y="86" text-anchor="middle" fill="var(--primary)" font-size="12" font-weight="700" direction="ltr">רק A</text>
        <text x="${cxA - 28}" y="104" text-anchor="middle" fill="var(--ink)" font-size="12" font-weight="700" direction="ltr">${pOnlyA.toFixed(2)}</text>
        ${!disjoint ? `
          <text x="340" y="86" text-anchor="middle" fill="var(--ink)" font-size="11.5" font-weight="700" direction="ltr">A∩B</text>
          <text x="340" y="104" text-anchor="middle" fill="var(--ink)" font-size="12" font-weight="800" direction="ltr">${pab.toFixed(2)}</text>
        ` : ''}
        <text x="${cxB + 28}" y="86" text-anchor="middle" fill="var(--amber-ink)" font-size="12" font-weight="700" direction="ltr">רק B</text>
        <text x="${cxB + 28}" y="104" text-anchor="middle" fill="var(--ink)" font-size="12" font-weight="700" direction="ltr">${pOnlyB.toFixed(2)}</text>
        <text x="58" y="154" text-anchor="start" fill="var(--ink-secondary)" font-size="11.5" font-weight="600" direction="ltr">מחוץ: ${pNone.toFixed(2)}</text>
      </svg>
    `;

    metrics.innerHTML = `
      <div class="metric-card"><div class="metric-label">איחוד (<bdi dir="ltr">P(A∪B)</bdi>)</div><div class="metric-val ltr-inline">${pUnion.toFixed(2)}</div><div class="metric-before"><bdi dir="ltr">P(A)+P(B)−P(A∩B)</bdi></div></div>
      <div class="metric-card"><div class="metric-label">משלים (<bdi dir="ltr">P(Aᶜ)</bdi>)</div><div class="metric-val ltr-inline">${(1 - pa).toFixed(2)}</div><div class="metric-before"><bdi dir="ltr">1 − P(A)</bdi></div></div>
      <div class="metric-card"><div class="metric-label">סטטוס זרות</div><div class="metric-val" style="font-size:0.98rem;">${disjoint ? 'זרים!' : 'לא זרים'}</div><div class="metric-before">${disjoint ? 'אין חיתוך משותף' : 'קיימת חפיפה'}</div></div>
    `;
  }

  sA.addEventListener('input', () => { pa = parseFloat(sA.value); update(); });
  sB.addEventListener('input', () => { pb = parseFloat(sB.value); update(); });
  sAB.addEventListener('input', () => { pab = parseFloat(sAB.value); update(); });
  update();
}

// ============================================================================
// Lesson 10: Conditional Probability Tree & Independence Simulator
// ============================================================================
function mountCondProbTreeSim(box) {
  let pB = 0.6, pAgB = 0.05, pAgBc = 0.1;

  const controls = document.createElement('div');
  controls.className = 'sim-controls';
  controls.innerHTML = `
    <div class="slider-field">
      <label for="cp-pb"><span><bdi dir="ltr">P(B)</bdi></span><span id="cp-pb-v" class="formula-pill">0.60</span></label>
      <input id="cp-pb" type="range" min="0.1" max="0.9" step="0.05" value="0.6" />
    </div>
    <div class="slider-field">
      <label for="cp-agb"><span><bdi dir="ltr">P(A | B)</bdi></span><span id="cp-agb-v" class="formula-pill">0.05</span></label>
      <input id="cp-agb" type="range" min="0.05" max="0.95" step="0.05" value="0.05" />
    </div>
    <div class="slider-field">
      <label for="cp-agbc"><span><bdi dir="ltr">P(A | Bᶜ)</bdi></span><span id="cp-agbc-v" class="formula-pill">0.10</span></label>
      <input id="cp-agbc" type="range" min="0.05" max="0.95" step="0.05" value="0.1" />
    </div>
  `;
  box.appendChild(controls);

  const presets = document.createElement('div');
  presets.className = 'sim-presets';
  presets.innerHTML = `<button type="button" id="cp-indep-btn" class="btn btn-secondary btn-sm">הפוך לבלתי תלויים (<bdi dir="ltr">P(A|B) = P(A|Bᶜ)</bdi>)</button>`;
  box.appendChild(presets);

  const svgWrap = document.createElement('div');
  box.appendChild(svgWrap);

  const metrics = document.createElement('div');
  metrics.className = 'sim-metrics';
  box.appendChild(metrics);

  const sB = controls.querySelector('#cp-pb');
  const sAgB = controls.querySelector('#cp-agb');
  const sAgBc = controls.querySelector('#cp-agbc');

  function update() {
    const pBc = 1 - pB;
    const pAB = pB * pAgB;
    const pAcB = pB * (1 - pAgB);
    const pABc = pBc * pAgBc;
    const pAcBc = pBc * (1 - pAgBc);
    const pA = pAB + pABc;
    const pBgA = pA > 0 ? pAB / pA : 0;
    const indep = Math.abs(pAgB - pAgBc) < 0.001;

    controls.querySelector('#cp-pb-v').textContent = pB.toFixed(2);
    controls.querySelector('#cp-agb-v').textContent = pAgB.toFixed(2);
    controls.querySelector('#cp-agbc-v').textContent = pAgBc.toFixed(2);

    svgWrap.innerHTML = `
      <svg class="widget-svg" viewBox="0 0 680 185" role="img" aria-label="עץ הסתברות דו-שלבי">
        <circle cx="54" cy="92" r="5" fill="var(--ink)" />
        <line x1="59" y1="92" x2="220" y2="48" stroke="var(--primary)" stroke-width="2.2" />
        <line x1="59" y1="92" x2="220" y2="136" stroke="var(--amber)" stroke-width="2.2" />
        <text x="135" y="60" text-anchor="middle" fill="var(--primary)" font-size="11.5" font-weight="700" direction="ltr">B: ${pB.toFixed(2)}</text>
        <text x="135" y="130" text-anchor="middle" fill="var(--amber-ink)" font-size="11.5" font-weight="700" direction="ltr">Bᶜ: ${pBc.toFixed(2)}</text>

        <line x1="220" y1="48" x2="430" y2="26" stroke="var(--ok)" stroke-width="2" />
        <line x1="220" y1="48" x2="430" y2="68" stroke="var(--ink-muted)" stroke-width="1.6" />
        <line x1="220" y1="136" x2="430" y2="114" stroke="var(--ok)" stroke-width="2" />
        <line x1="220" y1="136" x2="430" y2="156" stroke="var(--ink-muted)" stroke-width="1.6" />

        <text x="325" y="29" text-anchor="middle" fill="var(--ok-ink)" font-size="11" font-weight="700" direction="ltr">A|B: ${pAgB.toFixed(2)}</text>
        <text x="325" y="72" text-anchor="middle" fill="var(--ink-muted)" font-size="11" direction="ltr">Aᶜ|B: ${(1 - pAgB).toFixed(2)}</text>
        <text x="325" y="118" text-anchor="middle" fill="var(--ok-ink)" font-size="11" font-weight="700" direction="ltr">A|Bᶜ: ${pAgBc.toFixed(2)}</text>
        <text x="325" y="160" text-anchor="middle" fill="var(--ink-muted)" font-size="11" direction="ltr">Aᶜ|Bᶜ: ${(1 - pAgBc).toFixed(2)}</text>

        <text x="444" y="30" text-anchor="start" fill="var(--ink)" font-size="11.5" font-weight="700" direction="ltr">P(A∩B) = ${pAB.toFixed(3)}</text>
        <text x="444" y="72" text-anchor="start" fill="var(--ink-muted)" font-size="11.5" direction="ltr">P(Aᶜ∩B) = ${pAcB.toFixed(3)}</text>
        <text x="444" y="118" text-anchor="start" fill="var(--ink)" font-size="11.5" font-weight="700" direction="ltr">P(A∩Bᶜ) = ${pABc.toFixed(3)}</text>
        <text x="444" y="160" text-anchor="start" fill="var(--ink-muted)" font-size="11.5" direction="ltr">P(Aᶜ∩Bᶜ) = ${pAcBc.toFixed(3)}</text>
      </svg>
    `;

    metrics.innerHTML = `
      <div class="metric-card"><div class="metric-label">הסתברות שלמה (<bdi dir="ltr">P(A)</bdi>)</div><div class="metric-val ltr-inline">${pA.toFixed(3)}</div><div class="metric-before">סכום מסלולי A</div></div>
      <div class="metric-card"><div class="metric-label"><bdi dir="ltr">P(A|B)</bdi> מול <bdi dir="ltr">P(B|A)</bdi></div><div class="metric-val ltr-inline" style="font-size:0.95rem;">${pAgB.toFixed(2)} ${Math.abs(pAgB - pBgA) < 0.005 ? '=' : '≠'} ${pBgA.toFixed(2)}</div><div class="metric-before">היפוך התניה!</div></div>
      <div class="metric-card"><div class="metric-label">קשר בין A ל-B</div><div class="metric-val" style="font-size:0.98rem;">${indep ? 'בלתי תלויים!' : 'תלויים'}</div><div class="metric-before">${indep ? 'P(A|B) = P(A)' : 'הידיעה משנה הסתברות'}</div></div>
    `;
  }

  sB.addEventListener('input', () => { pB = parseFloat(sB.value); update(); });
  sAgB.addEventListener('input', () => { pAgB = parseFloat(sAgB.value); update(); });
  sAgBc.addEventListener('input', () => { pAgBc = parseFloat(sAgBc.value); update(); });
  presets.querySelector('#cp-indep-btn').addEventListener('click', () => {
    pAgBc = pAgB;
    sAgBc.value = String(pAgBc);
    update();
  });
  update();
}
