import { escapeHtml, formatRtlSafeHtml } from './bidi.js';
import { loadFlashcardState, rateFlashcard, resetFlashcards } from './storage.js';
import { shuffleArray } from './questions.js';

export function renderFlashcardsView(container, courseIndex, topicsData, flashcardsData, queryParams, helpers) {
  const courseId = courseIndex.courseId || courseIndex.code;
  const allCards = (flashcardsData && flashcardsData.cards) || [];
  const topics = (topicsData && topicsData.topics) || [];
  const topicById = new Map(topics.map((t) => [t.id, t]));

  const initialTopic = (queryParams && queryParams.get('topic')) || 'all';
  let activeTopicId = initialTopic && (initialTopic === 'all' || topicById.has(initialTopic)) ? initialTopic : 'all';
  let queueMode = 'due'; // 'due' | 'all'
  let sessionQueue = [];
  let queueIndex = 0;
  let isFlipped = false;
  let showHint = false;
  let lastActionNote = '';
  let sessionReviewed = 0;
  let sessionKnew = 0;
  let keyHandler = null;

  function isCardDue(cardState, nowMs) {
    if (!cardState) return true;
    if (!cardState.dueAt) return true;
    return Date.parse(cardState.dueAt) <= nowMs;
  }

  function buildQueue() {
    const state = loadFlashcardState(courseId);
    const nowMs = Date.now();
    const scoped = activeTopicId === 'all'
      ? allCards
      : allCards.filter((c) => c.topicId === activeTopicId);
    const dueCards = scoped.filter((c) => isCardDue(state[c.id], nowMs));
    sessionQueue = shuffleArray(queueMode === 'due' ? dueCards : scoped);
    queueIndex = 0;
    isFlipped = false;
    showHint = false;
    sessionReviewed = 0;
    sessionKnew = 0;
  }

  function cleanupKeyListener() {
    if (keyHandler) {
      window.removeEventListener('keydown', keyHandler);
      keyHandler = null;
    }
  }

  function handleRate(knew) {
    const card = sessionQueue[queueIndex];
    if (!card) return;
    const { cardState } = rateFlashcard(courseId, card.id, knew);
    sessionReviewed += 1;
    if (knew) {
      sessionKnew += 1;
      lastActionNote = `✓ סומן "ידעתי" — הכרטיסייה תחזור בעוד ${cardState.intervalDays} ${cardState.intervalDays === 1 ? 'יום' : 'ימים'} (תיבה ${cardState.box}/5).`;
      queueIndex += 1;
    } else {
      lastActionNote = '✗ סומן "לא ידעתי" — הכרטיסייה שובצה לחזרה קרובה באותו סשן ותישאר לתרגול היום.';
      // Re-insert 2–3 cards later in the current session
      const insertAt = Math.min(sessionQueue.length, queueIndex + 3);
      sessionQueue.splice(insertAt, 0, card);
      queueIndex += 1;
    }
    isFlipped = false;
    showHint = false;
    render();
  }

  function render() {
    cleanupKeyListener();
    const state = loadFlashcardState(courseId);
    const nowMs = Date.now();
    const scoped = activeTopicId === 'all'
      ? allCards
      : allCards.filter((c) => c.topicId === activeTopicId);

    const dueCount = scoped.filter((c) => isCardDue(state[c.id], nowMs)).length;
    const masteredCount = scoped.filter((c) => state[c.id] && state[c.id].box >= 3).length;
    const learningCount = scoped.filter((c) => state[c.id] && state[c.id].box > 0 && state[c.id].box < 3).length;
    const newCount = scoped.filter((c) => !state[c.id]).length;

    const currentCard = sessionQueue[queueIndex] || null;
    const currentTopicTitle = currentCard && topicById.get(currentCard.topicId)
      ? topicById.get(currentCard.topicId).title
      : '';
    const cardMem = currentCard ? state[currentCard.id] : null;

    container.innerHTML = `
      <section class="hero-banner">
        <h1>🃏 כרטיסיות שינון בחזרה מרווחת — ${escapeHtml(courseIndex.name)}</h1>
        <p class="hero-lead">סננו לפי נושא, הפכו את הכרטיסייה וסמנו <strong>ידעתי</strong> (המרווח גדל: 1 ← 3 ← 7 ← 14 ← 30 ימים) או <strong>לא ידעתי</strong> (חוזרת מיד לחיזוק). קיצורי מקלדת: <code class="ltr-inline">Space</code> להפוך, <code class="ltr-inline">1</code> לא ידעתי, <code class="ltr-inline">2</code> ידעתי.</p>
      </section>

      <div class="flashcard-stage">
        <div class="filter-pills-row" role="group" aria-label="סינון כרטיסיות לפי נושא">
          <button type="button" class="filter-pill-btn ${activeTopicId === 'all' ? 'is-active' : ''}" data-fc-topic="all">כל הקורס (${allCards.length})</button>
          ${topics.map((t) => {
            const cnt = allCards.filter((c) => c.topicId === t.id).length;
            if (cnt === 0) return '';
            return `<button type="button" class="filter-pill-btn ${activeTopicId === t.id ? 'is-active' : ''}" data-fc-topic="${escapeHtml(t.id)}">${formatRtlSafeHtml(t.title, { courseId })} (${cnt})</button>`;
          }).join('')}
        </div>

        <div class="topic-toolbar" style="margin-block-end:0.9rem;">
          <div class="topic-toolbar-actions">
            <button type="button" class="btn ${queueMode === 'due' ? 'btn-primary' : 'btn-secondary'} btn-sm" id="btn-fc-mode-due">לחזרה עכשיו (${dueCount})</button>
            <button type="button" class="btn ${queueMode === 'all' ? 'btn-primary' : 'btn-secondary'} btn-sm" id="btn-fc-mode-all">כל הכרטיסיות בנושא (${scoped.length})</button>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-fc-reset">איפוס תזמון בנושא</button>
        </div>

        <div class="flashcard-stats-grid">
          <div class="metric-card"><div class="metric-label">לחזרה היום</div><div class="metric-val">${dueCount}</div></div>
          <div class="metric-card"><div class="metric-label">שליטה (תיבה 3+)</div><div class="metric-val">${masteredCount}</div></div>
          <div class="metric-card"><div class="metric-label">בתהליך חיזוק</div><div class="metric-val">${learningCount}</div></div>
          <div class="metric-card"><div class="metric-label">חדשות</div><div class="metric-val">${newCount}</div></div>
        </div>

        ${lastActionNote ? `<p class="matching-helper" role="status" aria-live="polite" style="margin-block-end:0.75rem;">${escapeHtml(lastActionNote)}</p>` : ''}

        ${currentCard ? `
          <div class="flashcard-card ${isFlipped ? 'is-flipped' : ''}" id="flashcard-surface" tabindex="0" role="button" aria-label="לחצו להפיכת הכרטיסייה">
            <div class="flashcard-face-tag">
              <span>${formatRtlSafeHtml(currentTopicTitle, { courseId })}</span>
              <span>כרטיסייה ${queueIndex + 1} מתוך ${sessionQueue.length} · ${cardMem ? `תיבה ${cardMem.box}/5` : 'חדשה'}</span>
            </div>
            <div>
              <p class="flashcard-front-text">${formatRtlSafeHtml(currentCard.front, { courseId })}</p>
              ${!isFlipped && currentCard.hint && showHint ? `<p class="pitfall-box" style="margin-block-start:0.65rem;"><strong>רמז:</strong> ${formatRtlSafeHtml(currentCard.hint, { courseId })}</p>` : ''}
              ${isFlipped ? `
                <div class="flashcard-back-box">
                  <strong>תשובה והסבר:</strong>
                  <p style="margin:0.35rem 0 0;">${formatRtlSafeHtml(currentCard.back, { courseId })}</p>
                </div>
              ` : ''}
            </div>
            <div class="flashcard-face-tag">
              <span>${currentCard.provenance ? `מקור: ${formatRtlSafeHtml(currentCard.provenance, { courseId })}` : ''}</span>
              <span>${isFlipped ? 'בחרו אם ידעתם למטה' : 'לחצו על הכרטיסייה או על Space להצגת התשובה'}</span>
            </div>
          </div>

          <div class="flashcard-controls">
            ${!isFlipped ? `
              ${currentCard.hint && !showHint ? `<button type="button" class="btn btn-ghost" id="btn-fc-hint">💡 הצג רמז</button>` : ''}
              <button type="button" class="btn btn-primary btn-lg" id="btn-fc-flip">הצג תשובה (Space)</button>
            ` : `
              <button type="button" class="btn btn-didnt-know btn-lg" id="btn-fc-didnt">✗ לא ידעתי — החזר לחיזוק (1)</button>
              <button type="button" class="btn btn-knew btn-lg" id="btn-fc-knew">✓ ידעתי — הארך מרווח (2)</button>
            `}
          </div>
        ` : `
          <section class="exam-score-hero">
            <h2>🎉 סיימתם את כל הכרטיסיות המתוזמנות ${activeTopicId === 'all' ? 'בקורס' : 'בנושא זה'}!</h2>
            <p>${sessionReviewed > 0 ? `בסשן הזה עברתם על ${sessionReviewed} כרטיסיות (${sessionKnew} סומנו "ידעתי").` : 'אין כרגע כרטיסיות שמועדן הגיע.'}</p>
            <div class="flashcard-controls">
              <button type="button" class="btn btn-primary" id="btn-fc-practice-all">תרגול חוזר על כל הכרטיסיות (${scoped.length})</button>
              <a href="#/course/${encodeURIComponent(courseId)}" class="btn btn-secondary">חזרה למפת הנושאים</a>
            </div>
          </section>
        `}
      </div>
    `;

    container.querySelectorAll('[data-fc-topic]').forEach((b) => {
      b.addEventListener('click', () => {
        activeTopicId = b.dataset.fcTopic;
        lastActionNote = '';
        buildQueue();
        render();
      });
    });

    container.querySelector('#btn-fc-mode-due').addEventListener('click', () => {
      queueMode = 'due';
      lastActionNote = '';
      buildQueue();
      render();
    });
    container.querySelector('#btn-fc-mode-all').addEventListener('click', () => {
      queueMode = 'all';
      lastActionNote = '';
      buildQueue();
      render();
    });
    container.querySelector('#btn-fc-reset').addEventListener('click', () => {
      helpers.askConfirm('לאפס את תזמון החזרה המרווחת לכרטיסיות המוצגות?', () => {
        resetFlashcards(courseId, activeTopicId === 'all' ? null : scoped.map((c) => c.id));
        lastActionNote = 'התזמון אופס בהצלחה.';
        buildQueue();
        render();
      });
    });

    const practiceAllBtn = container.querySelector('#btn-fc-practice-all');
    if (practiceAllBtn) {
      practiceAllBtn.addEventListener('click', () => {
        queueMode = 'all';
        lastActionNote = '';
        buildQueue();
        render();
      });
    }

    const surface = container.querySelector('#flashcard-surface');
    if (surface) {
      surface.addEventListener('click', () => {
        if (!isFlipped) { isFlipped = true; render(); }
      });
    }
    const hintBtn = container.querySelector('#btn-fc-hint');
    if (hintBtn) hintBtn.addEventListener('click', () => { showHint = true; render(); });
    const flipBtn = container.querySelector('#btn-fc-flip');
    if (flipBtn) flipBtn.addEventListener('click', () => { isFlipped = true; render(); });
    const knewBtn = container.querySelector('#btn-fc-knew');
    if (knewBtn) knewBtn.addEventListener('click', () => handleRate(true));
    const didntBtn = container.querySelector('#btn-fc-didnt');
    if (didntBtn) didntBtn.addEventListener('click', () => handleRate(false));

    if (currentCard) {
      keyHandler = (e) => {
        if (!container.isConnected || !document.getElementById('flashcard-surface')) {
          cleanupKeyListener();
          return;
        }
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
        if (e.code === 'Space' || e.key === 'Enter') {
          if (!isFlipped) {
            e.preventDefault();
            isFlipped = true;
            render();
          }
        } else if (isFlipped && e.key === '1') {
          e.preventDefault();
          handleRate(false);
        } else if (isFlipped && e.key === '2') {
          e.preventDefault();
          handleRate(true);
        }
      };
      window.addEventListener('keydown', keyHandler);
    }
  }

  buildQueue();
  render();
}
