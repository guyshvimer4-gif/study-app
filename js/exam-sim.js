import { escapeHtml, formatRtlSafeHtml } from './bidi.js';
import { loadExamAttempts, saveExamAttempt } from './storage.js';
import { renderQuestionCard, runInPythonSandbox } from './questions.js';

function formatClock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

export function renderExamSimView(container, courseIndex, topicsData, examSimData, helpers) {
  const courseId = courseIndex.courseId || courseIndex.code;
  const sections = (examSimData && examSimData.sections) || [];
  const topicById = new Map(((topicsData && topicsData.topics) || []).map((t) => [t.id, t]));

  const flatItems = [];
  sections.forEach((sec, sIdx) => {
    (sec.questions || []).forEach((q, qIdx) => {
      flatItems.push({
        globalIdx: flatItems.length,
        sectionIdx: sIdx,
        sectionTitle: sec.title,
        points: Number(q.points ?? sec.pointsPerQuestion ?? 0),
        question: q,
        qIdxInSec: qIdx
      });
    });
  });

  const totalPossiblePoints = flatItems.reduce((acc, it) => acc + it.points, 0) || 100;
  let phase = 'intro'; // 'intro' | 'running' | 'review'
  let timed = Boolean(examSimData && examSimData.durationMinutes > 0);
  let remainingSec = (examSimData && examSimData.durationMinutes ? examSimData.durationMinutes : 90) * 60;
  let paused = false;
  let timerId = null;
  let draftAnswers = {}; // qId -> { value, isCorrect, answered, trapMessages, needsSelfGrade, needsCodeEval }
  let flaggedIds = new Set();
  let selfGrades = {}; // qId -> { [criterionId]: 'full' | 'partial' | 'missing' }
  let codeEvalResults = {}; // qId -> { passed, summary }

  function stopTimer() {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  function renderIntro() {
    stopTimer();
    const attempts = loadExamAttempts(courseId);
    const hasRealStructure = examSimData && examSimData.structureSource === 'past_exams';

    container.innerHTML = `
      <section class="hero-banner">
        <h1>📝 סימולציית מבחן — ${escapeHtml(courseIndex.name)}</h1>
        <p class="hero-lead">${formatRtlSafeHtml((examSimData && examSimData.structureSummary) || 'סימולציית מבחן מלאה עם משוב מסכם בסוף בלבד.', { courseId })}</p>
        ${!hasRealStructure ? `
          <div class="course-caveat-banner" role="note">
            <svg class="info-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10" cy="10" r="8.5"/><path d="M10 9v5M10 6.2h.01" stroke-linecap="round"/></svg>לקורס זה אין קובצי מבחני עבר זמינים; לכן הסימולציה בנויה כרצף שאלות רב-נושאי עם <strong>משוב מסכם בסוף בלבד</strong> (ללא משוב תוך כדי).
          </div>
        ` : `
          <div class="verification-banner" role="note">
            <strong>מבנה המבחן האמיתי:</strong> החלקים, סוגי השאלות, הניקוד (${totalPossiblePoints} נק׳) והזמן (${examSimData.durationMinutes} דקות) מותאמים למבנה העולה ממבחני העבר. כל השאלות נכתבו חדשות לחלוטין בסגנון המבחן (ללא העתקת שאלות מקובץ כלשהו).
          </div>
        `}
      </section>

      <section class="formula-section-card">
        <h2>מבנה הסימולציה (${flatItems.length} שאלות · ${totalPossiblePoints} נקודות${examSimData && examSimData.durationMinutes ? ` · ${examSimData.durationMinutes} דקות` : ''})</h2>
        <div class="data-table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>חלק</th>
                <th>תיאור וסוגי שאלות</th>
                <th>מס׳ שאלות</th>
                <th>ניקוד</th>
              </tr>
            </thead>
            <tbody>
              ${sections.map((s) => {
                const secPts = (s.questions || []).reduce((a, q) => a + Number(q.points ?? s.pointsPerQuestion ?? 0), 0);
                return `
                  <tr>
                    <td style="text-align:start;font-weight:700;">${formatRtlSafeHtml(s.title, { courseId })}</td>
                    <td style="text-align:start;">${formatRtlSafeHtml(s.instructions || '', { courseId })}</td>
                    <td>${(s.questions || []).length}</td>
                    <td>${secPts} נק׳</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>

        <div class="topic-toolbar" style="margin-block-start:1rem;">
          <label style="display:inline-flex;align-items:center;gap:0.5rem;font-weight:600;cursor:pointer;">
            <input type="checkbox" id="chk-exam-timed" ${timed ? 'checked' : ''} />
            <span>הפעל שעון עצר (${examSimData && examSimData.durationMinutes ? examSimData.durationMinutes : 90} דקות)</span>
          </label>
          <button type="button" class="btn btn-primary btn-lg" id="btn-start-exam">▶ התחל סימולציית מבחן (ללא משוב תוך כדי)</button>
        </div>
      </section>

      ${attempts.length > 0 ? `
        <section class="policy-card">
          <h3>ניסיונות סימולציה קודמים (שמורים בדפדפן)</h3>
          <ul>
            ${attempts.slice(0, 6).map((a) => `
              <li>
                <strong>ציון: ${a.score}/${a.totalPoints}</strong> (${Math.round((a.score / Math.max(1, a.totalPoints)) * 100)}%) ·
                נענו ${a.answeredCount}/${a.questionCount} ·
                <span class="ltr-inline">${escapeHtml((a.submittedAt || '').slice(0, 16).replace('T', ' '))}</span>
              </li>
            `).join('')}
          </ul>
        </section>
      ` : ''}
    `;

    container.querySelector('#chk-exam-timed').addEventListener('change', (e) => {
      timed = e.target.checked;
    });
    container.querySelector('#btn-start-exam').addEventListener('click', () => {
      draftAnswers = {};
      flaggedIds = new Set();
      selfGrades = {};
      codeEvalResults = {};
      remainingSec = (examSimData && examSimData.durationMinutes ? examSimData.durationMinutes : 90) * 60;
      paused = false;
      phase = 'running';
      renderRunning();
    });
  }

  function renderRunning() {
    stopTimer();
    container.innerHTML = `
      <div class="exam-sticky-bar" id="exam-sticky-bar">
        <div style="display:flex;align-items:center;gap:0.6rem;flex-wrap:wrap;">
          <strong>📝 סימולציית מבחן פעילה</strong>
          <span class="badge badge-warn">אין משוב תוך כדי</span>
          <span id="exam-answered-count" class="badge badge-pending">נענו: 0/${flatItems.length}</span>
        </div>
        <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
          ${timed ? `<span class="exam-timer" id="exam-timer-display">${formatClock(remainingSec)}</span>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-pause-exam">השהה</button>` : '<span class="badge badge-pending">ללא הגבלת זמן</span>'}
          <button type="button" class="btn btn-primary btn-sm" id="btn-submit-exam">הגשת מבחן וצפייה בציון</button>
        </div>
      </div>

      <div class="exam-q-nav" id="exam-q-nav" aria-label="ניווט בין שאלות המבחן"></div>
      <div id="exam-sections-body" class="unit-panel"></div>
    `;

    const navEl = container.querySelector('#exam-q-nav');
    const bodyEl = container.querySelector('#exam-sections-body');
    const ansCounter = container.querySelector('#exam-answered-count');
    const navButtons = new Map();

    function refreshNav() {
      let ansCount = 0;
      for (const it of flatItems) {
        const st = draftAnswers[it.question.id];
        const isAns = Boolean(st && st.answered);
        if (isAns) ansCount += 1;
        const btn = navButtons.get(it.question.id);
        if (btn) {
          btn.classList.toggle('is-answered', isAns);
          btn.classList.toggle('is-flagged', flaggedIds.has(it.question.id));
        }
      }
      ansCounter.textContent = `נענו: ${ansCount}/${flatItems.length}`;
    }

    flatItems.forEach((it) => {
      const nb = document.createElement('button');
      nb.type = 'button';
      nb.className = 'exam-q-num';
      nb.textContent = String(it.globalIdx + 1);
      nb.title = `שאלה ${it.globalIdx + 1} (${it.points} נק׳)`;
      nb.addEventListener('click', () => {
        const target = document.getElementById(`q-card-${it.question.id}`);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      navButtons.set(it.question.id, nb);
      navEl.appendChild(nb);
    });

    sections.forEach((sec, sIdx) => {
      const secPts = (sec.questions || []).reduce((a, q) => a + Number(q.points ?? sec.pointsPerQuestion ?? 0), 0);
      const banner = document.createElement('div');
      banner.className = 'exam-section-banner';
      banner.innerHTML = `
        <h2>${formatRtlSafeHtml(sec.title, { courseId })} (${secPts} נקודות)</h2>
        ${sec.instructions ? `<p>${formatRtlSafeHtml(sec.instructions, { courseId })}</p>` : ''}
      `;
      bodyEl.appendChild(banner);

      const secItems = flatItems.filter((x) => x.sectionIdx === sIdx);
      for (const it of secItems) {
        const qCard = renderQuestionCard(
          it.question,
          `שאלה ${it.globalIdx + 1} מתוך ${flatItems.length}`,
          null,
          () => {},
          {
            examMode: true,
            pointsLabel: `${it.points} נק׳`,
            onExamChange: (qId, state) => {
              draftAnswers[qId] = state;
              refreshNav();
            }
          }
        );

        const flagBtn = document.createElement('button');
        flagBtn.type = 'button';
        flagBtn.className = 'btn btn-ghost btn-sm';
        flagBtn.style.marginBlockStart = '0.6rem';
        flagBtn.textContent = '🚩 סמן לחזרה לפני הגשה';
        flagBtn.addEventListener('click', () => {
          if (flaggedIds.has(it.question.id)) {
            flaggedIds.delete(it.question.id);
            flagBtn.textContent = '🚩 סמן לחזרה לפני הגשה';
          } else {
            flaggedIds.add(it.question.id);
            flagBtn.textContent = '🚩 מסומן לחזרה (לחצו לביטול)';
          }
          refreshNav();
        });
        qCard.appendChild(flagBtn);
        bodyEl.appendChild(qCard);
      }
    });

    if (timed) {
      const timerEl = container.querySelector('#exam-timer-display');
      const pauseBtn = container.querySelector('#btn-pause-exam');
      pauseBtn.addEventListener('click', () => {
        paused = !paused;
        pauseBtn.textContent = paused ? 'המשך' : 'השהה';
      });
      timerId = setInterval(() => {
        if (!container.isConnected || phase !== 'running') {
          stopTimer();
          return;
        }
        if (paused) return;
        remainingSec -= 1;
        timerEl.textContent = formatClock(remainingSec);
        timerEl.classList.toggle('is-low', remainingSec <= 300);
        if (remainingSec <= 0) {
          stopTimer();
          finishExam();
        }
      }, 1000);
    }

    container.querySelector('#btn-submit-exam').addEventListener('click', () => {
      const answeredCount = flatItems.filter((it) => draftAnswers[it.question.id] && draftAnswers[it.question.id].answered).length;
      const unanswered = flatItems.length - answeredCount;
      const msg = unanswered > 0
        ? `נותרו ${unanswered} שאלות שלא נענו. להגיש את המבחן כעת ולקבל משוב מסכם?`
        : 'להגיש את המבחן ולקבל ציון ומשוב מסכם מלא?';
      helpers.askConfirm(msg, finishExam, {
        title: 'אישור הגשת מבחן',
        confirmLabel: 'הגש מבחן',
        variant: 'primary'
      });
    });
  }

  async function finishExam() {
    stopTimer();
    phase = 'review';
    container.innerHTML = `<div class="loading-state"><p>מחשב ציון ומכין משוב מסכם…</p></div>`;

    // Evaluate any Python code_runner answers in sandbox now (post-submission only!)
    for (const it of flatItems) {
      if (it.question.type === 'code_runner') {
        const st = draftAnswers[it.question.id];
        if (st && st.value && st.answered) {
          const res = await runInPythonSandbox(st.value, it.question.testCases || [], it.question.virtualFiles || {});
          if (res && !res.offline) {
            st.isCorrect = Boolean(res.ok && res.allPassed);
            codeEvalResults[it.question.id] = res;
          } else {
            codeEvalResults[it.question.id] = { offline: true, error: (res && res.error) || 'אופליין' };
          }
        } else {
          draftAnswers[it.question.id] = { value: '', isCorrect: false, answered: false, trapMessages: ['לא הוגש קוד.'] };
        }
      }
    }

    renderReview(true);
  }

  function computeScoreBreakdown() {
    let earned = 0;
    let pendingOpenCount = 0;
    const bySection = sections.map((s) => ({ title: s.title, earned: 0, possible: 0 }));
    const byTopic = new Map();

    for (const it of flatItems) {
      const q = it.question;
      const st = draftAnswers[q.id];
      bySection[it.sectionIdx].possible += it.points;

      let qEarned = 0;
      if (q.type === 'self_explain') {
        const rub = q.rubric || [];
        const ratings = selfGrades[q.id] || {};
        if (rub.length > 0 && Object.keys(ratings).length === rub.length) {
          const frac = rub.reduce((acc, r) => acc + (ratings[r.id] === 'full' ? 1 : ratings[r.id] === 'partial' ? 0.5 : 0), 0) / rub.length;
          qEarned = Number((it.points * frac).toFixed(1));
        } else {
          pendingOpenCount += 1;
        }
      } else if (st && st.isCorrect) {
        qEarned = it.points;
      }

      earned += qEarned;
      bySection[it.sectionIdx].earned += qEarned;

      const tid = q.topicId || 'general';
      if (!byTopic.has(tid)) byTopic.set(tid, { earned: 0, possible: 0 });
      byTopic.get(tid).earned += qEarned;
      byTopic.get(tid).possible += it.points;
    }

    return {
      earned: Number(earned.toFixed(1)),
      total: totalPossiblePoints,
      pendingOpenCount,
      bySection,
      byTopic
    };
  }

  function renderReview(saveInitial = false) {
    const sc = computeScoreBreakdown();
    const pct = Math.round((sc.earned / Math.max(1, sc.total)) * 100);
    const answeredCount = flatItems.filter((it) => draftAnswers[it.question.id] && draftAnswers[it.question.id].answered).length;

    if (saveInitial && sc.pendingOpenCount === 0) {
      saveExamAttempt(courseId, {
        score: sc.earned,
        totalPoints: sc.total,
        answeredCount,
        questionCount: flatItems.length
      });
    }

    const weakTopicIds = [...sc.byTopic.entries()]
      .filter(([tid, v]) => tid !== 'general' && v.possible > 0 && (v.earned / v.possible) < 0.75)
      .map(([tid]) => tid);

    container.innerHTML = `
      <section class="exam-score-hero">
        <p style="margin:0 0 0.3rem;font-weight:700;color:var(--ink-secondary);">משוב מסכם לסימולציית המבחן</p>
        <div class="exam-score-big">${sc.earned} / ${sc.total} (${pct}%)</div>
        ${sc.pendingOpenCount > 0 ? `<p class="lesson-warning" style="margin-inline:auto;max-inline-size:56ch;">יש ${sc.pendingOpenCount} שאלות פתוחות שטרם דורגו במחוון למטה — דרגו אותן כדי לעדכן את הציון הסופי.</p>` : ''}
        <div class="flashcard-controls">
          <button type="button" class="btn btn-primary" id="btn-retry-exam">סימולציה חדשה</button>
          ${weakTopicIds.length > 0 ? `<a href="#/course/${encodeURIComponent(courseId)}/topic-practice?topics=${encodeURIComponent(weakTopicIds.join(','))}" class="btn btn-secondary">🎯 תרגול הנושאים החלשים (${weakTopicIds.length})</a>` : ''}
          <a href="#/course/${encodeURIComponent(courseId)}" class="btn btn-ghost">חזרה למפת הנושאים</a>
        </div>
      </section>

      <section class="formula-section-card">
        <h2>פירוט לפי חלקי המבחן</h2>
        <div class="data-table-wrap">
          <table class="data-table">
            <thead><tr><th>חלק</th><th>ניקוד שהושג</th><th>מתוך</th></tr></thead>
            <tbody>
              ${sc.bySection.map((bs) => `
                <tr>
                  <td style="text-align:start;font-weight:700;">${formatRtlSafeHtml(bs.title, { courseId })}</td>
                  <td>${Number(bs.earned.toFixed(1))}</td>
                  <td>${bs.possible}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </section>

      <section class="formula-section-card">
        <h2>ביצוע לפי נושא</h2>
        <div class="style-chips">
          ${[...sc.byTopic.entries()].map(([tid, v]) => {
            const tObj = topicById.get(tid);
            const label = tObj ? tObj.title : 'כללי';
            const tPct = Math.round((v.earned / Math.max(1, v.possible)) * 100);
            const cls = tPct >= 80 ? 'badge-active' : tPct >= 50 ? 'badge-warn' : 'badge-err';
            return `<span class="badge ${cls}">${formatRtlSafeHtml(label, { courseId })}: ${Number(v.earned.toFixed(1))}/${v.possible} (${tPct}%)</span>`;
          }).join('')}
        </div>
      </section>

      <div id="exam-review-questions" class="unit-panel"></div>
    `;

    container.querySelector('#btn-retry-exam').addEventListener('click', () => {
      phase = 'intro';
      renderIntro();
    });

    const revWrap = container.querySelector('#exam-review-questions');
    for (const it of flatItems) {
      const q = it.question;
      const st = draftAnswers[q.id];
      const box = document.createElement('article');
      const isOk = q.type === 'self_explain' ? null : Boolean(st && st.isCorrect);
      box.className = 'question-card' + (isOk === true ? ' is-correct' : isOk === false ? ' is-wrong' : '');

      let openRubricHtml = '';
      if (q.type === 'self_explain') {
        const rub = q.rubric || [];
        const curR = selfGrades[q.id] || {};
        openRubricHtml = `
          <div class="rubric-box">
            <h4>הערכה עצמית לפי מחוון המבחן (${it.points} נק׳)</h4>
            <p class="matching-helper"><strong>התשובה שלך:</strong> ${escapeHtml((st && st.draftText) || '(לא נכתבה תשובה)')}</p>
            ${rub.map((r) => `
              <div class="rubric-item">
                <div class="rubric-item-label">${formatRtlSafeHtml(r.label, { courseId })}</div>
                <p class="rubric-model"><strong>נקודת מופת:</strong> ${formatRtlSafeHtml(r.modelPoint, { courseId })}</p>
                <div class="rubric-radios">
                  ${[
                    { v: 'full', l: 'מלא (100%)' },
                    { v: 'partial', l: 'חלקי (50%)' },
                    { v: 'missing', l: 'חסר (0%)' }
                  ].map((o) => `
                    <label>
                      <input type="radio" name="exrub-${q.id}-${r.id}" value="${o.v}" ${curR[r.id] === o.v ? 'checked' : ''} data-ex-q="${escapeHtml(q.id)}" data-ex-r="${escapeHtml(r.id)}" />
                      ${o.l}
                    </label>
                  `).join('')}
                </div>
              </div>
            `).join('')}
          </div>
        `;
      }

      const codeInfo = codeEvalResults[q.id];
      let codeHtml = '';
      if (q.type === 'code_runner') {
        if (codeInfo && codeInfo.offline) {
          codeHtml = `<p class="matching-helper">סביבת ההרצה המבודדת (Pyodide) אינה זמינה כרגע (${escapeHtml(codeInfo.error || 'אופליין')}) — השוו את הקוד שלכם מול פתרון הייחוס וההסבר למטה.</p>`;
        } else if (codeInfo && codeInfo.compileError) {
          codeHtml = `<pre class="code-block code-error" dir="ltr"><code>${escapeHtml(codeInfo.compileError)}</code></pre>`;
        } else if (codeInfo && Array.isArray(codeInfo.results) && codeInfo.results.length > 0) {
          const passedCnt = codeInfo.results.filter((r) => r.passed).length;
          const failRows = codeInfo.results
            .filter((r) => !r.passed)
            .map((r) => `<li>${escapeHtml(r.label)}: ${r.error ? escapeHtml(r.error) : `צפוי <code class="ltr-inline">${escapeHtml(r.expected)}</code>, התקבל <code class="ltr-inline">${escapeHtml(r.actual)}</code>`}</li>`)
            .join('');
          codeHtml = `<p class="matching-helper">בדיקות קוד: ${passedCnt}/${codeInfo.results.length} עברו בהצלחה.</p>${failRows ? `<ul class="matching-helper">${failRows}</ul>` : ''}`;
        }
        if (q.referenceSolution) {
          codeHtml += `<details style="margin-block:0.5rem;"><summary style="cursor:pointer;font-weight:700;">הצגת פתרון ייחוס להשוואה (לאחר הגשה)</summary><pre class="code-block" dir="ltr"><code>${escapeHtml(q.referenceSolution)}</code></pre></details>`;
        }
      }

      box.innerHTML = `
        <div class="question-meta">
          <span class="question-index">שאלה ${it.globalIdx + 1} (${formatRtlSafeHtml(it.sectionTitle, { courseId })}) · ${it.points} נק׳</span>
          <span class="badge ${isOk === true ? 'badge-active' : isOk === false ? 'badge-err' : 'badge-accent'}">${isOk === true ? '✓ נכון' : isOk === false ? '✗ שגוי / לא נענה' : 'שאלה פתוחה (מחוון)'}</span>
        </div>
        <p class="question-prompt">${formatRtlSafeHtml(q.prompt, { courseId })}</p>
        ${q.codeBlock ? `<pre class="code-block" dir="ltr"><code>${escapeHtml(q.codeBlock)}</code></pre>` : ''}
        ${codeHtml}
        ${openRubricHtml}
        <div class="feedback-banner ${isOk === true ? 'is-ok' : 'is-err'}" style="margin-block-start:0.65rem;">
          <p class="feedback-title">${isOk === true ? '✓ הסבר מלא' : 'הסבר ופתרון מומלץ'}</p>
          <p class="feedback-body">${formatRtlSafeHtml(isOk === true ? q.correctFeedback : q.wrongFeedback, { courseId })}</p>
          ${q.remediation ? `
            <div class="remediation-box">
              <h4>💡 הסבר נוסף ודוגמה חלופית</h4>
              <p>${formatRtlSafeHtml(q.remediation.explanation, { courseId })}</p>
              <p><strong>דוגמה:</strong> ${formatRtlSafeHtml(q.remediation.example, { courseId })}</p>
            </div>
          ` : ''}
        </div>
      `;
      revWrap.appendChild(box);
    }

    revWrap.querySelectorAll('input[data-ex-q]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const qid = inp.dataset.exQ;
        const rid = inp.dataset.exR;
        if (!selfGrades[qid]) selfGrades[qid] = {};
        selfGrades[qid][rid] = inp.value;
        const updated = computeScoreBreakdown();
        if (updated.pendingOpenCount === 0) {
          saveExamAttempt(courseId, {
            score: updated.earned,
            totalPoints: updated.total,
            answeredCount,
            questionCount: flatItems.length
          });
        }
        renderReview(false);
      });
    });
  }

  renderIntro();
}
