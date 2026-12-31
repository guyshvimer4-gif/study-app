import { escapeHtml, formatRtlSafeHtml, formatMathFormulaHtml } from './bidi.js';
import { loadLessonState, recordQuestionAttempt } from './storage.js';
import { renderQuestionCard } from './questions.js';

function computeTopicProgress(courseId, topic, lessonMetaMap) {
  let total = 0;
  let done = 0;
  let answered = 0;
  for (const ref of topic.sourceRefs || []) {
    const lm = lessonMetaMap.get(ref.lessonId);
    const ls = loadLessonState(courseId, ref.lessonId);
    const refUnitCount = (ref.unitIds && ref.unitIds.length) || 1;
    const lessonTotalU = (lm && lm.unitCount) || refUnitCount;
    const lessonTotalQ = (lm && lm.questionCount) || 0;
    // Use exact stored question count if available on topic, else proportional estimate from lesson meta
    const estTotal = ref.questionCount != null ? ref.questionCount : Math.round((lessonTotalQ * refUnitCount) / Math.max(1, lessonTotalU));
    total += estTotal;
    const ansVals = Object.values(ls.answers || {});
    const lAnswered = ansVals.length;
    const lCorrect = ansVals.filter((a) => a && a.isCorrect).length;
    answered += Math.min(lAnswered, estTotal);
    done += Math.min(lCorrect, estTotal);
  }
  if (topic.questionCount != null) total = topic.questionCount;
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  let status = 'needs_practice';
  let label = 'צריך תרגול';
  if (total > 0 && done >= Math.ceil(total * 0.8)) {
    status = 'mastered';
    label = 'שולט';
  } else if (answered > 0 || done > 0) {
    status = 'in_progress';
    label = 'בתהליך';
  }
  return { total, done, answered, pct, status, label };
}

export function renderTopicMapView(container, courseIndex, topicsData, helpers) {
  const courseId = courseIndex.courseId || courseIndex.code;
  const topics = (topicsData && topicsData.topics) || [];
  const formulas = (topicsData && topicsData.formulas) || [];
  const formulaById = new Map(formulas.map((f) => [f.id, f]));
  const lessonMetaMap = new Map((courseIndex.lessons || []).map((l) => [l.id, l]));

  let totalCourseQ = 0;
  let totalCourseDone = 0;
  for (const l of courseIndex.lessons || []) {
    const qTotal = l.questionCount || 0;
    totalCourseQ += qTotal;
    const ls = loadLessonState(courseId, l.id);
    const done = Object.values(ls.answers || {}).filter((a) => a && a.isCorrect).length;
    totalCourseDone += Math.min(done, qTotal);
  }
  const coursePct = totalCourseQ > 0 ? Math.round((totalCourseDone / totalCourseQ) * 100) : 0;

  const selectedIds = new Set();

  container.innerHTML = `
    <section class="hero-banner">
      <h1>${escapeHtml(courseIndex.name)} (<span class="ltr-inline">${escapeHtml(courseIndex.code)}</span>)</h1>
      <p class="hero-lead">${escapeHtml(courseIndex.semester || 'סמסטר א׳ תשפ״ז')} · מפת נושאים מלאה (${topics.length} נושאים) — לחצו על נושא לתרגול מיידי, או סמנו כמה נושאים יחד לתרגול משולב.</p>
      ${courseIndex.courseCaveat ? `<div class="course-caveat-banner" role="note">ℹ ${formatRtlSafeHtml(courseIndex.courseCaveat, { courseId })}</div>` : ''}
      <div class="progress-bar-wrap" style="margin-block-end:0.6rem;">
        <div class="progress-label-row">
          <span>התקדמות כוללת בקורס: <strong>${totalCourseDone}/${totalCourseQ}</strong> שאלות ליבה הושלמו נכונה</span>
          <span class="ltr-inline">${coursePct}%</span>
        </div>
        <div class="progress-track" role="progressbar" aria-valuenow="${coursePct}" aria-valuemin="0" aria-valuemax="100">
          <div class="progress-fill" style="inline-size:${coursePct}%"></div>
        </div>
      </div>
    </section>

    <div class="topic-toolbar" id="topic-toolbar">
      <div class="topic-toolbar-actions">
        <button type="button" class="btn btn-secondary btn-sm" id="btn-select-all-topics">בחירת כל הנושאים</button>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-select-weak-topics">בחר נושאים שצריכים תרגול</button>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-clear-topics">ניקוי בחירה</button>
      </div>
      <div class="topic-toolbar-actions">
        <span id="selected-topics-summary" style="font-size:0.86rem;color:var(--ink-secondary);">בחרו נושא אחד או יותר לתרגול משולב</span>
        <button type="button" class="btn btn-primary btn-sm" id="btn-start-multi-topics" disabled>התחל תרגול משולב</button>
      </div>
    </div>

    <section class="topics-grid" id="topics-grid" aria-label="מפת נושאים בקורס"></section>

    <section class="policy-card">
      <h3>מדיניות מקורות ומפתח הקריאה בקורס זה</h3>
      <ul>
        ${(courseIndex.sourcePolicyNotes || []).map((n) => `<li>${formatRtlSafeHtml(n, { courseId })}</li>`).join('')}
        ${courseIndex.readingKeyNote ? `<li>${formatRtlSafeHtml(courseIndex.readingKeyNote, { courseId })}</li>` : ''}
      </ul>
    </section>

    ${Array.isArray(courseIndex.referenceMaterials) && courseIndex.referenceMaterials.length > 0 ? `
      <section class="policy-card" aria-label="חומרי עיון נוספים בקורס">
        <h3>📎 חומרי עיון נוספים בקורס (קישורים לקריאה בדרייב)</h3>
        <p style="margin:0 0 0.65rem;font-size:0.86rem;color:var(--ink-secondary);">חומרי עיון רשמיים לעיון עצמי ישירות בדרייב. פתרונות רשמיים אינם נחשפים או מועתקים אל תוך שאלות התרגול והסימולציה באתר.</p>
        <div class="formula-items-list">
          ${courseIndex.referenceMaterials.map((rm) => `
            <div class="formula-item-row">
              <div class="formula-item-main">
                <div class="formula-item-title">${formatRtlSafeHtml(rm.title, { courseId })}</div>
                ${rm.description ? `<p class="formula-item-note">${formatRtlSafeHtml(rm.description, { courseId })}</p>` : ''}
              </div>
              ${rm.driveFileId ? `<a href="https://drive.google.com/file/d/${encodeURIComponent(rm.driveFileId)}/view" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">🔗 פתיחה בדרייב</a>` : ''}
            </div>
          `).join('')}
        </div>
      </section>
    ` : ''}
  `;

  const grid = container.querySelector('#topics-grid');
  const startMultiBtn = container.querySelector('#btn-start-multi-topics');
  const summaryEl = container.querySelector('#selected-topics-summary');
  const cardById = new Map();
  const checkboxById = new Map();
  const progById = new Map();

  function refreshToolbar() {
    const count = selectedIds.size;
    let qSum = 0;
    for (const tid of selectedIds) {
      qSum += (progById.get(tid) && progById.get(tid).total) || 0;
    }
    startMultiBtn.disabled = count === 0;
    startMultiBtn.textContent = count > 0
      ? `תרגול ${count} נושאים נבחרים (${qSum} שאלות)`
      : 'התחל תרגול משולב';
    summaryEl.textContent = count > 0
      ? `נבחרו ${count} נושאים`
      : 'סמנו נושא אחד או יותר, או לחצו ישירות על נושא לתרגול';
    for (const [tid, card] of cardById.entries()) {
      const sel = selectedIds.has(tid);
      card.classList.toggle('is-selected', sel);
      checkboxById.get(tid).checked = sel;
    }
  }

  for (const t of topics) {
    const prog = computeTopicProgress(courseId, t, lessonMetaMap);
    progById.set(t.id, prog);
    const badgeCls = prog.status === 'mastered' ? 'badge-active' : prog.status === 'in_progress' ? 'badge-warn' : 'badge-pending';
    const linkedFormulas = (t.formulaIds || []).map((fid) => formulaById.get(fid)).filter(Boolean);

    const card = document.createElement('article');
    card.className = 'topic-card';
    card.innerHTML = `
      <div class="topic-card-head">
        <label class="topic-select-label">
          <input type="checkbox" value="${escapeHtml(t.id)}" aria-label="בחירת הנושא ${escapeHtml(t.title)}" />
          <span>${formatRtlSafeHtml(t.title, { courseId })}</span>
        </label>
        <span class="badge ${badgeCls}">${escapeHtml(prog.label)}</span>
      </div>
      <p class="topic-desc">${formatRtlSafeHtml(t.description || '', { courseId })}</p>
      <div class="topic-meta-row">
        <span>📝 ${prog.total} שאלות</span>
        ${prog.done > 0 ? `<span>· ✓ ${prog.done}/${prog.total} הושלמו</span>` : ''}
        ${linkedFormulas.length > 0 ? `<span>· 📐 ${linkedFormulas.length} נוסחאות</span>` : ''}
      </div>
      ${linkedFormulas.length > 0 ? `
        <div class="style-chips">
          ${linkedFormulas.slice(0, 3).map((f) => `<a href="#/course/${encodeURIComponent(courseId)}/topic-practice?formula=${encodeURIComponent(f.id)}" class="style-chip" style="text-decoration:none;">📐 ${formatRtlSafeHtml(f.label, { courseId })}</a>`).join('')}
        </div>
      ` : ''}
      <div class="topic-card-footer">
        <a href="#/course/${encodeURIComponent(courseId)}/flashcards?topic=${encodeURIComponent(t.id)}" class="btn btn-ghost btn-sm">🃏 כרטיסיות</a>
        <a href="#/course/${encodeURIComponent(courseId)}/topic-practice?topics=${encodeURIComponent(t.id)}" class="btn btn-primary btn-sm">תרגול נושא ←</a>
      </div>
    `;

    const cb = card.querySelector('input[type="checkbox"]');
    cb.addEventListener('change', () => {
      if (cb.checked) selectedIds.add(t.id);
      else selectedIds.delete(t.id);
      refreshToolbar();
    });

    cardById.set(t.id, card);
    checkboxById.set(t.id, cb);
    grid.appendChild(card);
  }

  container.querySelector('#btn-select-all-topics').addEventListener('click', () => {
    topics.forEach((t) => selectedIds.add(t.id));
    refreshToolbar();
  });
  container.querySelector('#btn-select-weak-topics').addEventListener('click', () => {
    selectedIds.clear();
    topics.forEach((t) => {
      const p = progById.get(t.id);
      if (p && p.status !== 'mastered') selectedIds.add(t.id);
    });
    if (selectedIds.size === 0) topics.forEach((t) => selectedIds.add(t.id));
    refreshToolbar();
  });
  container.querySelector('#btn-clear-topics').addEventListener('click', () => {
    selectedIds.clear();
    refreshToolbar();
  });
  startMultiBtn.addEventListener('click', () => {
    if (selectedIds.size === 0) return;
    const param = [...selectedIds].join(',');
    window.location.hash = `#/course/${encodeURIComponent(courseId)}/topic-practice?topics=${encodeURIComponent(param)}`;
  });

  refreshToolbar();
}

export function renderFormulaSheetView(container, courseIndex, topicsData) {
  const courseId = courseIndex.courseId || courseIndex.code;
  const formulas = (topicsData && Array.isArray(topicsData.formulas) && topicsData.formulas.length > 0)
    ? topicsData.formulas
    : (courseIndex.courseFormulas || []).map((f, i) => ({ ...f, id: `cf_${i}` }));
  const topicById = new Map(((topicsData && topicsData.topics) || []).map((t) => [t.id, t]));

  const sections = new Map();
  for (const f of formulas) {
    const sec = f.section || 'נוסחאות ומושגי מפתח';
    if (!sections.has(sec)) sections.set(sec, []);
    sections.get(sec).push(f);
  }

  const zTable = courseIndex.zTable || [];

  container.innerHTML = `
    <section class="hero-banner">
      <h1>${escapeHtml(courseIndex.referenceTitle || `דף נוסחאות וכלים — ${courseIndex.name}`)}</h1>
      <p class="hero-lead">מכל נוסחה ניתן לעבור בלחיצה אחת ישירות לתרגול שאלות המיישמות אותה. כל הנוסחאות מבודדות ב־<span class="ltr-inline">LTR</span> ואינן נשברות באמצע שורה במובייל.</p>
      ${courseIndex.varianceConventionNote ? `<div class="course-caveat-banner" role="note">ℹ ${formatRtlSafeHtml(courseIndex.varianceConventionNote, { courseId })}</div>` : ''}
    </section>
    <div id="formula-sections-wrap"></div>
  `;

  const wrap = container.querySelector('#formula-sections-wrap');

  if (formulas.length === 0) {
    wrap.innerHTML = `<section class="policy-card"><p>בקורס זה אין דף נוסחאות נפרד.</p></section>`;
    return;
  }

  for (const [secTitle, items] of sections.entries()) {
    const sec = document.createElement('section');
    sec.className = 'formula-section-card';
    sec.innerHTML = `<h2>${formatRtlSafeHtml(secTitle, { courseId })}</h2>`;
    const list = document.createElement('div');
    list.className = 'formula-items-list';

    for (const f of items) {
      const linkedTopics = (f.topicIds || []).map((tid) => topicById.get(tid)).filter(Boolean);
      const row = document.createElement('div');
      row.className = 'formula-item-row';
      row.innerHTML = `
        <div class="formula-item-main">
          <div class="formula-item-title">${formatRtlSafeHtml(f.label, { courseId })}</div>
          <div><span class="formula-pill">${formatMathFormulaHtml(f.formula, { courseId })}</span></div>
          ${f.note ? `<p class="formula-item-note">${formatRtlSafeHtml(f.note, { courseId })}</p>` : ''}
          ${linkedTopics.length > 0 ? `
            <div class="style-chips">
              ${linkedTopics.map((t) => `<a href="#/course/${encodeURIComponent(courseId)}/topic-practice?topics=${encodeURIComponent(t.id)}" class="style-chip" style="text-decoration:none;">🗺 ${formatRtlSafeHtml(t.title, { courseId })}</a>`).join('')}
            </div>
          ` : ''}
        </div>
        <div>
          <a href="#/course/${encodeURIComponent(courseId)}/topic-practice?formula=${encodeURIComponent(f.id)}" class="btn btn-primary btn-sm">🎯 תרגול על נוסחה זו</a>
        </div>
      `;
      list.appendChild(row);
    }
    sec.appendChild(list);
    wrap.appendChild(sec);
  }

  if (zTable.length > 0) {
    const zRows = zTable.map((r) => `
      <tr>
        <td><span class="ltr-inline">${r.z.toFixed(2)}</span></td>
        <td><span class="ltr-inline">${r.areaLeft.toFixed(2)}%</span></td>
        <td><span class="ltr-inline">${(100 - r.areaLeft).toFixed(2)}%</span></td>
      </tr>
    `).join('');
    const zSec = document.createElement('section');
    zSec.className = 'formula-section-card';
    zSec.innerHTML = `
      <h2>טבלת Z (שטח משמאל ומימין לערך בהתפלגות נורמלית)</h2>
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
    wrap.appendChild(zSec);
  }

  if (Array.isArray(courseIndex.referenceMaterials) && courseIndex.referenceMaterials.length > 0) {
    const rSec = document.createElement('section');
    rSec.className = 'formula-section-card';
    rSec.innerHTML = `
      <h2>📎 חומרי עיון נוספים בקורס (קישורים בדרייב)</h2>
      <p style="margin:0 0 0.7rem;font-size:0.86rem;color:var(--ink-secondary);">פתרונות רשמיים מוצגים כקישור עיון חיצוני בלבד ואינם נחשפים בשאלות התרגול באתר.</p>
      <div class="formula-items-list">
        ${courseIndex.referenceMaterials.map((rm) => `
          <div class="formula-item-row">
            <div class="formula-item-main">
              <div class="formula-item-title">${formatRtlSafeHtml(rm.title, { courseId })}</div>
              ${rm.description ? `<p class="formula-item-note">${formatRtlSafeHtml(rm.description, { courseId })}</p>` : ''}
            </div>
            ${rm.driveFileId ? `<a href="https://drive.google.com/file/d/${encodeURIComponent(rm.driveFileId)}/view" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">🔗 פתיחה בדרייב</a>` : ''}
          </div>
        `).join('')}
      </div>
    `;
    wrap.appendChild(rSec);
  }
}

export async function renderTopicPracticeView(container, courseIndex, topicsData, queryParams, helpers) {
  const courseId = courseIndex.courseId || courseIndex.code;
  const topics = (topicsData && topicsData.topics) || [];
  const formulas = (topicsData && topicsData.formulas) || [];
  const topicById = new Map(topics.map((t) => [t.id, t]));
  const formulaById = new Map(formulas.map((f) => [f.id, f]));
  const lessonMetaMap = new Map((courseIndex.lessons || []).map((l) => [l.id, l]));

  const formulaId = queryParams.get('formula') || '';
  const topicsParam = queryParams.get('topics') || '';
  const activeFormula = formulaId ? formulaById.get(formulaId) : null;

  let selectedTopics = [];
  if (topicsParam) {
    selectedTopics = topicsParam.split(',').map((id) => topicById.get(id.trim())).filter(Boolean);
  } else if (activeFormula) {
    selectedTopics = (activeFormula.topicIds || []).map((id) => topicById.get(id)).filter(Boolean);
  }
  if (selectedTopics.length === 0 && topics.length > 0) {
    selectedTopics = [topics[0]];
  }

  // Collect unique (lessonId, unitId) pairs to fetch lazily
  const refsByLesson = new Map();
  if (activeFormula && Array.isArray(activeFormula.questionRefs) && activeFormula.questionRefs.length > 0) {
    for (const qr of activeFormula.questionRefs) {
      if (!refsByLesson.has(qr.lessonId)) refsByLesson.set(qr.lessonId, new Set());
      if (qr.unitId) refsByLesson.get(qr.lessonId).add(qr.unitId);
    }
  } else {
    for (const t of selectedTopics) {
      for (const sr of t.sourceRefs || []) {
        if (!refsByLesson.has(sr.lessonId)) refsByLesson.set(sr.lessonId, new Set());
        for (const uid of sr.unitIds || []) refsByLesson.get(sr.lessonId).add(uid);
      }
    }
  }

  container.innerHTML = `<div class="loading-state"><p>טוען שאלות תרגול רלוונטיות…</p></div>`;

  const items = [];
  const seenQIds = new Set();

  for (const [lessonId, unitSet] of refsByLesson.entries()) {
    const lm = lessonMetaMap.get(lessonId);
    if (!lm) continue;
    const ld = await helpers.getLessonData(courseId, lessonId, lm.dataPath);
    const matchingUnits = unitSet.size > 0
      ? (ld.units || []).filter((u) => unitSet.has(u.id))
      : (ld.units || []);

    for (const u of matchingUnits) {
      for (const q of u.questions || []) {
        if (seenQIds.has(q.id)) continue;
        seenQIds.add(q.id);
        items.push({ lessonId, lessonData: ld, unit: u, question: q, isReinforcement: false });
      }
    }
    for (const rq of ld.reinforcementQuestions || []) {
      if (unitSet.size > 0 && !unitSet.has(rq.unitId)) continue;
      if (seenQIds.has(rq.id)) continue;
      seenQIds.add(rq.id);
      const u = (ld.units || []).find((x) => x.id === rq.unitId) || matchingUnits[0];
      items.push({ lessonId, lessonData: ld, unit: u, question: rq, isReinforcement: true });
    }
  }

  let currentFilter = 'all'; // 'all' | 'hard' | 'unsolved'

  function renderList() {
    const filtered = items.filter((it) => {
      const ls = loadLessonState(courseId, it.lessonId);
      const rec = it.isReinforcement ? ls.reinforcement[it.question.id] : ls.answers[it.question.id];
      if (currentFilter === 'hard') {
        return it.question.difficultyLevel === 'exam_level' || it.question.difficultyLevel === 'advanced';
      }
      if (currentFilter === 'unsolved') {
        return !(rec && rec.isCorrect);
      }
      return true;
    });

    const hardCount = items.filter((it) => it.question.difficultyLevel === 'exam_level' || it.question.difficultyLevel === 'advanced').length;
    const solvedCount = items.filter((it) => {
      const ls = loadLessonState(courseId, it.lessonId);
      const rec = it.isReinforcement ? ls.reinforcement[it.question.id] : ls.answers[it.question.id];
      return Boolean(rec && rec.isCorrect);
    }).length;

    const headingTitle = activeFormula
      ? `תרגול על הנוסחה: ${activeFormula.label}`
      : selectedTopics.length === 1
        ? `תרגול נושא: ${selectedTopics[0].title}`
        : `תרגול משולב (${selectedTopics.length} נושאים)`;

    container.innerHTML = `
      <section class="lesson-topbar">
        <div>
          <h1>${formatRtlSafeHtml(headingTitle, { courseId })}</h1>
          ${activeFormula ? `<div style="margin-block:0.4rem;"><span class="formula-pill">${formatMathFormulaHtml(activeFormula.formula, { courseId })}</span></div>` : ''}
          <p>${selectedTopics.map((t) => formatRtlSafeHtml(t.title, { courseId })).join(' · ')} · ${solvedCount}/${items.length} שאלות הושלמו נכונה</p>
        </div>
        <div class="lesson-topbar-actions">
          <a href="#/course/${encodeURIComponent(courseId)}" class="btn btn-secondary btn-sm">← חזרה למפת הנושאים</a>
          ${activeFormula ? `<a href="#/course/${encodeURIComponent(courseId)}/formulas" class="btn btn-ghost btn-sm">📐 כל הנוסחאות</a>` : ''}
        </div>
      </section>

      <div class="filter-pills-row" role="group" aria-label="סינון שאלות">
        <button type="button" class="filter-pill-btn ${currentFilter === 'all' ? 'is-active' : ''}" data-filter="all">כל השאלות (${items.length})</button>
        <button type="button" class="filter-pill-btn ${currentFilter === 'hard' ? 'is-active' : ''}" data-filter="hard">שאלות מאתגרות ורמת מבחן (${hardCount})</button>
        <button type="button" class="filter-pill-btn ${currentFilter === 'unsolved' ? 'is-active' : ''}" data-filter="unsolved">טרם פתרתי נכונה (${items.length - solvedCount})</button>
      </div>

      <div id="topic-practice-questions" class="unit-panel"></div>
    `;

    container.querySelectorAll('[data-filter]').forEach((b) => {
      b.addEventListener('click', () => {
        currentFilter = b.dataset.filter;
        renderList();
      });
    });

    const listEl = container.querySelector('#topic-practice-questions');
    if (filtered.length === 0) {
      listEl.innerHTML = `<section class="policy-card"><p>אין שאלות להצגה בסינון זה. נסו לבחור "כל השאלות".</p></section>`;
      return;
    }

    filtered.forEach((it, idx) => {
      const ls = loadLessonState(courseId, it.lessonId);
      const saved = it.isReinforcement ? ls.reinforcement[it.question.id] : ls.answers[it.question.id];
      const unitLabel = it.unit ? it.unit.title : '';
      const qCard = renderQuestionCard(
        it.question,
        `שאלה ${idx + 1} מתוך ${filtered.length}${unitLabel ? ` · ${unitLabel}` : ''}`,
        saved,
        (qId, res) => {
          recordQuestionAttempt(courseId, it.lessonId, qId, res, it.isReinforcement);
        }
      );
      listEl.appendChild(qCard);
    });
  }

  renderList();
}
