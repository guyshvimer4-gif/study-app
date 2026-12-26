import {
  getTheme,
  setTheme,
  loadLessonState,
  recordQuestionAttempt,
  setActiveUnit,
  resetUnit,
  resetLesson,
  computeUnitMastery,
  loadCustomBundles
} from './storage.js';
import { renderWidget } from './widgets.js';
import { renderQuestionCard } from './questions.js';
import { renderMasteryView } from './mastery.js';
import { buildExportPrompt } from './prompt-export.js';
import { escapeHtml, formatRtlSafeHtml, formatFilenameHtml, formatMathFormulaHtml, setRenderCourseContext, isolateLtrPlain } from './bidi.js';
import { renderSyncDialogBody, renderManageDialogBody } from './sync-ui.js';
import { evaluateLessonReadiness } from './readiness-check.js';

const cache = {
  catalog: null,
  courseIndex: {},
  lessonData: {}
};

let pendingConfirmAction = null;
let currentCourseId = null;
let currentLessonContext = null; // { courseId, lessonId, lessonData }
let currentPracticeUnitIds = null;

function getLessonLabel(lessonObj, fallbackMeta) {
  if (lessonObj && lessonObj.displayLabel) return lessonObj.displayLabel;
  if (fallbackMeta && fallbackMeta.displayLabel) return fallbackMeta.displayLabel;
  const num = (lessonObj && (lessonObj.number ?? lessonObj.lessonNumber)) ?? (fallbackMeta && fallbackMeta.number) ?? '';
  return `שיעור ${num}`;
}

async function fetchJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`שגיאה בטעינת ${path} (${res.status})`);
  return res.json();
}

async function getCatalog() {
  if (!cache.catalog) {
    cache.catalog = await fetchJson('data/catalog.json');
  }
  const bundles = loadCustomBundles();
  const baseCourses = [...(cache.catalog.courses || [])];
  for (const [cid, cObj] of Object.entries(bundles.courses || {})) {
    if (!baseCourses.some((c) => c.id === cid)) {
      baseCourses.push({
        id: cid,
        code: cObj.code || cid,
        name: cObj.name || cid,
        status: 'active',
        statusLabel: 'קורס מותאם (מיובא)',
        folderItemCount: (cObj.lessons || []).length,
        indexPath: null,
        questionStyles: ['קורס מותאם מיובא'],
        sourceNote: 'יובא מקומית בדפדפן דרך כלי הייבוא/ייצוא.'
      });
    }
  }
  return { ...cache.catalog, courses: baseCourses };
}

async function getCourseIndex(courseId, indexPath) {
  const bundles = loadCustomBundles();
  let base = null;
  if (bundles.courses && bundles.courses[courseId]) {
    base = structuredClone(bundles.courses[courseId]);
  } else if (indexPath) {
    if (!cache.courseIndex[courseId]) {
      cache.courseIndex[courseId] = await fetchJson(indexPath);
    }
    base = structuredClone(cache.courseIndex[courseId]);
  }
  if (!base) throw new Error(`לא נמצא אינדקס עבור הקורס ${courseId}`);

  // Merge any custom imported lessons for this course (ALWAYS 'pending_review' — never auto-marked 'ready')
  const customLessons = Object.values(bundles.lessons || {}).filter((l) => l.courseId === courseId);
  for (const cl of customLessons) {
    const existingIdx = base.lessons.findIndex((l) => l.id === cl.lessonId);
    const readiness = cl.__readiness || evaluateLessonReadiness(cl);
    const meta = {
      id: cl.lessonId,
      number: cl.lessonNumber || base.lessons.length + 1,
      displayLabel: cl.displayLabel || (existingIdx >= 0 ? base.lessons[existingIdx].displayLabel : undefined),
      title: (cl.title || cl.lessonId).replace(/^שיעור\s+\d+:\s*/, ''),
      status: 'pending_review',
      statusLabel: existingIdx >= 0
        ? 'טיוטה מקומית — ממתין לבדיקה (גובר מקומית)'
        : 'טיוטה מקומית — ממתין לבדיקה',
      dataPath: null,
      isCustom: true,
      overridesDefault: existingIdx >= 0,
      readiness,
      unitCount: (cl.units || []).length,
      questionCount: (cl.units || []).reduce((a, u) => a + (u.questions || []).length, 0),
      officialFile: (cl.officialSources && cl.officialSources[0] && cl.officialSources[0].file) || 'קובץ מיובא',
      gaps: readiness.gaps || []
    };
    if (existingIdx >= 0) base.lessons[existingIdx] = meta;
    else base.lessons.push(meta);
  }
  return base;
}

async function getLessonData(courseId, lessonId, dataPath) {
  const bundles = loadCustomBundles();
  const key = `${courseId}:${lessonId}`;
  if (bundles.lessons && bundles.lessons[key]) {
    return bundles.lessons[key];
  }
  if (!cache.lessonData[key]) {
    cache.lessonData[key] = await fetchJson(dataPath);
  }
  return cache.lessonData[key];
}

// Theme
function initTheme() {
  const theme = getTheme();
  setTheme(theme);
  updateThemeButton(theme);
  document.getElementById('btn-toggle-theme').addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    setTheme(next);
    updateThemeButton(next);
  });
}

function updateThemeButton(theme) {
  const btn = document.getElementById('btn-toggle-theme');
  const icon = document.getElementById('theme-icon');
  const isDark = theme === 'dark';
  btn.setAttribute('aria-pressed', String(isDark));
  icon.textContent = isDark ? '☀️' : '🌙';
}

// Native Dialog Helpers
function setupDialogs() {
  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-close-dialog');
      document.getElementById(id).close();
    });
  });

  document.querySelectorAll('dialog.modal-dialog').forEach((dlg) => {
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
    });
  });

  document.getElementById('btn-open-sources').addEventListener('click', openSourcesDialog);
  document.getElementById('btn-open-reference').addEventListener('click', () => openReferenceDialog());
  document.getElementById('btn-open-sync').addEventListener('click', openSyncDialog);
  document.getElementById('btn-open-manage').addEventListener('click', openManageDialog);

  document.getElementById('btn-confirm-action').addEventListener('click', () => {
    document.getElementById('confirm-dialog').close();
    if (pendingConfirmAction) {
      const fn = pendingConfirmAction;
      pendingConfirmAction = null;
      fn();
    }
  });

  document.getElementById('btn-copy-prompt').addEventListener('click', async () => {
    const ta = document.getElementById('prompt-preview-textarea');
    const status = document.getElementById('prompt-copy-status');
    if (!ta) return;
    try {
      await navigator.clipboard.writeText(ta.value);
      status.textContent = '✓ הפרומפט הועתק ללוח!';
    } catch {
      ta.select();
      try {
        document.execCommand('copy');
        status.textContent = '✓ הפרומפט הועתק ללוח!';
      } catch {
        status.textContent = 'סמנו את הטקסט והעתיקו ידנית (Ctrl/Cmd+C).';
      }
    }
    setTimeout(() => { status.textContent = ''; }, 3500);
  });
}

function askConfirm(message, onConfirm) {
  document.getElementById('confirm-dialog-message').textContent = message;
  pendingConfirmAction = onConfirm;
  document.getElementById('confirm-dialog').showModal();
}

async function openSyncDialog() {
  const body = document.getElementById('sync-dialog-body');
  await renderSyncDialogBody(body, fetchJson);
  document.getElementById('sync-dialog').showModal();
}

async function openManageDialog() {
  const catalog = await getCatalog();
  const body = document.getElementById('manage-dialog-body');
  await renderManageDialogBody(body, catalog, currentLessonContext, () => {
    router();
  });
  document.getElementById('manage-dialog').showModal();
}

async function openSourcesDialog() {
  const catalog = await getCatalog();
  const body = document.getElementById('sources-dialog-body');
  const sum = catalog.inventorySummary;

  let lessonSection = '';
  if (currentLessonContext) {
    const ld = currentLessonContext.lessonData;
    lessonSection = `
      <section style="margin-block-end:1.25rem;padding-block-end:1rem;border-block-end:1px solid var(--border);">
        <h3 style="margin:0 0 0.5rem;">מקורות השיעור הפעיל: ${formatRtlSafeHtml(ld.title)}</h3>
        <ul style="margin:0 0 0.75rem;padding-inline-start:1.2rem;">
          ${(ld.officialSources || []).map((s) => `<li><strong>${formatFilenameHtml(s.file)}</strong> — ${formatRtlSafeHtml(s.role)} (${escapeHtml(s.coverage || '')})</li>`).join('')}
        </ul>
        <h4 style="margin:0.5rem 0 0.35rem;color:var(--amber-ink);">החרגות ופערים שסומנו בשיעור זה:</h4>
        <ul style="margin:0;padding-inline-start:1.2rem;font-size:0.92rem;">
          ${(ld.excludedAndGaps || []).map((g) => `<li>${formatRtlSafeHtml(g)}</li>`).join('')}
        </ul>
      </section>
    `;
  }

  const breakdown = sum.usageApprovalBreakdown || {};
  const breakdownItems = [
    breakdown.physicalItemsNote,
    breakdown.displayedSourcesNote,
    breakdown.approvalStatusNote
  ].filter(Boolean);

  body.innerHTML = `
    ${lessonSection}
    <section>
      <h3 style="margin:0 0 0.5rem;">מדיניות בחירת מקורות, ספירה ופרטיות</h3>
      <p style="margin:0 0 0.6rem;font-size:0.92rem;color:var(--ink-secondary);">
        נסרקו ${sum.courseFoldersCount} תיקיות קורסים (תאריך מניפסט מסונן: <span class="ltr-inline">${escapeHtml(sum.manifestDate || catalog.updatedAt || '')}</span>):
        <strong>${sum.displayedStudySourcesCount || 0} מקורות לימוד ייחודיים</strong> מוצגים על פני <strong>${sum.lessonsCount || 0} שיעורים/נושאים</strong> (מתוך ${sum.physicalItemsInCourseFolders || sum.filesInCourseFolders} פריטים פיזיים בתיקיות הקורסים בדרייב, לא כולל ${sum.rootFilesSkipped} פריטים בשורש שדולגו).
        מפתח הקריאה: ${escapeHtml(sum.readingKeyStatus)}.
      </p>
      ${breakdownItems.length > 0 ? `
        <ul style="margin:0 0 0.7rem;padding-inline-start:1.2rem;font-size:0.88rem;color:var(--ink-secondary);">
          ${breakdownItems.map((note) => `<li>${formatRtlSafeHtml(note)}</li>`).join('')}
        </ul>
      ` : ''}
      <h4 style="margin:0.4rem 0 0.35rem;font-size:0.92rem;">החרגות שהופעלו:</h4>
      <ul style="margin:0;padding-inline-start:1.2rem;font-size:0.88rem;">
        ${sum.exclusionsApplied.map((e) => `<li>${escapeHtml(e)}</li>`).join('')}
      </ul>
    </section>
  `;
  document.getElementById('sources-dialog').showModal();
}

async function openReferenceDialog(overrideCourseId) {
  const catalog = await getCatalog();
  const activeCourses = catalog.courses.filter((c) => c.status === 'active' && c.indexPath);
  const targetId = overrideCourseId || currentCourseId || (currentLessonContext && currentLessonContext.courseId) || (activeCourses[0] && activeCourses[0].id) || '51102';
  const courseMeta = catalog.courses.find((c) => c.id === targetId) || activeCourses[0];
  const courseIndex = await getCourseIndex(courseMeta.id, courseMeta.indexPath);
  const ld = (currentLessonContext && currentLessonContext.courseId === courseMeta.id) ? currentLessonContext.lessonData : null;

  document.getElementById('reference-dialog-title').textContent =
    courseIndex.referenceTitle || `דף עזר ונוסחאות — ${courseIndex.name} (${courseIndex.code})`;
  document.getElementById('reference-dialog-footnote').innerHTML =
    formatRtlSafeHtml(courseIndex.referenceFootnote || `מקור: חומרי הקורס הרשמיים של ${courseIndex.name} (${courseIndex.code})`);

  const body = document.getElementById('reference-dialog-body');

  const selectorHtml = `
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;align-items:center;margin-block-end:0.9rem;">
      <label for="ref-course-select" style="font-size:0.86rem;font-weight:700;">הצגת דף עזר לקורס:</label>
      <select id="ref-course-select" class="inline-select">
        ${activeCourses.map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === courseMeta.id ? 'selected' : ''}>${escapeHtml(c.name)} (${escapeHtml(c.code)})</option>`).join('')}
      </select>
    </div>
  `;

  let lessonSection = '';
  if (ld && Array.isArray(ld.formulaReference) && ld.formulaReference.length > 0) {
    const lRows = ld.formulaReference.map((f) => `
      <tr>
        <td style="text-align:start;font-weight:700;">${formatRtlSafeHtml(f.label, { courseId: courseMeta.id })}</td>
        <td><span class="formula-pill">${formatMathFormulaHtml(f.formula, { courseId: courseMeta.id })}</span></td>
        <td style="text-align:start;font-size:0.84rem;color:var(--ink-secondary);">${formatRtlSafeHtml(f.note || '', { courseId: courseMeta.id })}</td>
      </tr>
    `).join('');
    lessonSection = `
      <h3 style="margin:0 0 0.5rem;">עזר לשיעור הפעיל — ${formatRtlSafeHtml(ld.title, { courseId: courseMeta.id })}</h3>
      <div class="data-table-wrap">
        <table class="data-table">
          <thead><tr><th>נושא</th><th>נוסחה / תחביר / מושג</th><th>הערה</th></tr></thead>
          <tbody>${lRows}</tbody>
        </table>
      </div>
    `;
  }

  const allFormulas = courseIndex.courseFormulas || [];
  const courseRows = allFormulas.map((f) => `
    <tr>
      <td style="text-align:start;font-size:0.82rem;color:var(--ink-muted);">${escapeHtml(f.section || '')}</td>
      <td style="text-align:start;font-weight:700;">${formatRtlSafeHtml(f.label, { courseId: courseMeta.id })}</td>
      <td><span class="formula-pill">${formatMathFormulaHtml(f.formula, { courseId: courseMeta.id })}</span></td>
      <td style="text-align:start;font-size:0.82rem;color:var(--ink-secondary);">${formatRtlSafeHtml(f.note || '', { courseId: courseMeta.id })}</td>
    </tr>
  `).join('');

  let zSection = '';
  const zTable = (ld && ld.zTable) || courseIndex.zTable || [];
  if (zTable.length > 0) {
    const zRows = zTable.map((r) => `
      <tr>
        <td><span class="ltr-inline">${r.z.toFixed(2)}</span></td>
        <td><span class="ltr-inline">${r.areaLeft.toFixed(2)}%</span></td>
        <td><span class="ltr-inline">${(100 - r.areaLeft).toFixed(2)}%</span></td>
      </tr>
    `).join('');
    zSection = `
      <h3 style="margin:1.1rem 0 0.5rem;">טבלת Z (שטח משמאל ומעל לערך בהתפלגות נורמלית)</h3>
      <div class="data-table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th><span class="ltr-inline">Z</span></th>
              <th>שטח משמאל (אחוזון)</th>
              <th>שטח מימין (מעל <span class="ltr-inline">Z</span>)</th>
            </tr>
          </thead>
          <tbody>${zRows}</tbody>
        </table>
      </div>
    `;
  }

  body.innerHTML = `
    ${selectorHtml}
    ${courseIndex.varianceConventionNote ? `<p style="margin:0 0 0.85rem;font-size:0.88rem;color:var(--ink-secondary);">${formatRtlSafeHtml(courseIndex.varianceConventionNote, { courseId: courseMeta.id })}</p>` : ''}
    ${lessonSection}
    ${courseRows ? `
      <h3 style="margin:${lessonSection ? '1.15rem' : '0'} 0 0.5rem;">דף עזר מלא — ${escapeHtml(courseIndex.name)} (<span class="ltr-inline">${escapeHtml(courseIndex.code)}</span>)</h3>
      <div class="data-table-wrap">
        <table class="data-table">
          <thead><tr><th>חלק</th><th>נושא</th><th>נוסחה / מושג</th><th>הערה</th></tr></thead>
          <tbody>${courseRows}</tbody>
        </table>
      </div>
    ` : '<p style="color:var(--ink-muted);">אין נוסחאון נפרד מוגדר לקורס זה.</p>'}
    ${zSection}
  `;

  const sel = body.querySelector('#ref-course-select');
  if (sel) {
    sel.addEventListener('change', () => openReferenceDialog(sel.value));
  }

  const dlg = document.getElementById('reference-dialog');
  if (!dlg.open) dlg.showModal();
}

function openExportPromptDialog(unitIds) {
  if (!currentLessonContext) return;
  const { courseId, lessonId, lessonData } = currentLessonContext;
  const state = loadLessonState(courseId, lessonId);
  const promptText = buildExportPrompt(lessonData, unitIds, state);

  const body = document.getElementById('prompt-dialog-body');
  body.innerHTML = `
    <ul class="privacy-checklist" aria-label="אימות פרטיות הפרומפט">
      <li>✓ ללא טקסט מקורי מהמצגת</li>
      <li>✓ ללא ציונים מספריים</li>
      <li>✓ ללא פרטים אישיים</li>
    </ul>
    <label for="prompt-preview-textarea" style="display:block;font-weight:700;margin-block-end:0.35rem;">טקסט הפרומפט (מוכן להדבקה בכל מודל שפה):</label>
    <textarea id="prompt-preview-textarea" class="prompt-preview" readonly>${escapeHtml(promptText)}</textarea>
  `;
  document.getElementById('prompt-copy-status').textContent = '';
  document.getElementById('prompt-dialog').showModal();
}

function setBreadcrumbs(items) {
  const nav = document.getElementById('breadcrumbs');
  nav.innerHTML = items.map((item, i) => {
    const sep = i > 0 ? '<span aria-hidden="true">›</span>' : '';
    if (item.href) {
      return `${sep}<a href="${item.href}">${escapeHtml(item.label)}</a>`;
    }
    return `${sep}<span>${escapeHtml(item.label)}</span>`;
  }).join(' ');
}

// Views
async function renderHome() {
  currentCourseId = null;
  currentLessonContext = null;
  setRenderCourseContext('');
  const app = document.getElementById('app');
  const catalog = await getCatalog();
  setBreadcrumbs([{ label: 'בחירת קורס' }]);

  const activeCount = catalog.courses.filter((c) => c.status === 'active' || c.status === 'pilot_active').length;
  const chip = document.getElementById('header-status-chip');
  if (chip) chip.textContent = `${activeCount} קורסים פעילים · סמסטר א׳ תשפ״ז`;

  const sum = catalog.inventorySummary;
  app.innerHTML = `
    <section class="hero-banner">
      <h1>אתר לימוד אינטראקטיבי — סמסטר א׳</h1>
      <p class="hero-lead">
        מסלול הלמידה: בחירת קורס ← בחירת שיעור/נושא ← טעינה עצלה של החומר הרלוונטי בלבד, הסבר מדורג עם שאלות מקוריות, משוב מידי והסבר חלופי, ומפת חוזקות אישית.
      </p>
      <div class="pilot-callout">
        <p>
          <strong>כל ${activeCount} קורסי הסמסטר פעילים וזמינים ללמידה!</strong>
          כל שיעור נטען בנפרד (טעינה עצלה) רק בעת בחירתו, ההתקדמות נשמרת מקומית בדפדפן, ובסרגל העליון ניתן לסרוק עדכונים אינקרמנטלית או לייבא/לייצא חומרים לשיתוף.
        </p>
        <div style="display:flex;flex-wrap:wrap;gap:0.5rem;">
          <a href="#/course/51102" class="btn btn-primary">חשיבה סטטיסטית (51102)</a>
          <button type="button" id="home-sync-btn" class="btn btn-secondary">🔄 סריקת עדכונים</button>
        </div>
      </div>
      <div class="inventory-stats">
        <span class="stat-pill"><strong>${activeCount}</strong> קורסים · <strong>${sum.lessonsCount || 88}</strong> שיעורים/נושאים</span>
        <span class="stat-pill"><strong>${sum.displayedStudySourcesCount || 142}</strong> מקורות לימוד מוצגים (מתוך ${sum.physicalItemsInCourseFolders || sum.filesInCourseFolders} פריטים פיזיים בדרייב)</span>
        <span class="stat-pill"><strong>${sum.rootFilesSkipped}</strong> פריטי שורש דולגו</span>
        <span class="stat-pill">מניפסט מסונן <span class="ltr-inline">${escapeHtml(sum.manifestDate || catalog.updatedAt || '')}</span> · ללא פרטים אישיים</span>
      </div>
    </section>

    <div class="section-heading">
      <h2>תשעת הקורסים בסמסטר</h2>
      <span>בחרו קורס כדי לראות את רשימת השיעורים, המקורות והפערים</span>
    </div>
    <section class="courses-grid" id="courses-grid"></section>
  `;

  document.getElementById('home-sync-btn').addEventListener('click', openSyncDialog);

  const grid = document.getElementById('courses-grid');
  for (const c of catalog.courses) {
    const isActive = c.status === 'active' || c.status === 'pilot_active';
    const card = document.createElement('article');
    card.className = `course-card ${isActive ? 'is-active' : 'is-pending'}`;
    card.innerHTML = `
      <div class="course-card-top">
        <span class="course-code ltr-inline">${escapeHtml(c.code)}</span>
        <span class="badge ${isActive ? 'badge-active' : 'badge-pending'}">${escapeHtml(c.statusLabel)}</span>
      </div>
      <h3>${escapeHtml(c.name)}</h3>
      <p class="course-note">${formatRtlSafeHtml(c.sourceNote, { courseId: c.id })}</p>
      <div class="style-chips">
        ${(c.questionStyles || []).slice(0, 4).map((s) => `<span class="style-chip">${escapeHtml(s)}</span>`).join('')}
      </div>
      <div class="course-card-footer">
        <span class="course-meta">${c.lessonCount ? `${c.lessonCount} ${c.id === '51184' ? 'נושאים/יחידות' : 'שיעורים'}${c.displayedSourceCount ? ` · ${c.displayedSourceCount} מקורות מוצגים` : ''}` : `${c.folderItemCount} פריטים בתיקייה`}</span>
        ${isActive
          ? `<a href="#/course/${encodeURIComponent(c.id)}" class="btn btn-primary btn-sm">${c.id === '51184' ? 'בחירת נושא' : 'בחירת שיעור'}</a>`
          : `<button type="button" class="btn btn-ghost btn-sm" disabled>ממתין לאישור</button>`}
      </div>
    `;
    grid.appendChild(card);
  }
}

async function renderCourseView(courseId) {
  currentCourseId = courseId;
  currentLessonContext = null;
  setRenderCourseContext(courseId);
  const app = document.getElementById('app');
  const catalog = await getCatalog();
  const courseMeta = catalog.courses.find((c) => c.id === courseId);
  if (!courseMeta) {
    window.location.hash = '#/';
    return;
  }

  const courseIndex = await getCourseIndex(courseId, courseMeta.indexPath);
  setBreadcrumbs([
    { label: 'בחירת קורס', href: '#/' },
    { label: `${courseIndex.name} (${courseIndex.code})` }
  ]);

  let totalCourseQ = 0;
  let totalCourseDone = 0;
  const lessonProg = {};
  for (const l of courseIndex.lessons || []) {
    const qTotal = l.questionCount || 0;
    totalCourseQ += qTotal;
    const ls = loadLessonState(courseId, l.id);
    const done = Object.values(ls.answers || {}).filter((a) => a && a.isCorrect).length;
    totalCourseDone += Math.min(done, qTotal);
    lessonProg[l.id] = { done: Math.min(done, qTotal), total: qTotal };
  }
  const coursePct = totalCourseQ > 0 ? Math.round((totalCourseDone / totalCourseQ) * 100) : 0;
  const firstReady = (courseIndex.lessons || []).find((l) => l.status === 'ready');

  app.innerHTML = `
    <section class="hero-banner">
      <h1>${escapeHtml(courseIndex.name)} (<span class="ltr-inline">${escapeHtml(courseIndex.code)}</span>)</h1>
      <p class="hero-lead">${escapeHtml(courseIndex.semester || 'סמסטר א׳ תשפ״ז')} · ${(courseIndex.lessons || []).length} ${courseIndex.courseId === '51184' ? 'נושאים/יחידות זמינים' : 'שיעורים זמינים'} ללמידה עצלה לפי יחידה.</p>
      ${courseIndex.courseCaveat ? `<div class="course-caveat-banner" role="note">ℹ ${formatRtlSafeHtml(courseIndex.courseCaveat)}</div>` : ''}
      <div class="progress-bar-wrap" style="margin-block-end:1rem;">
        <div class="progress-label-row">
          <span>התקדמות כוללת בקורס: <strong>${totalCourseDone}/${totalCourseQ}</strong> שאלות ליבה הושלמו נכונה</span>
          <span class="ltr-inline">${coursePct}%</span>
        </div>
        <div class="progress-track" role="progressbar" aria-valuenow="${coursePct}" aria-valuemin="0" aria-valuemax="100">
          <div class="progress-fill" style="inline-size:${coursePct}%"></div>
        </div>
      </div>
      <div class="pilot-callout">
        <p><strong>${(courseIndex.lessons || []).length} ${courseIndex.courseId === '51184' ? 'נושאים/יחידות פעילים' : 'שיעורים פעילים'}:</strong> לכל יחידה הסבר מדורג לפי המקור הרשמי, שאלות מקוריות, משוב מידי + דוגמה חלופית בטעות, מפת חוזקות ופרומפט נקי.</p>
        ${firstReady ? `<a href="#/course/${encodeURIComponent(courseId)}/lesson/${encodeURIComponent(firstReady.id)}" class="btn btn-primary">התחלה: ${escapeHtml(getLessonLabel(firstReady))}</a>` : ''}
      </div>
    </section>

    <div class="section-heading">
      <h2>${courseIndex.courseId === '51184' ? 'נושאי הסילבוס והמקורות הרשמיים בקורס' : 'כל השיעורים בקורס והמקורות הרשמיים'}</h2>
      <span>כל יחידה נטענת בנפרד (טעינה עצלה) רק בעת פתיחתה</span>
    </div>
    <section class="lesson-list" id="lesson-list"></section>

    <section class="policy-card">
      <h3>מדיניות מקורות ומפתח הקריאה בקורס זה</h3>
      <ul>
        ${(courseIndex.sourcePolicyNotes || []).map((n) => `<li>${formatRtlSafeHtml(n)}</li>`).join('')}
        ${courseIndex.readingKeyNote ? `<li>${formatRtlSafeHtml(courseIndex.readingKeyNote)}</li>` : ''}
      </ul>
    </section>
  `;

  const list = document.getElementById('lesson-list');
  for (const l of courseIndex.lessons || []) {
    const isVerify = Boolean(l.verificationNotice);
    const lp = lessonProg[l.id] || { done: 0, total: 0 };
    const row = document.createElement('article');
    row.className = 'lesson-row' + (l.status === 'ready' ? (isVerify ? ' is-ready is-verify' : ' is-ready') : '');
    const isPendingReview = l.status === 'pending_review';
    const badgeCls = (isVerify || l.overridesDefault || isPendingReview) ? 'badge-warn' : l.status === 'ready' ? 'badge-active' : 'badge-pending';
    const warnHtml = l.verificationNotice
      ? `<p class="lesson-warning">⚠ ${formatRtlSafeHtml(l.verificationNotice)}</p>`
      : '';
    const gapsHtml = l.gaps && l.gaps.length > 0 && l.status === 'ready' && !isVerify
      ? `<p class="lesson-warning">ℹ פערים שסומנו: ${formatRtlSafeHtml(l.gaps.join(' '))}</p>`
      : '';
    const practiceHtml = l.practiceFile
      ? ` · תרגול: ${formatFilenameHtml(l.practiceFile)}`
      : '';

    row.innerHTML = `
      <div class="lesson-row-main">
        <div class="lesson-row-head">
          <span class="lesson-number">${escapeHtml(getLessonLabel(l))}</span>
          <span class="badge ${badgeCls}">${escapeHtml(l.statusLabel)}</span>
          ${lp.total > 0 ? `<span class="lesson-progress-chip">${lp.done}/${lp.total} שאלות</span>` : ''}
        </div>
        <h3>${formatRtlSafeHtml(l.title)}</h3>
        <p class="lesson-files">מקור ראשי: ${formatFilenameHtml(l.officialFile)}${practiceHtml}${l.auxiliaryFile ? ` · עזר: ${formatFilenameHtml(l.auxiliaryFile)}` : ''}</p>
        ${warnHtml}
        ${gapsHtml}
      </div>
      <div>
        ${l.status === 'ready'
          ? `<a href="#/course/${encodeURIComponent(courseId)}/lesson/${encodeURIComponent(l.id)}" class="btn btn-primary btn-sm">${lp.done > 0 ? 'המשך לימוד' : 'התחל לימוד'}</a>`
          : l.status === 'pending_review'
            ? `<a href="#/course/${encodeURIComponent(courseId)}/lesson/${encodeURIComponent(l.id)}" class="btn btn-secondary btn-sm">בדיקת טיוטה מקומית</a>`
            : `<button type="button" class="btn btn-ghost btn-sm" disabled>לא זמין</button>`}
      </div>
    `;
    list.appendChild(row);
  }
}

async function renderLessonView(courseId, lessonId) {
  currentCourseId = courseId;
  setRenderCourseContext(courseId);
  const catalog = await getCatalog();
  const courseMeta = catalog.courses.find((c) => c.id === courseId);
  if (!courseMeta) { window.location.hash = '#/'; return; }
  const courseIndex = await getCourseIndex(courseId, courseMeta.indexPath);
  const lessonMeta = (courseIndex.lessons || []).find((l) => l.id === lessonId);
  if (!lessonMeta) {
    window.location.hash = `#/course/${courseId}`;
    return;
  }

  const lessonData = await getLessonData(courseId, lessonId, lessonMeta.dataPath);
  currentLessonContext = { courseId, lessonId, lessonData };
  const state = loadLessonState(courseId, lessonId);
  const activeUnit = lessonData.units.find((u) => u.id === state.activeUnitId) || lessonData.units[0];
  const activeIdx = lessonData.units.findIndex((u) => u.id === activeUnit.id);

  setBreadcrumbs([
    { label: 'בחירת קורס', href: '#/' },
    { label: courseIndex.name, href: `#/course/${courseId}` },
    { label: getLessonLabel(lessonData, lessonMeta) }
  ]);

  const totalQuestions = lessonData.units.reduce((acc, u) => acc + u.questions.length, 0);
  const completedCorrect = lessonData.units.reduce(
    (acc, u) => acc + u.questions.filter((q) => state.answers[q.id] && state.answers[q.id].isCorrect).length,
    0
  );
  const pct = totalQuestions > 0 ? Math.round((completedCorrect / totalQuestions) * 100) : 0;

  const app = document.getElementById('app');
  app.innerHTML = '';

  const topbar = document.createElement('section');
  topbar.className = 'lesson-topbar';
  topbar.innerHTML = `
    <div>
      <h1>${formatRtlSafeHtml(lessonData.title)}</h1>
      <p>${formatRtlSafeHtml(lessonData.subtitle || '')}</p>
    </div>
    <div class="lesson-topbar-actions">
      <button type="button" class="btn btn-secondary btn-sm" id="btn-export-unit">פרומפט לקטע זה</button>
      <a href="#/course/${courseId}/lesson/${lessonId}/mastery" class="btn btn-primary btn-sm">מפת חוזקות</a>
    </div>
  `;
  app.appendChild(topbar);
  topbar.querySelector('#btn-export-unit').addEventListener('click', () => openExportPromptDialog([activeUnit.id]));

  const caveatText = lessonData.courseCaveat || courseIndex.courseCaveat;
  if (caveatText) {
    const cb = document.createElement('div');
    cb.className = 'course-caveat-banner';
    cb.setAttribute('role', 'note');
    cb.innerHTML = `ℹ ${formatRtlSafeHtml(caveatText)}`;
    app.appendChild(cb);
  }

  const verNote = lessonData.verificationNotice || lessonMeta.verificationNotice;
  if (verNote) {
    const vb = document.createElement('div');
    vb.className = 'verification-banner';
    vb.setAttribute('role', 'note');
    vb.innerHTML = `<strong>הערת אימות מקור:</strong> ${formatRtlSafeHtml(verNote)}`;
    app.appendChild(vb);
  }

  if (lessonMeta.isCustom || lessonData.__reviewStatus === 'pending_review') {
    const rep = lessonMeta.readiness || lessonData.__readiness || evaluateLessonReadiness(lessonData);
    const checksList = rep.checks.map((c) =>
      `<li>${c.passed ? '✓' : '✗'} <strong>${escapeHtml(c.label)}</strong>${c.details.length ? `: ${escapeHtml(c.details.slice(0, 3).join(' · '))}` : ''}</li>`
    ).join('');
    const ov = document.createElement('div');
    ov.className = 'verification-banner';
    ov.setAttribute('role', 'note');
    ov.innerHTML = `
      <strong>טיוטה מקומית — ממתין לבדיקה (${lessonMeta.overridesDefault ? 'גובר מקומית על ברירת המחדל בדפדפן זה בלבד' : 'מקומי לדפדפן זה בלבד'}):</strong>
      ייבוא מקומי אינו מסמן חומר כמוכן ואינו מפרסם את האתר. להשוואה מול ברירת המחדל פתחו חלון פרטי נקי, או הסירו את הטיוטה דרך <strong>📦 ייבוא / ייצוא</strong> בלי לאפס נתוני לימוד.
      <ul style="margin:0.45rem 0 0;padding-inline-start:1.2rem;font-size:0.84rem;">${checksList}</ul>
    `;
    app.appendChild(ov);
  }

  const prog = document.createElement('div');
  prog.className = 'progress-bar-wrap';
  prog.innerHTML = `
    <div class="progress-label-row">
      <span>התקדמות בשיעור: <strong>${completedCorrect}/${totalQuestions}</strong> שאלות הושלמו נכונה</span>
      <span class="ltr-inline">${pct}%</span>
    </div>
    <div class="progress-track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
      <div class="progress-fill" style="inline-size:${pct}%"></div>
    </div>
  `;
  app.appendChild(prog);

  const grid = document.createElement('div');
  grid.className = 'lesson-grid';

  const sidebar = document.createElement('aside');
  sidebar.className = 'unit-sidebar';
  sidebar.setAttribute('aria-label', 'יחידות השיעור');
  sidebar.innerHTML = `<h2>יחידות לפי סדר השיעור</h2>`;
  const navList = document.createElement('ul');
  navList.className = 'unit-nav-list';

  for (const u of lessonData.units) {
    const m = computeUnitMastery(u, state);
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'unit-nav-btn' + (u.id === activeUnit.id ? ' is-current' : '');
    btn.innerHTML = `
      <span class="unit-nav-title">${u.number}. ${formatRtlSafeHtml(u.title)}</span>
      <span class="status-dot ${m.status}" title="סטטוס: ${m.label}" aria-label="${m.label}"></span>
    `;
    btn.addEventListener('click', () => {
      setActiveUnit(courseId, lessonId, u.id);
      renderLessonView(courseId, lessonId);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    li.appendChild(btn);
    navList.appendChild(li);
  }
  sidebar.appendChild(navList);

  const sideDivider = document.createElement('hr');
  sideDivider.className = 'sidebar-divider';
  sidebar.appendChild(sideDivider);

  const sideResetBtn = document.createElement('button');
  sideResetBtn.type = 'button';
  sideResetBtn.className = 'btn btn-ghost btn-sm';
  sideResetBtn.style.inlineSize = '100%';
  sideResetBtn.textContent = 'איפוס יחידה נוכחית';
  sideResetBtn.addEventListener('click', () => {
    askConfirm(`לאפס את כל התשובות ביחידה ${activeUnit.number} (${isolateLtrPlain(activeUnit.title)})?`, () => {
      resetUnit(courseId, lessonId, activeUnit, lessonData.reinforcementQuestions);
      renderLessonView(courseId, lessonId);
    });
  });
  sidebar.appendChild(sideResetBtn);

  grid.appendChild(sidebar);

  const panel = document.createElement('div');
  panel.className = 'unit-panel';

  const unitCard = document.createElement('section');
  unitCard.className = 'unit-card';

  const prov = activeUnit.provenance || {};
  const gapsText = prov.gaps && prov.gaps.length > 0 ? ` · פער: ${escapeHtml(prov.gaps[0])}` : '';
  const auxText = prov.auxiliaryFile ? ` · עזר: ${formatFilenameHtml(prov.auxiliaryFile)}` : '';

  unitCard.innerHTML = `
    <div class="provenance-bar">
      <strong>מקור:</strong>
      <span>${escapeHtml(prov.course || courseIndex.name)}</span> ·
      <span>${escapeHtml(prov.lesson || getLessonLabel(lessonData, lessonMeta))}</span> ·
      ${formatFilenameHtml(prov.officialFile || lessonMeta.officialFile)} (${escapeHtml(prov.slides || '')})${auxText}${gapsText}
    </div>
    <div class="unit-header">
      <div>
        <h2>יחידה ${activeUnit.number}: ${formatRtlSafeHtml(activeUnit.title)}
          ${activeUnit.englishTitle ? `<span class="unit-english ltr-inline">${escapeHtml(activeUnit.englishTitle)}</span>` : ''}
        </h2>
      </div>
      <span class="badge badge-accent">${computeUnitMastery(activeUnit, state).label}</span>
    </div>
  `;

  for (const blk of activeUnit.explanationBlocks || []) {
    const bDiv = document.createElement('div');
    bDiv.className = 'explanation-block';
    const h3 = document.createElement('h3');
    h3.innerHTML = formatRtlSafeHtml(blk.heading);
    bDiv.appendChild(h3);
    if (blk.body) {
      const p = document.createElement('p');
      p.innerHTML = formatRtlSafeHtml(blk.body);
      bDiv.appendChild(p);
    }
    if (blk.bullets) {
      const ul = document.createElement('ul');
      for (const line of blk.bullets) {
        const li = document.createElement('li');
        li.innerHTML = formatRtlSafeHtml(line);
        ul.appendChild(li);
      }
      bDiv.appendChild(ul);
    }
    if (blk.codeBlock) {
      const pre = document.createElement('pre');
      pre.className = 'code-block';
      pre.dir = 'ltr';
      const code = document.createElement('code');
      code.textContent = blk.codeBlock;
      pre.appendChild(code);
      bDiv.appendChild(pre);
    }
    unitCard.appendChild(bDiv);
  }

  if (activeUnit.pitfallBox) {
    const pf = document.createElement('div');
    pf.className = 'pitfall-box';
    pf.innerHTML = `<strong>${formatRtlSafeHtml(activeUnit.pitfallBox.title)}</strong><p>${formatRtlSafeHtml(activeUnit.pitfallBox.text)}</p>`;
    unitCard.appendChild(pf);
  }

  if (activeUnit.widget) {
    renderWidget(unitCard, activeUnit.widget);
  }
  panel.appendChild(unitCard);

  activeUnit.questions.forEach((q, idx) => {
    const qCard = renderQuestionCard(
      q,
      `שאלה ${idx + 1} מתוך ${activeUnit.questions.length}`,
      state.answers[q.id],
      (qId, res) => {
        const updated = recordQuestionAttempt(courseId, lessonId, qId, res, false);
        const newCorrect = lessonData.units.reduce(
          (acc, u) => acc + u.questions.filter((item) => updated.answers[item.id] && updated.answers[item.id].isCorrect).length,
          0
        );
        const newPct = totalQuestions > 0 ? Math.round((newCorrect / totalQuestions) * 100) : 0;
        prog.querySelector('.progress-label-row strong').textContent = `${newCorrect}/${totalQuestions}`;
        prog.querySelector('.progress-label-row .ltr-inline').textContent = `${newPct}%`;
        prog.querySelector('.progress-fill').style.inlineSize = `${newPct}%`;
        prog.querySelector('.progress-track').setAttribute('aria-valuenow', String(newPct));

        const activeM = computeUnitMastery(activeUnit, updated);
        unitCard.querySelector('.unit-header .badge').textContent = activeM.label;
        const dots = navList.querySelectorAll('.status-dot');
        lessonData.units.forEach((u, ui) => {
          const um = computeUnitMastery(u, updated);
          dots[ui].className = `status-dot ${um.status}`;
          dots[ui].title = `סטטוס: ${um.label}`;
        });
      }
    );
    panel.appendChild(qCard);
  });

  const footerNav = document.createElement('div');
  footerNav.className = 'unit-footer-nav';

  if (activeIdx > 0) {
    const prevUnit = lessonData.units[activeIdx - 1];
    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'btn btn-secondary';
    prevBtn.innerHTML = `→ הקודם: ${formatRtlSafeHtml(prevUnit.title)}`;
    prevBtn.addEventListener('click', () => {
      setActiveUnit(courseId, lessonId, prevUnit.id);
      renderLessonView(courseId, lessonId);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    footerNav.appendChild(prevBtn);
  } else {
    footerNav.appendChild(document.createElement('span'));
  }

  if (activeIdx < lessonData.units.length - 1) {
    const nextUnit = lessonData.units[activeIdx + 1];
    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'btn btn-primary';
    nextBtn.innerHTML = `הבא: ${formatRtlSafeHtml(nextUnit.title)} ←`;
    nextBtn.addEventListener('click', () => {
      setActiveUnit(courseId, lessonId, nextUnit.id);
      renderLessonView(courseId, lessonId);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    footerNav.appendChild(nextBtn);
  } else {
    const endBtn = document.createElement('a');
    endBtn.href = `#/course/${courseId}/lesson/${lessonId}/mastery`;
    endBtn.className = 'btn btn-primary';
    endBtn.textContent = 'סיום השיעור ומפת חוזקות ←';
    footerNav.appendChild(endBtn);
  }

  panel.appendChild(footerNav);
  grid.appendChild(panel);
  app.appendChild(grid);

  const lIdx = courseIndex.lessons.findIndex((l) => l.id === lessonId);
  const lessonNav = document.createElement('div');
  lessonNav.className = 'lesson-prev-next';
  const prevL = lIdx > 0 ? courseIndex.lessons[lIdx - 1] : null;
  const nextL = lIdx >= 0 && lIdx < courseIndex.lessons.length - 1 ? courseIndex.lessons[lIdx + 1] : null;
  lessonNav.innerHTML = `
    ${prevL ? `<a href="#/course/${courseId}/lesson/${prevL.id}" class="btn btn-ghost btn-sm">→ ${prevL.displayLabel ? 'הקודם' : 'שיעור קודם'}: ${formatRtlSafeHtml(prevL.title)}</a>` : '<span></span>'}
    ${nextL ? `<a href="#/course/${courseId}/lesson/${nextL.id}" class="btn btn-secondary btn-sm">${nextL.displayLabel ? 'הבא' : 'שיעור הבא'}: ${formatRtlSafeHtml(nextL.title)} ←</a>` : `<a href="#/course/${courseId}" class="btn btn-secondary btn-sm">חזרה לכל היחידות בקורס</a>`}
  `;
  app.appendChild(lessonNav);
}

async function renderMasteryPage(courseId, lessonId) {
  currentCourseId = courseId;
  setRenderCourseContext(courseId);
  const catalog = await getCatalog();
  const courseMeta = catalog.courses.find((c) => c.id === courseId);
  if (!courseMeta) { window.location.hash = '#/'; return; }
  const courseIndex = await getCourseIndex(courseId, courseMeta.indexPath);
  const lessonMeta = courseIndex.lessons.find((l) => l.id === lessonId);
  if (!lessonMeta) { window.location.hash = `#/course/${courseId}`; return; }
  const lessonData = await getLessonData(courseId, lessonId, lessonMeta.dataPath);
  currentLessonContext = { courseId, lessonId, lessonData };
  const state = loadLessonState(courseId, lessonId);

  setBreadcrumbs([
    { label: 'בחירת קורס', href: '#/' },
    { label: courseIndex.name, href: `#/course/${courseId}` },
    { label: getLessonLabel(lessonData, lessonMeta), href: `#/course/${courseId}/lesson/${lessonId}` },
    { label: 'מפת חוזקות' }
  ]);

  const app = document.getElementById('app');
  renderMasteryView(app, lessonData, state, {
    onBackToLesson: () => { window.location.hash = `#/course/${courseId}/lesson/${lessonId}`; },
    onOpenUnit: (unitId) => {
      setActiveUnit(courseId, lessonId, unitId);
      window.location.hash = `#/course/${courseId}/lesson/${lessonId}`;
    },
    onResetUnit: (unit) => {
      askConfirm(`לאפס את ההתקדמות ביחידה ${unit.number}: ${isolateLtrPlain(unit.title)}?`, () => {
        resetUnit(courseId, lessonId, unit, lessonData.reinforcementQuestions);
        renderMasteryPage(courseId, lessonId);
      });
    },
    onResetLesson: () => {
      askConfirm(`לאפס את כל ההתקדמות ב${isolateLtrPlain(lessonData.title)} ולהתחיל מחדש?`, () => {
        resetLesson(courseId, lessonId);
        renderMasteryPage(courseId, lessonId);
      });
    },
    onExportPrompt: (unitIds) => openExportPromptDialog(unitIds),
    onStartPractice: (unitIds) => {
      currentPracticeUnitIds = unitIds;
      window.location.hash = `#/course/${courseId}/lesson/${lessonId}/practice`;
    }
  });
}

async function renderPracticePage(courseId, lessonId) {
  currentCourseId = courseId;
  setRenderCourseContext(courseId);
  const catalog = await getCatalog();
  const courseMeta = catalog.courses.find((c) => c.id === courseId);
  if (!courseMeta) { window.location.hash = '#/'; return; }
  const courseIndex = await getCourseIndex(courseId, courseMeta.indexPath);
  const lessonMeta = courseIndex.lessons.find((l) => l.id === lessonId);
  if (!lessonMeta) { window.location.hash = `#/course/${courseId}`; return; }
  const lessonData = await getLessonData(courseId, lessonId, lessonMeta.dataPath);
  currentLessonContext = { courseId, lessonId, lessonData };
  const state = loadLessonState(courseId, lessonId);

  const selectedIds = currentPracticeUnitIds && currentPracticeUnitIds.length > 0
    ? currentPracticeUnitIds
    : lessonData.units.map((u) => u.id);

  setBreadcrumbs([
    { label: 'בחירת קורס', href: '#/' },
    { label: courseIndex.name, href: `#/course/${courseId}` },
    { label: getLessonLabel(lessonData, lessonMeta), href: `#/course/${courseId}/lesson/${lessonId}` },
    { label: 'תרגול חדש ממוקד' }
  ]);

  const reinforcementList = (lessonData.reinforcementQuestions || []).filter((rq) => selectedIds.includes(rq.unitId));
  const selectedUnits = lessonData.units.filter((u) => selectedIds.includes(u.id));

  const app = document.getElementById('app');
  app.innerHTML = '';

  const topbar = document.createElement('section');
  topbar.className = 'lesson-topbar';
  topbar.innerHTML = `
    <div>
      <h1>תרגול חדש ממוקד (${reinforcementList.length} שאלות חיזוק)</h1>
      <p>נושאים שנבחרו: ${selectedUnits.map((u) => formatRtlSafeHtml(u.title)).join(' · ')}</p>
    </div>
    <div class="lesson-topbar-actions">
      <button type="button" class="btn btn-secondary btn-sm" id="btn-export-practice">פרומפט למודל אחר</button>
      <a href="#/course/${courseId}/lesson/${lessonId}/mastery" class="btn btn-primary btn-sm">חזרה למפת חוזקות</a>
    </div>
  `;
  app.appendChild(topbar);
  topbar.querySelector('#btn-export-practice').addEventListener('click', () => openExportPromptDialog(selectedIds));

  const listWrap = document.createElement('div');
  listWrap.className = 'unit-panel';
  reinforcementList.forEach((rq, idx) => {
    const unit = lessonData.units.find((u) => u.id === rq.unitId);
    const card = renderQuestionCard(
      rq,
      `חיזוק ${idx + 1} (${unit ? unit.title : ''})`,
      state.reinforcement[rq.id],
      (qId, res) => {
        recordQuestionAttempt(courseId, lessonId, qId, res, true);
      }
    );
    listWrap.appendChild(card);
  });
  app.appendChild(listWrap);
}

async function router() {
  const hash = window.location.hash || '#/';
  try {
    const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
    if (parts.length === 0) {
      await renderHome();
    } else if (parts[0] === 'course' && parts.length === 2) {
      await renderCourseView(parts[1]);
    } else if (parts[0] === 'course' && parts[2] === 'lesson' && parts.length === 4) {
      await renderLessonView(parts[1], parts[3]);
    } else if (parts[0] === 'course' && parts[2] === 'lesson' && parts[4] === 'mastery') {
      await renderMasteryPage(parts[1], parts[3]);
    } else if (parts[0] === 'course' && parts[2] === 'lesson' && parts[4] === 'practice') {
      await renderPracticePage(parts[1], parts[3]);
    } else {
      await renderHome();
    }
  } catch (err) {
    console.error(err);
    document.getElementById('app').innerHTML = `
      <section class="hero-banner">
        <h1>אירעה שגיאה בטעינת הנתונים</h1>
        <p>${escapeHtml(err.message)}</p>
        <p>אם האתר נפתח דרך <code class="ltr-inline">file://</code>, הריצו <code class="ltr-inline">./run_local.sh</code> ופתחו <code class="ltr-inline">http://localhost:8765</code>.</p>
        <a href="#/" class="btn btn-primary">חזרה לדף הבית</a>
      </section>
    `;
  }
}

initTheme();
setupDialogs();
window.addEventListener('hashchange', router);
router();
