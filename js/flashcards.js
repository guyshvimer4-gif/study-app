import { escapeHtml, formatRtlSafeHtml } from './bidi.js';
import { loadFlashcardState, rateFlashcard, resetFlashcards } from './storage.js';
import { shuffleArray } from './questions.js';

function buildGlossaryCards(glossaryData) {
  const chapters = [];
  const cards = [];
  if (!glossaryData || !Array.isArray(glossaryData.chapters)) {
    return { chapters, cards };
  }
  for (const ch of glossaryData.chapters) {
    let count = 0;
    for (const blk of ch.blocks || []) {
      if (blk.type !== 'table') continue;
      for (const row of blk.rows || []) {
        if (!row.isTerm || !row.id || !row.term || !row.explanation) continue;
        const term = String(row.term).trim();
        const sub = String(row.subTerm || '').trim();
        const front = (sub && !term.includes(sub)) ? `${term} (${sub})` : term;
        cards.push({
          id: row.id,
          topicId: ch.id,
          front,
          back: String(row.explanation).trim(),
          provenance: ch.title
        });
        count += 1;
      }
    }
    if (count > 0) {
      chapters.push({ id: ch.id, title: ch.title, count });
    }
  }
  return { chapters, cards };
}

export function renderFlashcardsView(container, courseIndex, topicsData, flashcardsData, queryParams, helpers, glossaryData = null) {
  const courseId = courseIndex.courseId || courseIndex.code;
  const cidEnc = encodeURIComponent(courseId);
  const courseCards = (flashcardsData && flashcardsData.cards) || [];
  const courseTopics = (topicsData && topicsData.topics) || [];

  const { chapters: glossaryChapters, cards: glossaryCards } = buildGlossaryCards(glossaryData);
  const hasGlossary = glossaryCards.length > 0;

  const reqSource = (queryParams && queryParams.get('source')) || '';
  let activeSource = (reqSource === 'glossary' && hasGlossary) ? 'glossary' : 'course';

  const topicById = new Map(courseTopics.map((t) => [t.id, t]));
  const chapterById = new Map(glossaryChapters.map((c) => [c.id, c]));

  const initialTopic = (queryParams && queryParams.get('topic')) || 'all';
  const initialChapter = (queryParams && queryParams.get('chapter')) || 'all';

  let activeTopicId = initialTopic && (initialTopic === 'all' || topicById.has(initialTopic)) ? initialTopic : 'all';
  let activeChapterId = initialChapter && (initialChapter === 'all' || chapterById.has(initialChapter)) ? initialChapter : 'all';

  let queueMode = 'due'; // 'due' | 'all'
  let sessionQueue = [];
  let queueIndex = 0;
  let isFlipped = false;
  let showHint = false;
  let lastActionNote = '';
  let sessionReviewed = 0;
  let sessionKnew = 0;
  let keyHandler = null;

  function getActivePool() {
    if (activeSource === 'glossary') {
      const scoped = activeChapterId === 'all'
        ? glossaryCards
        : glossaryCards.filter((c) => c.topicId === activeChapterId);
      return { all: glossaryCards, scoped, activeFilterId: activeChapterId };
    }
    const scoped = activeTopicId === 'all'
      ? courseCards
      : courseCards.filter((c) => c.topicId === activeTopicId);
    return { all: courseCards, scoped, activeFilterId: activeTopicId };
  }

  function isCardDue(cardState, nowMs) {
    if (!cardState) return true;
    if (!cardState.dueAt) return true;
    return Date.parse(cardState.dueAt) <= nowMs;
  }

  function buildQueue() {
    const state = loadFlashcardState(courseId);
    const nowMs = Date.now();
    const { scoped } = getActivePool();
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
      const insertAt = Math.min(sessionQueue.length, queueIndex + 3);
      sessionQueue.splice(insertAt, 0, card);
      queueIndex += 1;
    }
    isFlipped = false;
    showHint = false;
    render();
  }

  function syncUrlState() {
    const params = new URLSearchParams();
    if (activeSource === 'glossary') {
      params.set('source', 'glossary');
      if (activeChapterId !== 'all') params.set('chapter', activeChapterId);
    } else if (activeTopicId !== 'all') {
      params.set('topic', activeTopicId);
    }
    const qs = params.toString();
    const nextHash = `#/course/${cidEnc}/flashcards${qs ? `?${qs}` : ''}`;
    if (window.location.hash !== nextHash) {
      history.replaceState(null, '', nextHash);
    }
  }

  function render() {
    cleanupKeyListener();
    const state = loadFlashcardState(courseId);
    const nowMs = Date.now();
    const { all, scoped, activeFilterId } = getActivePool();
    const isGlossary = activeSource === 'glossary';

    const dueCount = scoped.filter((c) => isCardDue(state[c.id], nowMs)).length;
    const masteredCount = scoped.filter((c) => state[c.id] && state[c.id].box >= 3).length;
    const learningCount = scoped.filter((c) => state[c.id] && state[c.id].box > 0 && state[c.id].box < 3).length;
    const newCount = scoped.filter((c) => !state[c.id]).length;

    const currentCard = sessionQueue[queueIndex] || null;
    const currentGroupTitle = currentCard
      ? (isGlossary
          ? (chapterById.get(currentCard.topicId)?.title || '')
          : (topicById.get(currentCard.topicId)?.title || ''))
      : '';
    const cardMem = currentCard ? state[currentCard.id] : null;
    const scopeNoun = isGlossary ? 'בפרק' : 'בנושא';

    container.innerHTML = `
      <section class="hero-banner">
        <div class="cmd-hero-top">
          <div>
            <h1>${isGlossary ? '📕 תרגול מילון מושגים בחזרה מרווחת' : '🃏 כרטיסיות שינון בחזרה מרווחת'} — ${escapeHtml(courseIndex.name)}</h1>
            <p class="hero-lead">${isGlossary ? 'בחרו פרק ממילון המושגים או תרגלו את כולו.' : 'סננו לפי נושא,'} הפכו את הכרטיסייה וסמנו <strong>ידעתי</strong> (המרווח גדל: 1 ← 3 ← 7 ← 14 ← 30 ימים) או <strong>לא ידעתי</strong> (חוזרת מיד לחיזוק). קיצורי מקלדת: <code class="ltr-inline">Space</code> להפוך, <code class="ltr-inline">1</code> לא ידעתי, <code class="ltr-inline">2</code> ידעתי.</p>
          </div>
          ${hasGlossary ? `
            <div class="cmd-mode-switch fc-source-switch" role="tablist" aria-label="מקור כרטיסיות">
              <button type="button" role="tab" aria-selected="${!isGlossary}" class="cmd-mode-btn ${!isGlossary ? 'is-active' : ''}" data-fc-source="course">🃏 כרטיסיות הקורס (${courseCards.length})</button>
              <button type="button" role="tab" aria-selected="${isGlossary}" class="cmd-mode-btn ${isGlossary ? 'is-active' : ''}" data-fc-source="glossary">📕 מילון מושגים (${glossaryCards.length})</button>
            </div>
          ` : ''}
        </div>
        ${isGlossary ? `
          <div style="margin-block-start:0.65rem;">
            <a href="#/course/${cidEnc}/glossary" class="btn btn-secondary btn-sm">← חזרה למילון המושגים</a>
          </div>
        ` : ''}
      </section>

      <div class="flashcard-stage">
        <div class="filter-pills-row" role="group" aria-label="${isGlossary ? 'סינון מושגים לפי פרק' : 'סינון כרטיסיות לפי נושא'}">
          ${isGlossary ? `
            <button type="button" class="filter-pill-btn ${activeChapterId === 'all' ? 'is-active' : ''}" data-fc-chapter="all">כל המילון (${all.length})</button>
            ${glossaryChapters.map((ch) => `
              <button type="button" class="filter-pill-btn ${activeChapterId === ch.id ? 'is-active' : ''}" data-fc-chapter="${escapeHtml(ch.id)}">${escapeHtml(ch.title)} (${ch.count})</button>
            `).join('')}
          ` : `
            <button type="button" class="filter-pill-btn ${activeTopicId === 'all' ? 'is-active' : ''}" data-fc-topic="all">כל הקורס (${all.length})</button>
            ${courseTopics.map((t) => {
              const cnt = courseCards.filter((c) => c.topicId === t.id).length;
              if (cnt === 0) return '';
              return `<button type="button" class="filter-pill-btn ${activeTopicId === t.id ? 'is-active' : ''}" data-fc-topic="${escapeHtml(t.id)}">${formatRtlSafeHtml(t.title, { courseId })} (${cnt})</button>`;
            }).join('')}
          `}
        </div>

        <div class="topic-toolbar" style="margin-block-end:0.9rem;">
          <div class="topic-toolbar-actions">
            <button type="button" class="btn ${queueMode === 'due' ? 'btn-primary' : 'btn-secondary'} btn-sm" id="btn-fc-mode-due">לחזרה עכשיו (${dueCount})</button>
            <button type="button" class="btn ${queueMode === 'all' ? 'btn-primary' : 'btn-secondary'} btn-sm" id="btn-fc-mode-all">כל הכרטיסיות ${scopeNoun} (${scoped.length})</button>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-fc-reset">איפוס תזמון ${scopeNoun}</button>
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
              <span>${isGlossary ? escapeHtml(currentGroupTitle) : formatRtlSafeHtml(currentGroupTitle, { courseId })}</span>
              <span>כרטיסייה ${queueIndex + 1} מתוך ${sessionQueue.length} · ${cardMem ? `תיבה ${cardMem.box}/5` : 'חדשה'}</span>
            </div>
            <div>
              <p class="flashcard-front-text">${isGlossary ? escapeHtml(currentCard.front) : formatRtlSafeHtml(currentCard.front, { courseId })}</p>
              ${!isFlipped && currentCard.hint && showHint ? `<p class="pitfall-box" style="margin-block-start:0.65rem;"><strong>רמז:</strong> ${formatRtlSafeHtml(currentCard.hint, { courseId })}</p>` : ''}
              ${isFlipped ? `
                <div class="flashcard-back-box">
                  <strong>${isGlossary ? 'הסבר מהמילון:' : 'תשובה והסבר:'}</strong>
                  <p style="margin:0.35rem 0 0;white-space:pre-line;">${isGlossary ? escapeHtml(currentCard.back) : formatRtlSafeHtml(currentCard.back, { courseId })}</p>
                </div>
              ` : ''}
            </div>
            <div class="flashcard-face-tag">
              <span>${currentCard.provenance ? `מקור: ${isGlossary ? escapeHtml(currentCard.provenance) : formatRtlSafeHtml(currentCard.provenance, { courseId })}` : ''}</span>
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
            <h2>🎉 סיימתם את כל הכרטיסיות המתוזמנות ${activeFilterId === 'all' ? (isGlossary ? 'במילון' : 'בקורס') : (isGlossary ? 'בפרק זה' : 'בנושא זה')}!</h2>
            <p>${sessionReviewed > 0 ? `בסשן הזה עברתם על ${sessionReviewed} כרטיסיות (${sessionKnew} סומנו "ידעתי").` : 'אין כרגע כרטיסיות שמועדן הגיע.'}</p>
            <div class="flashcard-controls">
              <button type="button" class="btn btn-primary" id="btn-fc-practice-all">תרגול חוזר על כל הכרטיסיות (${scoped.length})</button>
              ${isGlossary ? `<a href="#/course/${cidEnc}/glossary" class="btn btn-secondary">חזרה למילון המושגים</a>` : `<a href="#/course/${cidEnc}" class="btn btn-secondary">חזרה למפת הנושאים</a>`}
            </div>
          </section>
        `}
      </div>
    `;

    container.querySelectorAll('[data-fc-source]').forEach((b) => {
      b.addEventListener('click', () => {
        const nextSrc = b.dataset.fcSource;
        if (nextSrc !== activeSource && (nextSrc === 'course' || hasGlossary)) {
          activeSource = nextSrc;
          lastActionNote = '';
          syncUrlState();
          buildQueue();
          render();
        }
      });
    });

    container.querySelectorAll('[data-fc-topic]').forEach((b) => {
      b.addEventListener('click', () => {
        activeTopicId = b.dataset.fcTopic;
        lastActionNote = '';
        syncUrlState();
        buildQueue();
        render();
      });
    });

    container.querySelectorAll('[data-fc-chapter]').forEach((b) => {
      b.addEventListener('click', () => {
        activeChapterId = b.dataset.fcChapter;
        lastActionNote = '';
        syncUrlState();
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
        resetFlashcards(courseId, scoped.map((c) => c.id));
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
