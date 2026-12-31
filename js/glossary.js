import { escapeHtml } from './bidi.js';

function normalizeQuery(raw) {
  return String(raw || '').trim().toLowerCase();
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function highlightTextHtml(rawText, terms) {
  const text = String(rawText ?? '');
  if (!terms || terms.length === 0) return escapeHtml(text);
  const uniq = [...new Set(terms.filter(Boolean))].sort((a, b) => b.length - a.length);
  if (uniq.length === 0) return escapeHtml(text);
  const re = new RegExp(`(${uniq.map(escapeRegExp).join('|')})`, 'gi');
  const parts = text.split(re);
  return parts
    .map((part, idx) => (idx % 2 === 1 ? `<mark class="glossary-hl">${escapeHtml(part)}</mark>` : escapeHtml(part)))
    .join('');
}

export function renderGlossaryView(container, courseIndex, glossaryData) {
  const courseId = courseIndex.courseId || courseIndex.code;
  const cidEnc = encodeURIComponent(courseId);
  const chaptersRaw = (glossaryData && Array.isArray(glossaryData.chapters)) ? glossaryData.chapters : [];

  if (!glossaryData || chaptersRaw.length === 0) {
    container.innerHTML = `
      <section class="hero-banner">
        <h1>📕 מילון מושגים — ${escapeHtml(courseIndex.name)}</h1>
        <p class="hero-lead">לא נמצאו נתוני מילון מושגים לקורס זה.</p>
      </section>
    `;
    return;
  }

  let searchQuery = '';

  const indexedChapters = chaptersRaw.map((ch) => {
    const chTitleLower = String(ch.title || '').toLowerCase();
    const blocks = (ch.blocks || []).map((blk) => {
      if (blk.type === 'table') {
        const rows = (blk.rows || []).map((row) => {
          const cellJoined = (row.cells || []).map((c) => c.text || '').join('\n').toLowerCase();
          return {
            ...row,
            _cellText: cellJoined
          };
        });
        return { ...blk, rows };
      }
      if (blk.type === 'subheading' || blk.type === 'paragraph') {
        return { ...blk, _textLower: String(blk.text || '').toLowerCase() };
      }
      return blk;
    });
    return { ...ch, _titleLower: chTitleLower, blocks };
  });

  function renderFull() {
    const hasPractice = (glossaryData.termCount || 0) > 0;
    const hasDownload = Boolean(glossaryData.downloadPath);

    container.innerHTML = `
      <section class="hero-banner cmd-hero" id="glossary-top">
        <div class="cmd-hero-top">
          <div>
            <h1>📕 ${escapeHtml(glossaryData.title || `מילון מושגים — ${courseIndex.name}`)}</h1>
            <p class="hero-lead">${escapeHtml(courseIndex.name)} (<span class="ltr-inline">${escapeHtml(courseIndex.code)}</span>) · ${glossaryData.chapterCount || chaptersRaw.length} פרקים · ${glossaryData.termCount || 0} מושגים${glossaryData.subtitle ? ` · ${escapeHtml(glossaryData.subtitle)}` : ''}</p>
          </div>
        </div>

        ${(glossaryData.introNotes || []).length > 0 ? `
          <div class="cmd-intro-notes">
            ${glossaryData.introNotes.map((n) => `<p>${escapeHtml(n)}</p>`).join('')}
          </div>
        ` : ''}

        <div class="cmd-download-bar">
          ${hasPractice ? `
            <a href="#/course/${cidEnc}/flashcards?source=glossary" class="btn btn-primary btn-sm" id="btn-glossary-practice">
              🃏 תרגל את המושגים (${glossaryData.termCount || 0})
            </a>
          ` : ''}
          ${hasDownload ? `
            <a href="${escapeHtml(glossaryData.downloadPath)}" download="${escapeHtml(glossaryData.downloadFilename || `glossary-${courseId}.docx`)}" class="btn btn-secondary btn-sm" id="btn-glossary-download">
              ⬇ הורדת קובץ Word
            </a>
          ` : ''}
        </div>
      </section>

      <section class="cmd-controls-card" aria-label="חיפוש וניווט מהיר במילון המושגים">
        <div class="cmd-search-row">
          <label for="glossary-search-input" class="sr-only">חיפוש לפי מושג או הסבר</label>
          <input
            type="search"
            id="glossary-search-input"
            class="cmd-search-input"
            placeholder="חיפוש לפי מושג (עברית / אנגלית) או מילה בהסבר..."
            value="${escapeHtml(searchQuery)}"
            autocomplete="off"
          />
          <button type="button" id="glossary-search-clear" class="btn btn-ghost btn-sm" ${searchQuery ? '' : 'hidden'}>✕ ניקוי</button>
          <span id="glossary-search-stats" class="cmd-search-stats" role="status" aria-live="polite"></span>
        </div>

        <div class="cmd-quicknav-wrap">
          <span class="cmd-quicknav-label">ניווט מהיר לפי פרק:</span>
          <div class="cmd-quicknav-pills" id="glossary-quicknav-pills">
            ${chaptersRaw.map((ch) => `
              <button type="button" class="cmd-nav-pill" data-jump-ch="${escapeHtml(ch.id)}">
                ${escapeHtml(ch.title)}
              </button>
            `).join('')}
          </div>
        </div>
      </section>

      <div id="glossary-sections-wrap" class="cmd-sections-wrap glossary-sections-wrap"></div>
    `;

    const searchInput = container.querySelector('#glossary-search-input');
    const clearBtn = container.querySelector('#glossary-search-clear');

    searchInput.addEventListener('input', () => {
      searchQuery = searchInput.value;
      clearBtn.hidden = !searchQuery.trim();
      renderChaptersOnly();
    });

    clearBtn.addEventListener('click', () => {
      searchQuery = '';
      searchInput.value = '';
      clearBtn.hidden = true;
      renderChaptersOnly();
      searchInput.focus();
    });

    container.querySelectorAll('[data-jump-ch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chId = btn.getAttribute('data-jump-ch');
        let target = document.getElementById(`gl-ch-${chId}`);
        if (!target && searchQuery.trim()) {
          searchQuery = '';
          searchInput.value = '';
          clearBtn.hidden = true;
          renderChaptersOnly();
          target = document.getElementById(`gl-ch-${chId}`);
        }
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });

    renderChaptersOnly();
  }

  function renderChaptersOnly() {
    const wrap = container.querySelector('#glossary-sections-wrap');
    const statsEl = container.querySelector('#glossary-search-stats');
    const q = normalizeQuery(searchQuery);
    const terms = q ? q.split(/\s+/).filter(Boolean) : [];
    const matchesAll = (haystack) => terms.every((t) => haystack.includes(t));

    let totalRows = 0;
    let shownRows = 0;
    let shownChapters = 0;
    const htmlParts = [];

    for (const ch of indexedChapters) {
      const chTitleMatched = terms.length > 0 && matchesAll(ch._titleLower);
      const blockParts = [];
      let chHasMatch = false;
      let pendingSubheadings = [];

      const flushPending = () => {
        for (const sub of pendingSubheadings) {
          blockParts.push(`<h3 class="cmd-subheading cmd-sub-lvl-2">${highlightTextHtml(sub.text, terms)}</h3>`);
        }
        pendingSubheadings = [];
      };

      for (const blk of ch.blocks || []) {
        if (blk.type === 'table') {
          const allRows = blk.rows || [];
          totalRows += allRows.length;
          const filteredRows = terms.length === 0
            ? allRows
            : chTitleMatched
              ? allRows
              : allRows.filter((r) => matchesAll(r._cellText));

          if (filteredRows.length > 0) {
            shownRows += filteredRows.length;
            chHasMatch = true;
            flushPending();
            const headers = blk.headers || [];
            const colCount = blk.columnCount || headers.length || 2;
            const tableCls = colCount >= 3 ? 'glossary-table glossary-table-3col' : 'glossary-table glossary-table-2col';

            blockParts.push(`
              <p class="glossary-scroll-hint" aria-hidden="true">↔ ניתן לגלול בתוך הטבלה לצפייה בכל העמודות</p>
              <div class="glossary-table-wrap" role="region" aria-label="${escapeHtml(ch.title)}" tabindex="0">
                <table class="${tableCls}">
                  <thead>
                    <tr>
                      ${headers.map((h, ci) => `<th scope="col" class="gl-th-${ci}">${escapeHtml(h)}</th>`).join('')}
                    </tr>
                  </thead>
                  <tbody>
                    ${filteredRows.map((row) => `
                      <tr class="${row.cells && row.cells.length === 1 ? 'gl-row-note' : ''}">
                        ${(row.cells || []).map((cell, ci) => {
                          const spanAttr = cell.colspan && cell.colspan > 1 ? ` colspan="${cell.colspan}"` : '';
                          const cellCls = row.cells.length === 1
                            ? 'gl-cell-banner'
                            : ci === 0
                              ? 'gl-cell-term'
                              : (colCount >= 3 && ci === 1 ? 'gl-cell-subterm' : 'gl-cell-explain');
                          return `<td class="${cellCls}"${spanAttr}>${highlightTextHtml(cell.text, terms)}</td>`;
                        }).join('')}
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            `);
          } else {
            pendingSubheadings = [];
          }
        } else if (blk.type === 'subheading') {
          if (terms.length === 0 || chTitleMatched) {
            flushPending();
            blockParts.push(`<h3 class="cmd-subheading cmd-sub-lvl-2">${highlightTextHtml(blk.text, terms)}</h3>`);
          } else if (matchesAll(blk._textLower)) {
            chHasMatch = true;
            flushPending();
            blockParts.push(`<h3 class="cmd-subheading cmd-sub-lvl-2">${highlightTextHtml(blk.text, terms)}</h3>`);
          } else {
            pendingSubheadings.push(blk);
          }
        } else if (blk.type === 'image') {
          if (terms.length === 0 || chTitleMatched) {
            flushPending();
            chHasMatch = true;
            blockParts.push(`
              <figure class="glossary-image-wrap">
                <img src="${escapeHtml(blk.src)}" alt="${escapeHtml(blk.alt || ch.title)}" loading="lazy" />
              </figure>
            `);
          }
        } else if (blk.type === 'empty_note') {
          if (terms.length === 0 || chTitleMatched) {
            flushPending();
            chHasMatch = true;
            blockParts.push(`<p class="glossary-empty-note">${escapeHtml(blk.text)}</p>`);
          }
        } else if (blk.type === 'paragraph') {
          if (terms.length === 0 || chTitleMatched || matchesAll(blk._textLower)) {
            flushPending();
            chHasMatch = true;
            blockParts.push(`<p class="cmd-prose">${highlightTextHtml(blk.text, terms)}</p>`);
          }
        }
      }

      if (chHasMatch && blockParts.length > 0) {
        shownChapters += 1;
        htmlParts.push(`
          <section class="cmd-section-card glossary-section-card" id="gl-ch-${escapeHtml(ch.id)}">
            <div class="cmd-section-head">
              <div class="cmd-section-title-group">
                <h2>${highlightTextHtml(ch.title, terms)}</h2>
                <span class="badge badge-pending">${ch.termCount || 0} מושגים</span>
              </div>
              <div class="glossary-section-actions">
                ${(ch.termCount || 0) > 0 ? `<a href="#/course/${cidEnc}/flashcards?source=glossary&chapter=${encodeURIComponent(ch.id)}" class="btn btn-secondary btn-sm">🃏 תרגל פרק זה</a>` : ''}
                <button type="button" class="btn btn-ghost btn-sm cmd-top-btn" data-scroll-top="1">↑ למעלה</button>
              </div>
            </div>
            ${blockParts.join('')}
          </section>
        `);
      }
    }

    if (statsEl) {
      statsEl.textContent = terms.length > 0
        ? `מציג ${shownRows} מתוך ${totalRows} שורות (${shownChapters} פרקים)`
        : `${glossaryData.termCount || totalRows} מושגים · ${glossaryData.chapterCount || chaptersRaw.length} פרקים`;
    }

    if (htmlParts.length === 0) {
      wrap.innerHTML = `
        <section class="policy-card" style="text-align:center;">
          <p style="margin:0 0 0.6rem;font-weight:700;">לא נמצאו מושגים התואמים לחיפוש "${escapeHtml(searchQuery)}".</p>
          <button type="button" class="btn btn-secondary btn-sm" id="glossary-empty-reset">הצגת כל המושגים</button>
        </section>
      `;
      const resetBtn = wrap.querySelector('#glossary-empty-reset');
      if (resetBtn) {
        resetBtn.addEventListener('click', () => {
          searchQuery = '';
          const inp = container.querySelector('#glossary-search-input');
          const clr = container.querySelector('#glossary-search-clear');
          if (inp) inp.value = '';
          if (clr) clr.hidden = true;
          renderChaptersOnly();
        });
      }
      return;
    }

    wrap.innerHTML = htmlParts.join('');
    wrap.querySelectorAll('[data-scroll-top]').forEach((b) => {
      b.addEventListener('click', () => {
        const topEl = document.getElementById('glossary-top');
        if (topEl) topEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        else window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });
  }

  renderFull();
}
