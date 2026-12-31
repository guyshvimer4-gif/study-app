import { escapeHtml, formatRtlSafeHtml, formatFilenameHtml } from './bidi.js';

function buildDriveFileUrl(driveFileId) {
  if (!driveFileId) return '';
  return `https://drive.google.com/file/d/${encodeURIComponent(driveFileId)}/view`;
}

export function renderPastExamsView(container, courseIndex, topicsData, pastExamsData) {
  const courseId = courseIndex.courseId || courseIndex.code;
  const topics = (topicsData && topicsData.topics) || [];
  const topicById = new Map(topics.map((t) => [t.id, t]));

  if (!pastExamsData || !pastExamsData.hasPastExams || !(pastExamsData.exams && pastExamsData.exams.length)) {
    container.innerHTML = `
      <section class="hero-banner">
        <h1>📂 מבחני עבר — ${escapeHtml(courseIndex.name)}</h1>
        <p class="hero-lead">בתיקיית הדרייב של קורס זה אין כרגע קובצי מבחני עבר זמינים לעיבוד ומיפוי.</p>
        <div class="pilot-callout">
          <p>ניתן להמשיך לתרגל דרך מפת הנושאים, הכרטיסיות וסימולציית המבחן (ברצף שאלות רב-נושאי עם משוב מסכם בסוף בלבד).</p>
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
            <a href="#/course/${encodeURIComponent(courseId)}" class="btn btn-primary btn-sm">🗺 מפת נושאים</a>
            <a href="#/course/${encodeURIComponent(courseId)}/exam-sim" class="btn btn-secondary btn-sm">📝 סימולציית מבחן</a>
          </div>
        </div>
      </section>
    `;
    return;
  }

  const exams = pastExamsData.exams || [];
  const recurring = pastExamsData.recurringTopics || [];
  const years = [...new Set(exams.map((e) => e.year).filter(Boolean))].sort((a, b) => String(b).localeCompare(String(a)));

  let filterTopic = 'all';
  let filterYear = 'all';
  let filterStatus = 'all';

  function render() {
    const filtered = exams.filter((ex) => {
      if (filterTopic !== 'all' && !(ex.topicIds || []).includes(filterTopic)) return false;
      if (filterYear !== 'all' && ex.year !== filterYear) return false;
      if (filterStatus !== 'all' && ex.status !== filterStatus) return false;
      return true;
    });

    const processedCount = exams.filter((e) => e.status === 'processed').length;
    const unprocessedCount = exams.length - processedCount;

    container.innerHTML = `
      <section class="hero-banner">
        <h1>📂 אינדקס מבחני עבר ומיפוי נושאים — ${escapeHtml(courseIndex.name)}</h1>
        <p class="hero-lead">${formatRtlSafeHtml(pastExamsData.summaryNote || 'מיפוי נושאים, שנים ומועדים מקובצי מבחני העבר בדרייב. אין הצגת שאלות מועתקות ואין חשיפת פתרונות רשמיים.', { courseId })}</p>
        <div class="inventory-stats">
          <span class="stat-pill"><strong>${exams.length}</strong> קובצי בחינות באינדקס</span>
          <span class="stat-pill"><strong>${processedCount}</strong> מעובדים וממופים</span>
          ${unprocessedCount > 0 ? `<span class="stat-pill"><strong>${unprocessedCount}</strong> לא מעובדים (עם סיבה)</span>` : ''}
          <span class="stat-pill"><strong>${recurring.length}</strong> נושאים חוזרים בין שנים</span>
        </div>
      </section>

      ${recurring.length > 0 ? `
        <section class="recurring-topics-card">
          <h2 style="margin:0 0 0.3rem;font-size:1.1rem;">🔁 נושאים שחוזרים בין שנים</h2>
          <p style="margin:0;font-size:0.86rem;color:var(--ink-secondary);">לחצו על נושא כדי לסנן את המבחנים שבהם הופיע, או עברו ישירות לתרגול שאלות מקוריות בנושא.</p>
          <div class="recurring-topics-list">
            ${recurring.map((rt) => {
              const tObj = topicById.get(rt.topicId);
              const title = (tObj && tObj.title) || rt.topicTitle || rt.topicId;
              const ySpan = rt.years && rt.years.length > 1
                ? `${rt.years[0]}–${rt.years[rt.years.length - 1]}`
                : (rt.years || []).join(', ');
              return `
                <div class="recurring-topic-chip">
                  <button type="button" class="btn btn-ghost btn-sm" data-pick-topic="${escapeHtml(rt.topicId)}" style="border:none;padding:0;font-weight:700;color:var(--ink);">
                    ${formatRtlSafeHtml(title, { courseId })}
                  </button>
                  <span class="badge badge-active">${rt.years.length} שנים (${escapeHtml(ySpan)})</span>
                  <a href="#/course/${encodeURIComponent(courseId)}/topic-practice?topics=${encodeURIComponent(rt.topicId)}" class="btn btn-primary btn-sm" style="padding:0.15rem 0.5rem;font-size:0.78rem;">תרגל</a>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      ` : ''}

      <div class="past-exams-filters">
        <label style="font-size:0.86rem;font-weight:700;">
          סינון לפי נושא:
          <select id="pe-filter-topic" class="inline-select">
            <option value="all">כל הנושאים</option>
            ${topics.map((t) => `<option value="${escapeHtml(t.id)}" ${filterTopic === t.id ? 'selected' : ''}>${escapeHtml(t.title)}</option>`).join('')}
          </select>
        </label>
        <label style="font-size:0.86rem;font-weight:700;">
          שנה:
          <select id="pe-filter-year" class="inline-select">
            <option value="all">כל השנים</option>
            ${years.map((y) => `<option value="${escapeHtml(y)}" ${filterYear === y ? 'selected' : ''}>${escapeHtml(y)}</option>`).join('')}
          </select>
        </label>
        <label style="font-size:0.86rem;font-weight:700;">
          סטטוס עיבוד:
          <select id="pe-filter-status" class="inline-select">
            <option value="all" ${filterStatus === 'all' ? 'selected' : ''}>הכול</option>
            <option value="processed" ${filterStatus === 'processed' ? 'selected' : ''}>מעובד (${processedCount})</option>
            <option value="unprocessed" ${filterStatus === 'unprocessed' ? 'selected' : ''}>לא מעובד (${unprocessedCount})</option>
          </select>
        </label>
        ${(filterTopic !== 'all' || filterYear !== 'all' || filterStatus !== 'all') ? `<button type="button" class="btn btn-ghost btn-sm" id="pe-reset-filters">איפוס סינון</button>` : ''}
      </div>

      <section id="past-exams-list" aria-label="רשימת מבחני עבר">
        ${filtered.length === 0 ? `<section class="policy-card"><p>לא נמצאו מבחנים התואמים לסינון שנבחר.</p></section>` : filtered.map((ex) => {
          const isUnp = ex.status !== 'processed';
          const url = buildDriveFileUrl(ex.driveFileId);
          return `
            <article class="exam-index-card ${isUnp ? 'is-unprocessed' : ''}">
              <div class="exam-index-main">
                <div class="lesson-row-head">
                  <span class="lesson-number">${escapeHtml(ex.year || 'שנה לא צוינה')} · ${escapeHtml(ex.moed || '')}</span>
                  <span class="badge badge-pending">${escapeHtml(ex.examType || 'מבחן')}</span>
                  <span class="badge ${isUnp ? 'badge-warn' : 'badge-active'}">${isUnp ? '⚠ לא מעובד' : '✓ מעובד'}</span>
                </div>
                <h3 style="margin:0.2rem 0 0.35rem;font-size:1rem;">${formatFilenameHtml(ex.fileName)}</h3>
                ${isUnp ? `<p class="lesson-warning"><strong>לא מעובד — סיבה:</strong> ${escapeHtml(ex.unprocessedReason || 'לא ניתן לחלץ טקסט מהקובץ.')}</p>` : ''}
                ${ex.structureNote ? `<p style="margin:0.3rem 0;font-size:0.86rem;color:var(--ink-secondary);">${formatRtlSafeHtml(ex.structureNote, { courseId })}</p>` : ''}
                ${(ex.topicIds && ex.topicIds.length > 0) ? `
                  <div class="style-chips" style="margin-block-start:0.45rem;">
                    ${ex.topicIds.map((tid) => {
                      const tObj = topicById.get(tid);
                      const label = (tObj && tObj.title) || tid;
                      const isRec = recurring.some((r) => r.topicId === tid);
                      return `<button type="button" class="style-chip" data-pick-topic="${escapeHtml(tid)}" style="cursor:pointer;">${isRec ? '🔁 ' : ''}${formatRtlSafeHtml(label, { courseId })}</button>`;
                    }).join('')}
                  </div>
                ` : ''}
              </div>
              <div style="display:flex;flex-direction:column;gap:0.4rem;align-items:flex-end;">
                ${url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">🔗 פתיחת הקובץ בדרייב</a>` : ''}
                ${ex.containsSolutionsNote ? `<span style="font-size:0.76rem;color:var(--ink-muted);">הקובץ בדרייב כולל גם פתרון (לא מוצג באתר)</span>` : ''}
              </div>
            </article>
          `;
        }).join('')}
      </section>
    `;

    container.querySelector('#pe-filter-topic').addEventListener('change', (e) => { filterTopic = e.target.value; render(); });
    container.querySelector('#pe-filter-year').addEventListener('change', (e) => { filterYear = e.target.value; render(); });
    container.querySelector('#pe-filter-status').addEventListener('change', (e) => { filterStatus = e.target.value; render(); });
    const resetBtn = container.querySelector('#pe-reset-filters');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        filterTopic = 'all'; filterYear = 'all'; filterStatus = 'all'; render();
      });
    }
    container.querySelectorAll('[data-pick-topic]').forEach((b) => {
      b.addEventListener('click', () => {
        filterTopic = b.dataset.pickTopic;
        render();
      });
    });
  }

  render();
}
