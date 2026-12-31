import { escapeHtml } from './bidi.js';

function renderColoredRuns(runs) {
  return (runs || []).map((run) => {
    const role = run.c === 'n' || run.c === 'v' || run.c === 'c' ? run.c : 's';
    return `<span class="cmd-tok-${role}">${escapeHtml(run.t || '')}</span>`;
  }).join('');
}

function renderColoredLines(lines) {
  if (!Array.isArray(lines) || lines.length === 0) return '';
  return lines
    .map((line) => `<div class="cmd-code-line" dir="ltr">${renderColoredRuns(line)}</div>`)
    .join('');
}

function linesToPlainText(lines) {
  return (lines || [])
    .map((line) => (line || []).map((r) => r.t || '').join(''))
    .join('\n');
}

function normalizeQuery(raw) {
  return String(raw || '').trim().toLowerCase();
}

export function renderCommandGuideView(container, courseIndex, guideData, queryParams) {
  const courseId = courseIndex.courseId || courseIndex.code;
  const modes = (guideData && guideData.modes) || {};
  const hasLessons = Boolean(modes.by_lessons);
  const hasTopics = Boolean(modes.by_topics);

  if (!hasLessons && !hasTopics) {
    container.innerHTML = `
      <section class="hero-banner">
        <h1>📖 מדריך פקודות — ${escapeHtml(courseIndex.name)}</h1>
        <p class="hero-lead">לא נמצאו נתוני מדריך פקודות לקורס זה.</p>
      </section>
    `;
    return;
  }

  const reqMode = queryParams && queryParams.get('mode');
  let activeMode = (reqMode === 'by_topics' && hasTopics)
    ? 'by_topics'
    : (reqMode === 'by_lessons' && hasLessons)
      ? 'by_lessons'
      : (guideData.defaultMode && modes[guideData.defaultMode] ? guideData.defaultMode : (hasLessons ? 'by_lessons' : 'by_topics'));

  let searchQuery = '';

  function buildSearchIndex(modeObj) {
    const indexedSections = (modeObj.sections || []).map((sec) => {
      const blocks = (sec.blocks || []).map((blk) => {
        if (blk.type === 'table') {
          const rows = (blk.rows || []).map((row) => ({
            ...row,
            _searchText: (
              linesToPlainText(row.cmd) + '\n' +
              (row.desc || '') + '\n' +
              linesToPlainText(row.example) + '\n' +
              (sec.title || '')
            ).toLowerCase()
          }));
          return { ...blk, rows };
        }
        if (blk.type === 'code_block') {
          return {
            ...blk,
            _searchText: (linesToPlainText(blk.lines) + '\n' + (sec.title || '')).toLowerCase()
          };
        }
        return {
          ...blk,
          _searchText: ((blk.text || '') + '\n' + (sec.title || '')).toLowerCase()
        };
      });
      return { ...sec, blocks };
    });
    return indexedSections;
  }

  const indexedByMode = {};
  if (hasLessons) indexedByMode.by_lessons = buildSearchIndex(modes.by_lessons);
  if (hasTopics) indexedByMode.by_topics = buildSearchIndex(modes.by_topics);

  function renderFull() {
    const modeObj = modes[activeMode];
    const otherMode = activeMode === 'by_lessons' ? 'by_topics' : 'by_lessons';
    const otherObj = modes[otherMode];
    const modeLabel = activeMode === 'by_lessons' ? 'לפי שיעורים' : 'לפי נושאים';
    const otherLabel = otherMode === 'by_lessons' ? 'לפי שיעורים' : 'לפי נושאים';
    const quickNavTitle = activeMode === 'by_lessons' ? 'ניווט מהיר לפי שיעור:' : 'ניווט מהיר לפי נושא:';

    container.innerHTML = `
      <section class="hero-banner cmd-hero" id="cmd-guide-top">
        <div class="cmd-hero-top">
          <div>
            <h1>📖 ${escapeHtml(modeObj.title || `מדריך פקודות — ${courseIndex.name}`)}</h1>
            <p class="hero-lead">${escapeHtml(courseIndex.name)} (<span class="ltr-inline">${escapeHtml(courseIndex.code)}</span>) · ${escapeHtml(modeLabel)} · ${modeObj.commandCount || 0} פקודות${modeObj.codeBlockCount ? ` · ${modeObj.codeBlockCount} תבניות קוד` : ''}</p>
          </div>
          <div class="cmd-mode-switch" role="tablist" aria-label="תצוגת מדריך פקודות">
            ${hasLessons ? `<button type="button" role="tab" aria-selected="${activeMode === 'by_lessons'}" class="cmd-mode-btn ${activeMode === 'by_lessons' ? 'is-active' : ''}" data-cmd-mode="by_lessons">📚 לפי שיעורים</button>` : ''}
            ${hasTopics ? `<button type="button" role="tab" aria-selected="${activeMode === 'by_topics'}" class="cmd-mode-btn ${activeMode === 'by_topics' ? 'is-active' : ''}" data-cmd-mode="by_topics">🗂 לפי נושאים</button>` : ''}
          </div>
        </div>

        ${(modeObj.introNotes || []).length > 0 ? `
          <div class="cmd-intro-notes">
            ${modeObj.introNotes.map((n) => `<p>${escapeHtml(n)}</p>`).join('')}
          </div>
        ` : ''}

        <div class="cmd-legend-bar" aria-label="מקרא צבעי תחביר">
          <span class="cmd-legend-chip"><span class="cmd-swatch cmd-swatch-s" aria-hidden="true"></span><strong class="cmd-tok-s">שחור:</strong> תחביר קבוע</span>
          <span class="cmd-legend-chip"><span class="cmd-swatch cmd-swatch-n" aria-hidden="true"></span><strong class="cmd-tok-n">ירוק:</strong> שמות לבחירה</span>
          <span class="cmd-legend-chip"><span class="cmd-swatch cmd-swatch-v" aria-hidden="true"></span><strong class="cmd-tok-v">כחול:</strong> ערכים לדוגמה</span>
          <span class="cmd-legend-chip"><span class="cmd-swatch cmd-swatch-c" aria-hidden="true"></span><strong class="cmd-tok-c">אפור:</strong> הערות ופלט</span>
        </div>

        <div class="cmd-download-bar">
          <a href="${escapeHtml(modeObj.downloadPath)}" download="${escapeHtml(modeObj.downloadFilename)}" class="btn btn-primary btn-sm" id="btn-cmd-download-active">
            ⬇ הורדת קובץ Word (${escapeHtml(modeLabel)})
          </a>
          ${otherObj ? `
            <a href="${escapeHtml(otherObj.downloadPath)}" download="${escapeHtml(otherObj.downloadFilename)}" class="btn btn-secondary btn-sm" id="btn-cmd-download-alt">
              ⬇ הורדת קובץ Word (${escapeHtml(otherLabel)})
            </a>
          ` : ''}
        </div>
      </section>

      <section class="cmd-controls-card" aria-label="חיפוש וניווט מהיר במדריך">
        <div class="cmd-search-row">
          <label for="cmd-search-input" class="sr-only">חיפוש פקודה, תיאור או דוגמה</label>
          <input
            type="search"
            id="cmd-search-input"
            class="cmd-search-input"
            placeholder="חיפוש פקודה, תיאור או דוגמה (למשל filter, mean, split, open)..."
            value="${escapeHtml(searchQuery)}"
            autocomplete="off"
          />
          <button type="button" id="cmd-search-clear" class="btn btn-ghost btn-sm" ${searchQuery ? '' : 'hidden'}>✕ ניקוי</button>
          <span id="cmd-search-stats" class="cmd-search-stats" role="status" aria-live="polite"></span>
        </div>

        <div class="cmd-quicknav-wrap">
          <span class="cmd-quicknav-label">${escapeHtml(quickNavTitle)}</span>
          <div class="cmd-quicknav-pills" id="cmd-quicknav-pills">
            ${(modeObj.sections || []).map((sec) => `
              <button type="button" class="cmd-nav-pill" data-jump-sec="${escapeHtml(sec.id)}">
                ${escapeHtml(sec.title)}
              </button>
            `).join('')}
          </div>
        </div>
      </section>

      <div id="cmd-sections-wrap" class="cmd-sections-wrap"></div>
    `;

    // Wire mode switch buttons
    container.querySelectorAll('[data-cmd-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.getAttribute('data-cmd-mode');
        if (nextMode && modes[nextMode] && nextMode !== activeMode) {
          activeMode = nextMode;
          const nextHash = `#/course/${encodeURIComponent(courseId)}/command-guide?mode=${encodeURIComponent(activeMode)}`;
          if (window.location.hash !== nextHash) {
            history.replaceState(null, '', nextHash);
          }
          renderFull();
        }
      });
    });

    // Wire search input
    const searchInput = container.querySelector('#cmd-search-input');
    const clearBtn = container.querySelector('#cmd-search-clear');
    searchInput.addEventListener('input', () => {
      searchQuery = searchInput.value;
      clearBtn.hidden = !searchQuery.trim();
      renderSectionsOnly();
    });
    clearBtn.addEventListener('click', () => {
      searchQuery = '';
      searchInput.value = '';
      clearBtn.hidden = true;
      renderSectionsOnly();
      searchInput.focus();
    });

    // Wire quick-nav jumps
    container.querySelectorAll('[data-jump-sec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const secId = btn.getAttribute('data-jump-sec');
        let target = document.getElementById(`cmd-sec-${secId}`);
        if (!target && searchQuery.trim()) {
          // Clear active filter so the requested section becomes visible before jumping
          searchQuery = '';
          searchInput.value = '';
          clearBtn.hidden = true;
          renderSectionsOnly();
          target = document.getElementById(`cmd-sec-${secId}`);
        }
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });

    renderSectionsOnly();
  }

  function renderSectionsOnly() {
    const modeObj = modes[activeMode];
    const sections = indexedByMode[activeMode] || [];
    const wrap = container.querySelector('#cmd-sections-wrap');
    const statsEl = container.querySelector('#cmd-search-stats');
    const q = normalizeQuery(searchQuery);
    const terms = q ? q.split(/\s+/).filter(Boolean) : [];
    const matchesTerms = (haystack) => terms.every((t) => haystack.includes(t));

    let totalRows = 0;
    let shownRows = 0;
    let shownSections = 0;
    const htmlParts = [];

    for (const sec of sections) {
      const secBlockParts = [];
      let secHasMatch = false;
      let lastPendingSubheading = null;
      let lastPendingProse = [];

      const flushPendingHeaders = () => {
        if (lastPendingSubheading) {
          const tag = lastPendingSubheading.level === 3 ? 'h4' : 'h3';
          secBlockParts.push(`<${tag} class="cmd-subheading cmd-sub-lvl-${lastPendingSubheading.level || 2}">${escapeHtml(lastPendingSubheading.text)}</${tag}>`);
          lastPendingSubheading = null;
        }
        if (lastPendingProse.length > 0) {
          for (const p of lastPendingProse) {
            secBlockParts.push(`<p class="${p.type === 'footnote' ? 'cmd-footnote' : 'cmd-prose'}">${escapeHtml(p.text)}</p>`);
          }
          lastPendingProse = [];
        }
      };

      for (const blk of sec.blocks || []) {
        if (blk.type === 'table') {
          const allRows = blk.rows || [];
          totalRows += allRows.length;
          const filteredRows = terms.length > 0
            ? allRows.filter((r) => matchesTerms(r._searchText))
            : allRows;

          if (filteredRows.length > 0) {
            shownRows += filteredRows.length;
            secHasMatch = true;
            flushPendingHeaders();
            const headers = blk.headers || ['פקודה', 'מה היא עושה', 'דוגמה'];
            secBlockParts.push(`
              <div class="cmd-table-wrap">
                <table class="cmd-table">
                  <thead>
                    <tr>
                      <th scope="col" class="cmd-th-cmd">${escapeHtml(headers[0] || 'פקודה')}</th>
                      <th scope="col" class="cmd-th-desc">${escapeHtml(headers[1] || 'מה היא עושה')}</th>
                      <th scope="col" class="cmd-th-example">${escapeHtml(headers[2] || 'דוגמה')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${filteredRows.map((row) => `
                      <tr>
                        <td class="cmd-col-cmd" data-col-label="${escapeHtml(headers[0] || 'פקודה')}">
                          <div class="cmd-code-scroll" dir="ltr">${renderColoredLines(row.cmd)}</div>
                        </td>
                        <td class="cmd-col-desc" data-col-label="${escapeHtml(headers[1] || 'מה היא עושה')}">
                          ${escapeHtml(row.desc || '')}
                        </td>
                        <td class="cmd-col-example" data-col-label="${escapeHtml(headers[2] || 'דוגמה')}">
                          <div class="cmd-code-scroll" dir="ltr">${renderColoredLines(row.example)}</div>
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            `);
          } else {
            lastPendingSubheading = null;
            lastPendingProse = [];
          }
        } else if (blk.type === 'code_block') {
          const matched = terms.length === 0 || matchesTerms(blk._searchText) ||
            (lastPendingSubheading && matchesTerms(lastPendingSubheading.text.toLowerCase())) ||
            lastPendingProse.some((p) => matchesTerms(p._searchText));
          if (matched) {
            secHasMatch = true;
            flushPendingHeaders();
            secBlockParts.push(`
              <div class="cmd-code-block" dir="ltr" role="region" aria-label="תבנית קוד">
                ${renderColoredLines(blk.lines)}
              </div>
            `);
          } else {
            lastPendingSubheading = null;
            lastPendingProse = [];
          }
        } else if (blk.type === 'subheading') {
          if (terms.length === 0) {
            flushPendingHeaders();
            const tag = blk.level === 3 ? 'h4' : 'h3';
            secBlockParts.push(`<${tag} class="cmd-subheading cmd-sub-lvl-${blk.level || 2}">${escapeHtml(blk.text)}</${tag}>`);
          } else {
            lastPendingSubheading = blk;
            lastPendingProse = [];
          }
        } else {
          // paragraph or footnote
          if (terms.length === 0) {
            flushPendingHeaders();
            secBlockParts.push(`<p class="${blk.type === 'footnote' ? 'cmd-footnote' : 'cmd-prose'}">${escapeHtml(blk.text)}</p>`);
            secHasMatch = true;
          } else if (matchesTerms(blk._searchText)) {
            secHasMatch = true;
            flushPendingHeaders();
            secBlockParts.push(`<p class="${blk.type === 'footnote' ? 'cmd-footnote' : 'cmd-prose'}">${escapeHtml(blk.text)}</p>`);
          } else {
            lastPendingProse.push(blk);
          }
        }
      }

      if (secHasMatch && secBlockParts.length > 0) {
        shownSections++;
        htmlParts.push(`
          <section class="cmd-section-card" id="cmd-sec-${escapeHtml(sec.id)}">
            <div class="cmd-section-head">
              <div class="cmd-section-title-group">
                <h2>${escapeHtml(sec.title)}</h2>
                ${sec.badge ? `<span class="badge badge-pending">${escapeHtml(sec.badge)}</span>` : ''}
              </div>
              <button type="button" class="btn btn-ghost btn-sm cmd-top-btn" data-scroll-top="1">↑ למעלה</button>
            </div>
            ${secBlockParts.join('')}
          </section>
        `);
      }
    }

    if (statsEl) {
      statsEl.textContent = terms.length > 0
        ? `מציג ${shownRows} מתוך ${totalRows} פקודות (${shownSections} פרקים)`
        : `${totalRows} פקודות · ${modeObj.sectionCount || sections.length} פרקים`;
    }

    if (htmlParts.length === 0) {
      wrap.innerHTML = `
        <section class="policy-card" style="text-align:center;">
          <p style="margin:0 0 0.6rem;font-weight:700;">לא נמצאו פקודות התואמות לחיפוש "${escapeHtml(searchQuery)}".</p>
          <button type="button" class="btn btn-secondary btn-sm" id="cmd-empty-reset">הצגת כל הפקודות</button>
        </section>
      `;
      const resetBtn = wrap.querySelector('#cmd-empty-reset');
      if (resetBtn) {
        resetBtn.addEventListener('click', () => {
          searchQuery = '';
          const inp = container.querySelector('#cmd-search-input');
          const clr = container.querySelector('#cmd-search-clear');
          if (inp) inp.value = '';
          if (clr) clr.hidden = true;
          renderSectionsOnly();
        });
      }
      return;
    }

    wrap.innerHTML = htmlParts.join('');
    wrap.querySelectorAll('[data-scroll-top]').forEach((b) => {
      b.addEventListener('click', () => {
        const topEl = document.getElementById('cmd-guide-top');
        if (topEl) topEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        else window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });
  }

  renderFull();
}
