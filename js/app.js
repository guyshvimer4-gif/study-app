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
import { escapeHtml, formatRtlSafeHtml, formatFilenameHtml, formatMathFormulaHtml, formatFormulaDisplayHtml, setRenderCourseContext, isolateLtrPlain } from './bidi.js';
import { renderSyncDialogBody, renderManageDialogBody } from './sync-ui.js';
import { evaluateLessonReadiness } from './readiness-check.js';
import { renderTopicMapView, renderFormulaSheetView, renderTopicPracticeView, markScrollableFormulas } from './topics-view.js';
import { renderFlashcardsView } from './flashcards.js';
import { renderExamSimView } from './exam-sim.js';
import { renderPastExamsView } from './past-exams.js';
import { renderCommandGuideView } from './command-guide.js';
import { renderGlossaryView } from './glossary.js';

const APP_INFO_ICON_SVG = '<svg class="info-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10" cy="10" r="8.5"/><path d="M10 9v5M10 6.2h.01" stroke-linecap="round"/></svg>';

const COMMAND_GUIDE_COURSES = new Set(['51033', '6141']);

const cache = {
  catalog: null,
  courseIndex: {},
  lessonData: {},
  topics: {},
  flashcards: {},
  examSim: {},
  pastExams: {},
  commandGuide: {},
  glossary: {}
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

function formatCourseDate(iso) {
  if (!iso) return '';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : String(iso);
}

async function fetchJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`שגיאה בטעינת ${path} (${res.status})`);
  return res.json();
}

async function fetchOptionalJson(path, fallback = null) {
  try {
    return await fetchJson(path);
  } catch {
    return fallback;
  }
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

async function getTopicsData(courseId) {
  if (!cache.topics[courseId]) {
    cache.topics[courseId] = await fetchOptionalJson(`data/courses/${courseId}/topics.json`, { courseId, topics: [], formulas: [] });
  }
  return cache.topics[courseId];
}

async function getFlashcardsData(courseId) {
  if (!cache.flashcards[courseId]) {
    cache.flashcards[courseId] = await fetchOptionalJson(`data/courses/${courseId}/flashcards.json`, { courseId, cards: [] });
  }
  return cache.flashcards[courseId];
}

async function getExamSimData(courseId) {
  if (!cache.examSim[courseId]) {
    cache.examSim[courseId] = await fetchOptionalJson(`data/courses/${courseId}/exam-sim.json`, { courseId, structureSource: 'no_past_exams_fallback', durationMinutes: 60, sections: [] });
  }
  return cache.examSim[courseId];
}

async function getPastExamsData(courseId) {
  if (!cache.pastExams[courseId]) {
    cache.pastExams[courseId] = await fetchOptionalJson(`data/courses/${courseId}/past-exams.json`, { courseId, hasPastExams: false, exams: [], recurringTopics: [] });
  }
  return cache.pastExams[courseId];
}

async function getCommandGuideData(courseId) {
  if (!cache.commandGuide[courseId]) {
    cache.commandGuide[courseId] = await fetchOptionalJson(`data/courses/${courseId}/command-guide.json`, { courseId, modes: {} });
  }
  return cache.commandGuide[courseId];
}

async function getGlossaryData(courseId) {
  if (!cache.glossary[courseId]) {
    cache.glossary[courseId] = await fetchOptionalJson(`data/courses/${courseId}/glossary.json`, null);
  }
  return cache.glossary[courseId];
}

function getCourseTabs(courseId) {
  const cidEnc = encodeURIComponent(courseId);
  const lessonsTabLabel = courseId === '51033' ? '📚 יחידות learnr' : '📚 לפי שיעור';
  return [
    { id: 'topics', href: `#/course/${cidEnc}`, label: '🗺 מפת נושאים' },
    { id: 'formulas', href: `#/course/${cidEnc}/formulas`, label: '📐 דף נוסחאות' },
    ...(COMMAND_GUIDE_COURSES.has(courseId) ? [{ id: 'command-guide', href: `#/course/${cidEnc}/command-guide`, label: '📖 מדריך פקודות' }] : []),
    { id: 'glossary', href: `#/course/${cidEnc}/glossary`, label: '📕 מילון מושגים' },
    { id: 'flashcards', href: `#/course/${cidEnc}/flashcards`, label: '🃏 כרטיסיות שינון' },
    { id: 'exam-sim', href: `#/course/${cidEnc}/exam-sim`, label: '📝 סימולציית מבחן' },
    { id: 'past-exams', href: `#/course/${cidEnc}/past-exams`, label: '📂 מבחני עבר' },
    { id: 'lessons', href: `#/course/${cidEnc}/lessons`, label: lessonsTabLabel }
  ];
}

function scrollActiveTabIntoView(scroller, selector = '.subbar-tab.is-active') {
  if (!scroller) return;
  const active = scroller.querySelector(selector);
  if (!active) return;
  const sRect = scroller.getBoundingClientRect();
  const aRect = active.getBoundingClientRect();
  const delta = (aRect.left + aRect.width / 2) - (sRect.left + sRect.width / 2);
  if (Math.abs(delta) > 2) {
    scroller.scrollLeft += delta;
  }
}

let stickyResizeObserver = null;

function syncStickyOffsets() {
  const coursesBar = document.getElementById('courses-bar');
  const subbar = document.getElementById('study-subbar');
  const cbH = coursesBar ? Math.ceil(coursesBar.getBoundingClientRect().height) : 0;
  const sbH = (subbar && !subbar.hidden) ? Math.ceil(subbar.getBoundingClientRect().height) : 0;
  const root = document.documentElement.style;
  root.setProperty('--courses-bar-h', `${cbH}px`);
  root.setProperty('--sticky-total-h', `${cbH + sbH}px`);
}

function initStickyObserver() {
  syncStickyOffsets();
  window.addEventListener('resize', syncStickyOffsets, { passive: true });
  if (typeof ResizeObserver !== 'undefined') {
    stickyResizeObserver = new ResizeObserver(() => syncStickyOffsets());
    const cb = document.getElementById('courses-bar');
    const sb = document.getElementById('study-subbar');
    if (cb) stickyResizeObserver.observe(cb);
    if (sb) stickyResizeObserver.observe(sb);
  }
}

function attachBarScrollAffordance(wrapEl, scrollerEl) {
  if (!wrapEl || !scrollerEl) return;
  const btnStart = wrapEl.querySelector('.bar-scroll-btn.is-start');
  const btnEnd = wrapEl.querySelector('.bar-scroll-btn.is-end');

  const updateFlags = () => {
    const items = scrollerEl.querySelectorAll('.course-tab-pill');
    if (items.length === 0) {
      wrapEl.classList.remove('has-overflow-start', 'has-overflow-end');
      return;
    }
    const sRect = scrollerEl.getBoundingClientRect();
    const firstRect = items[0].getBoundingClientRect();
    const lastRect = items[items.length - 1].getBoundingClientRect();
    const hasStart = firstRect.right > sRect.right + 2;
    const hasEnd = lastRect.left < sRect.left - 2;
    wrapEl.classList.toggle('has-overflow-start', hasStart);
    wrapEl.classList.toggle('has-overflow-end', hasEnd);
  };

  scrollerEl.addEventListener('scroll', updateFlags, { passive: true });
  if (btnStart) {
    btnStart.addEventListener('click', () => {
      scrollerEl.scrollBy({ left: 240, behavior: 'smooth' });
    });
  }
  if (btnEnd) {
    btnEnd.addEventListener('click', () => {
      scrollerEl.scrollBy({ left: -240, behavior: 'smooth' });
    });
  }
  requestAnimationFrame(() => {
    scrollActiveTabIntoView(scrollerEl, '.course-tab-pill.is-active');
    updateFlags();
  });
}

function closeAllDialogs() {
  document.querySelectorAll('dialog[open]').forEach((dlg) => {
    try { dlg.close(); } catch { /* ignore */ }
  });
}

function mountCourseShell(courseId, courseIndex, activeSection) {
  const app = document.getElementById('app');
  const cidEnc = encodeURIComponent(courseId);
  const lessons = courseIndex.lessons || [];
  const lessonCount = lessons.length;

  let totalCourseQ = 0;
  let totalCourseDone = 0;
  for (const l of lessons) {
    const qTotal = l.questionCount || 0;
    totalCourseQ += qTotal;
    const ls = loadLessonState(courseId, l.id);
    const done = Object.values(ls.answers || {}).filter((a) => a && a.isCorrect).length;
    totalCourseDone += Math.min(done, qTotal);
  }
  const coursePct = totalCourseQ > 0 ? Math.round((totalCourseDone / totalCourseQ) * 100) : 0;
  const firstReady = lessons.find((l) => l.status === 'ready');
  const tabs = getCourseTabs(courseId);

  const leadText = `${escapeHtml(courseIndex.semester || 'סמסטר א׳ תשפ״ז')} · ${lessonCount} ${courseId === '51033' ? 'יחידות (שיעור מבוא ל-RStudio + יחידות learnr מ-Lesson02 עד Lesson14)' : 'שיעורים זמינים ללמידה עצלה לפי יחידה'}${courseIndex.lastUpdated ? ` · עדכון אחרון לקורס: <span class="ltr-inline">${escapeHtml(formatCourseDate(courseIndex.lastUpdated))}</span>` : ''}.`;

  const caveatHtml = courseIndex.courseCaveat
    ? `<div class="course-caveat-banner" role="note">${APP_INFO_ICON_SVG}${formatRtlSafeHtml(courseIndex.courseCaveat, { courseId })}</div>`
    : '';

  const calloutHtml = lessonCount > 0
    ? `<div class="pilot-callout">
        <p><strong>${lessonCount} ${courseId === '51033' ? 'יחידות learnr פעילות' : 'שיעורים פעילים'}:</strong> הסברים מפורטים, תמונות והמחשות, שאלות מקוריות עם ערבוב אוטומטי, משוב מידי ומפת חוזקות.</p>
        ${firstReady ? `<a href="#/course/${cidEnc}/lesson/${encodeURIComponent(firstReady.id)}" class="btn btn-primary">התחלה: ${escapeHtml(getLessonLabel(firstReady))}</a>` : ''}
      </div>`
    : '';

  app.innerHTML = `
    <section class="hero-banner course-header-card">
      <h1>${escapeHtml(courseIndex.name)} (<span class="ltr-inline">${escapeHtml(courseIndex.code)}</span>)</h1>
      <p class="hero-lead">${leadText}</p>
      ${caveatHtml}
      <div class="progress-bar-wrap">
        <div class="progress-label-row">
          <span>התקדמות כוללת בקורס: <strong>${totalCourseDone}/${totalCourseQ}</strong> שאלות ליבה הושלמו נכונה</span>
          <span class="ltr-inline">${coursePct}%</span>
        </div>
        <div class="progress-track" role="progressbar" aria-valuenow="${coursePct}" aria-valuemin="0" aria-valuemax="100">
          <div class="progress-fill" style="inline-size:${coursePct}%"></div>
        </div>
      </div>
      ${calloutHtml}
      <nav class="course-tabs-bar" id="course-tabs-bar" aria-label="ניווט בקורס">
        <div class="course-tabs-track" id="course-tabs-track">
          ${tabs.map((t) => `<a href="${t.href}" class="subbar-tab ${activeSection === t.id ? 'is-active' : ''}"${activeSection === t.id ? ' aria-current="page"' : ''}>${t.label}</a>`).join('')}
        </div>
      </nav>
    </section>
    <div id="course-tab-content"></div>
  `;

  const trackEl = app.querySelector('#course-tabs-track');
  requestAnimationFrame(() => scrollActiveTabIntoView(trackEl));

  return app.querySelector('#course-tab-content');
}

// Persistent Top Bars: Courses Bar + Lesson Unit Sub-Bar (NO sidebar anywhere!)
async function renderTopBars(activeCourseId, activeSection = '', unitStripConfig = null) {
  const catalog = await getCatalog();
  const coursesBar = document.getElementById('courses-bar');
  const subbar = document.getElementById('study-subbar');

  if (coursesBar) {
    const activeCourses = (catalog.courses || []).filter((c) => c.status === 'active' || c.status === 'pilot_active');
    coursesBar.innerHTML = `
      <div class="courses-bar-wrap" id="courses-bar-wrap">
        <button type="button" class="bar-scroll-btn is-start" aria-label="גלילה ימינה בסרגל הקורסים" title="גלילה ימינה">›</button>
        <div class="courses-bar-inner" id="courses-bar-inner">
          <a href="#/" class="course-tab-pill ${!activeCourseId ? 'is-active' : ''}">🏠 דף הבית</a>
          ${activeCourses.map((c) => `
            <a href="#/course/${encodeURIComponent(c.id)}" class="course-tab-pill ${activeCourseId === c.id ? 'is-active' : ''}">
              <span>${escapeHtml(c.name)}</span>
              <span class="tab-code ltr-inline">${escapeHtml(c.code)}</span>
            </a>
          `).join('')}
        </div>
        <button type="button" class="bar-scroll-btn is-end" aria-label="גלילה שמאלה בסרגל הקורסים" title="גלילה שמאלה">‹</button>
      </div>
    `;
    attachBarScrollAffordance(
      coursesBar.querySelector('#courses-bar-wrap'),
      coursesBar.querySelector('#courses-bar-inner')
    );
  }

  if (!subbar) {
    syncStickyOffsets();
    return;
  }
  if (!activeCourseId || !unitStripConfig) {
    subbar.hidden = true;
    subbar.innerHTML = '';
    syncStickyOffsets();
    return;
  }

  const tabs = getCourseTabs(activeCourseId);

  subbar.hidden = false;
  subbar.innerHTML = `
    <div class="study-subbar-inner">
      ${tabs.map((t) => `<a href="${t.href}" class="subbar-tab ${activeSection === t.id ? 'is-active' : ''}">${t.label}</a>`).join('')}
    </div>
    <div class="unit-strip" id="active-unit-strip"></div>
  `;

  if (unitStripConfig) {
    const strip = subbar.querySelector('#active-unit-strip');
    const lbl = document.createElement('span');
    lbl.className = 'unit-strip-label';
    lbl.textContent = 'יחידות השיעור:';
    strip.appendChild(lbl);

    for (const u of unitStripConfig.units) {
      const m = computeUnitMastery(u, unitStripConfig.state);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'unit-pill-btn' + (u.id === unitStripConfig.activeUnitId ? ' is-current' : '');
      btn.dataset.unitId = u.id;
      btn.innerHTML = `
        <span>${u.number}. ${formatRtlSafeHtml(u.title, { courseId: activeCourseId })}</span>
        <span class="status-dot ${m.status}" title="סטטוס: ${m.label}" aria-label="${m.label}"></span>
      `;
      btn.addEventListener('click', () => unitStripConfig.onSelectUnit(u.id));
      strip.appendChild(btn);
    }

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'btn btn-ghost btn-sm';
    resetBtn.style.marginInlineStart = 'auto';
    resetBtn.textContent = '↺ איפוס יחידה';
    resetBtn.addEventListener('click', unitStripConfig.onResetActiveUnit);
    strip.appendChild(resetBtn);
  }
  syncStickyOffsets();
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

// Lightbox for tutorial images
function openImageLightbox(src, alt, caption) {
  const dlg = document.getElementById('lightbox-dialog');
  if (!dlg) return;
  document.getElementById('lightbox-caption').textContent = caption || alt || 'תצוגה מוגדלת';
  document.getElementById('lightbox-dialog-body').innerHTML = `
    <img src="${escapeHtml(src)}" alt="${escapeHtml(alt || '')}" style="max-inline-size:100%;max-block-size:74vh;border-radius:8px;background:#fff;" />
  `;
  dlg.showModal();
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

function askConfirm(message, onConfirm, opts = {}) {
  const titleEl = document.getElementById('confirm-dialog-title');
  const btnEl = document.getElementById('btn-confirm-action');
  if (titleEl) titleEl.textContent = opts.title || 'אישור איפוס';
  if (btnEl) {
    btnEl.textContent = opts.confirmLabel || 'אישור ואיפוס';
    btnEl.className = opts.variant === 'primary' ? 'btn btn-primary' : 'btn btn-danger';
  }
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
        נסרקו ${sum.courseFoldersCount} תיקיות קורסים:
        <strong>${sum.displayedStudySourcesCount || 0} מקורות לימוד ייחודיים</strong> מוצגים על פני <strong>${sum.lessonsCount || 0} שיעורים/יחידות</strong>.
        מפתח הקריאה: ${escapeHtml(sum.readingKeyStatus)}.
      </p>
      <h4 style="margin:0.4rem 0 0.35rem;font-size:0.92rem;">עדכון אחרון לפי קורס:</h4>
      <ul style="margin:0 0 0.7rem;padding-inline-start:1.2rem;font-size:0.86rem;color:var(--ink-secondary);">
        ${(catalog.courses || []).map((c) => `<li><strong>${escapeHtml(c.name)}</strong> (<span class="ltr-inline">${escapeHtml(c.code)}</span>): ${c.lastUpdated ? `<span class="ltr-inline">${escapeHtml(formatCourseDate(c.lastUpdated))}</span>` : 'לא צוין'}</li>`).join('')}
      </ul>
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
  const topicsData = await getTopicsData(courseMeta.id);
  const ld = (currentLessonContext && currentLessonContext.courseId === courseMeta.id) ? currentLessonContext.lessonData : null;

  document.getElementById('reference-dialog-title').textContent =
    courseIndex.referenceTitle || `דף עזר ונוסחאות — ${courseIndex.name} (${courseIndex.code})`;
  document.getElementById('reference-dialog-footnote').innerHTML =
    formatRtlSafeHtml(courseIndex.referenceFootnote || `מקור: חומרי הקורס הרשמיים של ${courseIndex.name} (${courseIndex.code})`);

  const body = document.getElementById('reference-dialog-body');
  const dlg = document.getElementById('reference-dialog');

  const selectorHtml = `
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;align-items:center;justify-content:space-between;margin-block-end:0.9rem;">
      <div style="display:flex;flex-wrap:wrap;gap:0.45rem;align-items:center;">
        <label for="ref-course-select" style="font-size:0.86rem;font-weight:700;">הצגת דף עזר לקורס:</label>
        <select id="ref-course-select" class="inline-select">
          ${activeCourses.map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === courseMeta.id ? 'selected' : ''}>${escapeHtml(c.name)} (${escapeHtml(c.code)})</option>`).join('')}
        </select>
      </div>
      <a href="#/course/${encodeURIComponent(courseMeta.id)}/formulas" class="btn btn-secondary btn-sm" id="ref-open-full-formulas">פתיחת דף נוסחאות מלא</a>
    </div>
  `;

  const allFormulas = (topicsData && Array.isArray(topicsData.formulas) && topicsData.formulas.length > 0)
    ? topicsData.formulas
    : (courseIndex.courseFormulas || []).map((f, i) => ({ ...f, id: `cf_${i}` }));

  const courseRows = allFormulas.map((f) => `
    <tr>
      <td style="text-align:start;font-size:0.82rem;color:var(--ink-muted);">${escapeHtml(f.section || '')}</td>
      <td style="text-align:start;font-weight:700;">${formatRtlSafeHtml(f.label, { courseId: courseMeta.id })}</td>
      <td class="ref-formula-cell">${formatFormulaDisplayHtml(f.formula, { courseId: courseMeta.id })}</td>
      <td style="text-align:start;font-size:0.82rem;color:var(--ink-secondary);">${formatRtlSafeHtml(f.note || '', { courseId: courseMeta.id })}</td>
      <td><a href="#/course/${encodeURIComponent(courseMeta.id)}/topic-practice?formula=${encodeURIComponent(f.id)}" class="btn btn-primary btn-sm ref-practice-link">תרגל</a></td>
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
    ${courseRows ? `
      <div class="data-table-wrap">
        <table class="data-table">
          <thead><tr><th>חלק</th><th>נושא</th><th>נוסחה / מושג</th><th>הערה</th><th>תרגול</th></tr></thead>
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
  const fullLink = body.querySelector('#ref-open-full-formulas');
  if (fullLink) fullLink.addEventListener('click', () => dlg.close());
  body.querySelectorAll('.ref-practice-link').forEach((a) => {
    a.addEventListener('click', () => dlg.close());
  });

  if (!dlg.open) dlg.showModal();
  markScrollableFormulas(body);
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

// === Views ===
async function renderHome() {
  currentCourseId = null;
  currentLessonContext = null;
  setRenderCourseContext('');
  await renderTopBars(null);
  const app = document.getElementById('app');
  const catalog = await getCatalog();
  setBreadcrumbs([{ label: 'בחירת קורס' }]);

  const activeCount = catalog.courses.filter((c) => c.status === 'active' || c.status === 'pilot_active').length;
  const chip = document.getElementById('header-status-chip');
  if (chip) chip.textContent = `${activeCount} קורסים פעילים · סמסטר א׳ תשפ״ז`;

  const sum = catalog.inventorySummary;
  app.innerHTML = `
    <section class="hero-banner">
      <h1>פסיכוקוניציה — מערכת לימוד אינטראקטיבית לסמסטר א׳</h1>
      <p class="hero-lead">
        בחרו קורס כדי לפתוח מפת נושאים מלאה (כולל שילוב כמה נושאים יחד), דף נוסחאות עם מעבר ישיר לתרגול, כרטיסיות שינון בחזרה מרווחת, סימולציית מבחן ללא משוב תוך כדי ואינדקס מבחני עבר.
      </p>
      <div class="pilot-callout">
        <p>
          <strong>כל ${activeCount} קורסי הסמסטר פעילים וזמינים ללמידה!</strong>
          בכל שאלה סדר האפשרויות מתערבב אוטומטית בכל כניסה, ההתקדמות והכרטיסיות נשמרות מקומית בדפדפן, וכל השאלות מקוריות לחלוטין.
        </p>
        <div style="display:flex;flex-wrap:wrap;gap:0.5rem;">
          <button type="button" id="home-sync-btn" class="btn btn-secondary">🔄 סריקת עדכונים</button>
        </div>
      </div>
      <div class="inventory-stats">
        <span class="stat-pill"><strong>${activeCount}</strong> קורסים · <strong>${sum.lessonsCount || 0}</strong> יחידות ושיעורים</span>
        <span class="stat-pill"><strong>${sum.totalQuestionsCount || 0}</strong> שאלות מקוריות (ערבוב תמידי)</span>
        <span class="stat-pill">מפת נושאים + כרטיסיות שינון + סימולציות מבחן</span>
        <span class="stat-pill">עדכון אחרון מוצג לכל קורס בנפרד · ללא פרטים אישיים</span>
      </div>
      <p class="home-disclaimer" role="note">
        אתר לימוד לא רשמי, לא מטעם האוניברסיטה. ייתכנו טעויות.
        <a href="mailto:guyshvimer4@gmail.com">דיווח על טעות או בקשת הסרה</a>
      </p>
    </section>

    <div class="section-heading">
      <h2>שמונת הקורסים בסמסטר</h2>
      <span>בחרו קורס כדי לפתוח את מפת הנושאים, הנוסחאות, הכרטיסיות, הסימולציה ומבחני העבר</span>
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
        <span class="course-meta">${c.lessonCount ? `${c.lessonCount} ${c.id === '51033' ? 'יחידות' : 'שיעורים'}${c.displayedSourceCount ? ` · ${c.displayedSourceCount} מקורות` : ''}` : `${c.folderItemCount} פריטים`}${c.lastUpdated ? ` · עודכן <span class="ltr-inline">${escapeHtml(formatCourseDate(c.lastUpdated))}</span>` : ''}</span>
        ${isActive
          ? `<a href="#/course/${encodeURIComponent(c.id)}" class="btn btn-primary btn-sm">מפת נושאים ←</a>`
          : `<button type="button" class="btn btn-ghost btn-sm" disabled>ממתין לאישור</button>`}
      </div>
    `;
    grid.appendChild(card);
  }
}

async function resolveCourse(courseId) {
  const catalog = await getCatalog();
  const courseMeta = catalog.courses.find((c) => c.id === courseId);
  if (!courseMeta) {
    window.location.hash = '#/';
    return null;
  }
  const courseIndex = await getCourseIndex(courseId, courseMeta.indexPath);
  return { catalog, courseMeta, courseIndex };
}

async function renderCourseTopicsPage(courseId) {
  currentCourseId = courseId;
  currentLessonContext = null;
  setRenderCourseContext(courseId);
  const resolved = await resolveCourse(courseId);
  if (!resolved) return;
  const { courseIndex } = resolved;
  await renderTopBars(courseId, 'topics');
  setBreadcrumbs([
    { label: 'בחירת קורס', href: '#/' },
    { label: courseIndex.name, href: `#/course/${courseId}` },
    { label: 'מפת נושאים' }
  ]);
  const topicsData = await getTopicsData(courseId);
  const content = mountCourseShell(courseId, courseIndex, 'topics');
  renderTopicMapView(content, courseIndex, topicsData, { getLessonData });
}

async function renderCourseTopicPracticePage(courseId, queryParams) {
  currentCourseId = courseId;
  currentLessonContext = null;
  setRenderCourseContext(courseId);
  const resolved = await resolveCourse(courseId);
  if (!resolved) return;
  const { courseIndex } = resolved;
  const activeTab = queryParams.get('formula') ? 'formulas' : 'topics';
  await renderTopBars(courseId, activeTab);
  setBreadcrumbs([
    { label: 'בחירת קורס', href: '#/' },
    { label: courseIndex.name, href: `#/course/${courseId}` },
    { label: queryParams.get('formula') ? 'תרגול לפי נוסחה' : 'תרגול לפי נושא' }
  ]);
  const topicsData = await getTopicsData(courseId);
  const content = mountCourseShell(courseId, courseIndex, activeTab);
  await renderTopicPracticeView(content, courseIndex, topicsData, queryParams, { getLessonData });
}

async function renderCourseFormulasPage(courseId) {
  currentCourseId = courseId;
  currentLessonContext = null;
  setRenderCourseContext(courseId);
  const resolved = await resolveCourse(courseId);
  if (!resolved) return;
  const { courseIndex } = resolved;
  await renderTopBars(courseId, 'formulas');
  setBreadcrumbs([
    { label: 'בחירת קורס', href: '#/' },
    { label: courseIndex.name, href: `#/course/${courseId}` },
    { label: 'דף נוסחאות' }
  ]);
  const topicsData = await getTopicsData(courseId);
  const content = mountCourseShell(courseId, courseIndex, 'formulas');
  renderFormulaSheetView(content, courseIndex, topicsData);
}

async function renderCourseFlashcardsPage(courseId, queryParams) {
  currentCourseId = courseId;
  currentLessonContext = null;
  setRenderCourseContext(courseId);
  const resolved = await resolveCourse(courseId);
  if (!resolved) return;
  const { courseIndex } = resolved;
  await renderTopBars(courseId, 'flashcards');
  setBreadcrumbs([
    { label: 'בחירת קורס', href: '#/' },
    { label: courseIndex.name, href: `#/course/${courseId}` },
    { label: 'כרטיסיות שינון' }
  ]);
  const [topicsData, flashcardsData, glossaryData] = await Promise.all([
    getTopicsData(courseId),
    getFlashcardsData(courseId),
    getGlossaryData(courseId)
  ]);
  const content = mountCourseShell(courseId, courseIndex, 'flashcards');
  renderFlashcardsView(content, courseIndex, topicsData, flashcardsData, queryParams, { askConfirm }, glossaryData);
}

async function renderCourseExamSimPage(courseId) {
  currentCourseId = courseId;
  currentLessonContext = null;
  setRenderCourseContext(courseId);
  const resolved = await resolveCourse(courseId);
  if (!resolved) return;
  const { courseIndex } = resolved;
  await renderTopBars(courseId, 'exam-sim');
  setBreadcrumbs([
    { label: 'בחירת קורס', href: '#/' },
    { label: courseIndex.name, href: `#/course/${courseId}` },
    { label: 'סימולציית מבחן' }
  ]);
  const [topicsData, examSimData] = await Promise.all([
    getTopicsData(courseId),
    getExamSimData(courseId)
  ]);
  const content = mountCourseShell(courseId, courseIndex, 'exam-sim');
  renderExamSimView(content, courseIndex, topicsData, examSimData, { askConfirm });
}

async function renderCoursePastExamsPage(courseId) {
  currentCourseId = courseId;
  currentLessonContext = null;
  setRenderCourseContext(courseId);
  const resolved = await resolveCourse(courseId);
  if (!resolved) return;
  const { courseIndex } = resolved;
  await renderTopBars(courseId, 'past-exams');
  setBreadcrumbs([
    { label: 'בחירת קורס', href: '#/' },
    { label: courseIndex.name, href: `#/course/${courseId}` },
    { label: 'מבחני עבר' }
  ]);
  const [topicsData, pastExamsData] = await Promise.all([
    getTopicsData(courseId),
    getPastExamsData(courseId)
  ]);
  const content = mountCourseShell(courseId, courseIndex, 'past-exams');
  renderPastExamsView(content, courseIndex, topicsData, pastExamsData);
}

async function renderCourseCommandGuidePage(courseId, queryParams) {
  currentCourseId = courseId;
  currentLessonContext = null;
  setRenderCourseContext(courseId);
  const resolved = await resolveCourse(courseId);
  if (!resolved) return;
  const { courseIndex } = resolved;
  await renderTopBars(courseId, 'command-guide');
  setBreadcrumbs([
    { label: 'בחירת קורס', href: '#/' },
    { label: courseIndex.name, href: `#/course/${courseId}` },
    { label: 'מדריך פקודות' }
  ]);
  const guideData = await getCommandGuideData(courseId);
  const content = mountCourseShell(courseId, courseIndex, 'command-guide');
  renderCommandGuideView(content, courseIndex, guideData, queryParams);
}

async function renderCourseGlossaryPage(courseId) {
  currentCourseId = courseId;
  currentLessonContext = null;
  setRenderCourseContext(courseId);
  const resolved = await resolveCourse(courseId);
  if (!resolved) return;
  const { courseIndex } = resolved;
  await renderTopBars(courseId, 'glossary');
  setBreadcrumbs([
    { label: 'בחירת קורס', href: '#/' },
    { label: courseIndex.name, href: `#/course/${courseId}` },
    { label: 'מילון מושגים' }
  ]);
  const glossaryData = await getGlossaryData(courseId);
  const content = mountCourseShell(courseId, courseIndex, 'glossary');
  renderGlossaryView(content, courseIndex, glossaryData);
}

async function renderCourseLessonsView(courseId) {
  currentCourseId = courseId;
  currentLessonContext = null;
  setRenderCourseContext(courseId);
  const resolved = await resolveCourse(courseId);
  if (!resolved) return;
  const { courseIndex } = resolved;
  await renderTopBars(courseId, 'lessons');

  setBreadcrumbs([
    { label: 'בחירת קורס', href: '#/' },
    { label: courseIndex.name, href: `#/course/${courseId}` },
    { label: courseId === '51033' ? 'יחידות learnr' : 'לפי שיעור' }
  ]);

  const lessonProg = {};
  for (const l of courseIndex.lessons || []) {
    const qTotal = l.questionCount || 0;
    const ls = loadLessonState(courseId, l.id);
    const done = Object.values(ls.answers || {}).filter((a) => a && a.isCorrect).length;
    lessonProg[l.id] = { done: Math.min(done, qTotal), total: qTotal };
  }

  const content = mountCourseShell(courseId, courseIndex, 'lessons');

  content.innerHTML = `
    <div class="section-heading">
      <h2>${courseId === '51033' ? 'שיעור מבוא ל-RStudio ויחידות learnr (Lesson02 עד Lesson14)' : 'כל השיעורים בקורס והמקורות הרשמיים'}</h2>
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
      ? `<p class="lesson-warning">${APP_INFO_ICON_SVG}פערים שסומנו: ${formatRtlSafeHtml(l.gaps.join(' '))}</p>`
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
  const resolved = await resolveCourse(courseId);
  if (!resolved) return;
  const { courseIndex } = resolved;
  const lessonMeta = (courseIndex.lessons || []).find((l) => l.id === lessonId);
  if (!lessonMeta) {
    window.location.hash = `#/course/${courseId}/lessons`;
    return;
  }

  const lessonData = await getLessonData(courseId, lessonId, lessonMeta.dataPath);
  currentLessonContext = { courseId, lessonId, lessonData };
  const state = loadLessonState(courseId, lessonId);
  const activeUnit = lessonData.units.find((u) => u.id === state.activeUnitId) || lessonData.units[0];
  const activeIdx = lessonData.units.findIndex((u) => u.id === activeUnit.id);

  // Top bars with horizontal unit strip (ZERO sidebar!)
  await renderTopBars(courseId, 'lessons', {
    units: lessonData.units,
    activeUnitId: activeUnit.id,
    state,
    onSelectUnit: (uid) => {
      setActiveUnit(courseId, lessonId, uid);
      renderLessonView(courseId, lessonId);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    onResetActiveUnit: () => {
      askConfirm(`לאפס את כל התשובות ביחידה ${activeUnit.number} (${isolateLtrPlain(activeUnit.title)})?`, () => {
        resetUnit(courseId, lessonId, activeUnit, lessonData.reinforcementQuestions);
        renderLessonView(courseId, lessonId);
      });
    }
  });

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
    cb.innerHTML = `${APP_INFO_ICON_SVG}${formatRtlSafeHtml(caveatText)}`;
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
      <strong>טיוטה מקומית — ממתין לבדיקה:</strong>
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

  const panel = document.createElement('div');
  panel.className = 'unit-panel lesson-grid';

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
    if (Array.isArray(blk.images) && blk.images.length > 0) {
      const figWrap = document.createElement('div');
      figWrap.className = 'lesson-figures';
      for (const imgObj of blk.images) {
        const fig = document.createElement('figure');
        fig.className = 'lesson-figure';
        const img = document.createElement('img');
        img.src = imgObj.src;
        img.alt = imgObj.alt || blk.heading || 'תרשים שיעור';
        img.loading = 'lazy';
        img.addEventListener('click', () => openImageLightbox(imgObj.src, imgObj.alt, imgObj.caption));
        fig.appendChild(img);
        if (imgObj.caption) {
          const cap = document.createElement('figcaption');
          cap.innerHTML = formatRtlSafeHtml(imgObj.caption);
          fig.appendChild(cap);
        }
        figWrap.appendChild(fig);
      }
      bDiv.appendChild(figWrap);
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
        const stripDots = document.querySelectorAll('#active-unit-strip .status-dot');
        lessonData.units.forEach((u, ui) => {
          if (!stripDots[ui]) return;
          const um = computeUnitMastery(u, updated);
          stripDots[ui].className = `status-dot ${um.status}`;
          stripDots[ui].title = `סטטוס: ${um.label}`;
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
  app.appendChild(panel);

  const lIdx = courseIndex.lessons.findIndex((l) => l.id === lessonId);
  const lessonNav = document.createElement('div');
  lessonNav.className = 'lesson-prev-next';
  const prevL = lIdx > 0 ? courseIndex.lessons[lIdx - 1] : null;
  const nextL = lIdx >= 0 && lIdx < courseIndex.lessons.length - 1 ? courseIndex.lessons[lIdx + 1] : null;
  lessonNav.innerHTML = `
    ${prevL ? `<a href="#/course/${courseId}/lesson/${prevL.id}" class="btn btn-ghost btn-sm">→ ${prevL.displayLabel ? 'הקודם' : 'שיעור קודם'}: ${formatRtlSafeHtml(prevL.title)}</a>` : '<span></span>'}
    ${nextL ? `<a href="#/course/${courseId}/lesson/${nextL.id}" class="btn btn-secondary btn-sm">${nextL.displayLabel ? 'הבא' : 'שיעור הבא'}: ${formatRtlSafeHtml(nextL.title)} ←</a>` : `<a href="#/course/${courseId}/lessons" class="btn btn-secondary btn-sm">חזרה לכל היחידות בקורס</a>`}
  `;
  app.appendChild(lessonNav);
}

async function renderMasteryPage(courseId, lessonId) {
  currentCourseId = courseId;
  setRenderCourseContext(courseId);
  const resolved = await resolveCourse(courseId);
  if (!resolved) return;
  const { courseIndex } = resolved;
  const lessonMeta = courseIndex.lessons.find((l) => l.id === lessonId);
  if (!lessonMeta) { window.location.hash = `#/course/${courseId}/lessons`; return; }
  const lessonData = await getLessonData(courseId, lessonId, lessonMeta.dataPath);
  currentLessonContext = { courseId, lessonId, lessonData };
  const state = loadLessonState(courseId, lessonId);
  await renderTopBars(courseId, 'lessons');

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
  const resolved = await resolveCourse(courseId);
  if (!resolved) return;
  const { courseIndex } = resolved;
  const lessonMeta = courseIndex.lessons.find((l) => l.id === lessonId);
  if (!lessonMeta) { window.location.hash = `#/course/${courseId}/lessons`; return; }
  const lessonData = await getLessonData(courseId, lessonId, lessonMeta.dataPath);
  currentLessonContext = { courseId, lessonId, lessonData };
  const state = loadLessonState(courseId, lessonId);
  await renderTopBars(courseId, 'lessons');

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
  closeAllDialogs();
  const rawHash = window.location.hash || '#/';
  const [pathPart, queryStr] = rawHash.split('?');
  const queryParams = new URLSearchParams(queryStr || '');

  try {
    const parts = pathPart.replace(/^#\/?/, '').split('/').filter(Boolean).map((p) => decodeURIComponent(p));
    if (parts.length === 0) {
      await renderHome();
    } else if (parts[0] === 'course' && parts.length === 2) {
      await renderCourseTopicsPage(parts[1]);
    } else if (parts[0] === 'course' && parts[2] === 'topic-practice') {
      await renderCourseTopicPracticePage(parts[1], queryParams);
    } else if (parts[0] === 'course' && parts[2] === 'formulas') {
      await renderCourseFormulasPage(parts[1]);
    } else if (parts[0] === 'course' && parts[2] === 'flashcards') {
      await renderCourseFlashcardsPage(parts[1], queryParams);
    } else if (parts[0] === 'course' && parts[2] === 'exam-sim') {
      await renderCourseExamSimPage(parts[1]);
    } else if (parts[0] === 'course' && parts[2] === 'past-exams') {
      await renderCoursePastExamsPage(parts[1]);
    } else if (parts[0] === 'course' && parts[2] === 'command-guide') {
      await renderCourseCommandGuidePage(parts[1], queryParams);
    } else if (parts[0] === 'course' && parts[2] === 'glossary') {
      await renderCourseGlossaryPage(parts[1]);
    } else if (parts[0] === 'course' && parts[2] === 'lessons') {
      await renderCourseLessonsView(parts[1]);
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
initStickyObserver();
setupDialogs();
window.addEventListener('hashchange', router);
router();
