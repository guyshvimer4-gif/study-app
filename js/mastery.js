import { computeUnitMastery } from './storage.js';
import { formatFilenameHtml, formatRtlSafeHtml } from './bidi.js';

export function renderMasteryView(container, lessonData, state, callbacks) {
  const units = lessonData.units || [];
  const masteryMap = units.map((unit) => ({
    unit,
    m: computeUnitMastery(unit, state)
  }));

  const counts = {
    mastered: masteryMap.filter((x) => x.m.status === 'mastered').length,
    in_progress: masteryMap.filter((x) => x.m.status === 'in_progress').length,
    needs_practice: masteryMap.filter((x) => x.m.status === 'needs_practice').length
  };

  const selectedIds = new Set(
    masteryMap.filter((x) => x.m.status !== 'mastered').map((x) => x.unit.id)
  );
  if (selectedIds.size === 0 && units.length > 0) {
    units.forEach((u) => selectedIds.add(u.id));
  }

  container.innerHTML = '';

  const topbar = document.createElement('section');
  topbar.className = 'lesson-topbar';
  topbar.innerHTML = `
    <div>
      <h1>מפת חוזקות לפי נושא — ${formatRtlSafeHtml(lessonData.title)}</h1>
      <p>בדקו אילו יחידות כבר בשליטה, בחרו נושאים לתרגול חדש, אפסו קטע מסוים או ייצאו פרומפט נקי להמשך תרגול במודל אחר.</p>
    </div>
    <div class="lesson-topbar-actions">
      <button type="button" class="btn btn-secondary btn-sm" id="btn-back-lesson">חזרה לשיעור</button>
      <button type="button" class="btn btn-danger btn-sm" id="btn-reset-all-lesson">איפוס כל השיעור</button>
    </div>
  `;
  container.appendChild(topbar);

  topbar.querySelector('#btn-back-lesson').addEventListener('click', callbacks.onBackToLesson);
  topbar.querySelector('#btn-reset-all-lesson').addEventListener('click', callbacks.onResetLesson);

  const summary = document.createElement('section');
  summary.className = 'mastery-summary-grid';
  summary.innerHTML = `
    <div class="summary-tile mastered">
      <div class="tile-count">${counts.mastered}</div>
      <div class="tile-label">שולט</div>
    </div>
    <div class="summary-tile in_progress">
      <div class="tile-count">${counts.in_progress}</div>
      <div class="tile-label">בתהליך</div>
    </div>
    <div class="summary-tile needs_practice">
      <div class="tile-count">${counts.needs_practice}</div>
      <div class="tile-label">צריך תרגול</div>
    </div>
  `;
  container.appendChild(summary);

  const toolbar = document.createElement('div');
  toolbar.className = 'mastery-toolbar';
  toolbar.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;">
      <button type="button" class="btn btn-ghost btn-sm" id="btn-select-weak">בחר רק ״צריך תרגול״</button>
      <button type="button" class="btn btn-ghost btn-sm" id="btn-select-all">בחר הכול</button>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:0.5rem;">
      <button type="button" class="btn btn-secondary btn-sm" id="btn-export-selected">צור פרומפט למודל אחר</button>
      <button type="button" class="btn btn-primary btn-sm" id="btn-start-focused">התחל תרגול חדש בנושאים שנבחרו</button>
    </div>
  `;
  container.appendChild(toolbar);

  const list = document.createElement('section');
  list.className = 'mastery-topic-list';
  const checkboxRefs = [];

  for (const { unit, m } of masteryMap) {
    const row = document.createElement('article');
    row.className = 'mastery-topic-row';

    const badgeClass = m.status === 'mastered' ? 'badge-active'
      : m.status === 'in_progress' ? 'badge-warn' : 'badge-err';

    const checkLabel = document.createElement('label');
    checkLabel.className = 'mastery-topic-check';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = unit.id;
    cb.checked = selectedIds.has(unit.id);
    cb.addEventListener('change', () => {
      if (cb.checked) selectedIds.add(unit.id);
      else selectedIds.delete(unit.id);
    });
    checkboxRefs.push({ id: unit.id, status: m.status, cb });

    const info = document.createElement('div');
    info.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:0.45rem;">
        <strong>יחידה ${unit.number}: ${formatRtlSafeHtml(unit.title)}</strong>
        <span class="badge ${badgeClass}">${m.label}</span>
      </div>
      <div style="font-size:0.84rem;color:var(--ink-muted);margin-block-start:0.2rem;">
        שאלות שבוצעו: ${m.answered}/${m.total} · דיוק ניסיון ראשון: <bdi dir="ltr" class="ltr-inline">${m.firstTryPct}%</bdi> · מקור: ${formatFilenameHtml(unit.provenance.officialFile)} (${unit.provenance.slides})
      </div>
    `;
    checkLabel.appendChild(cb);
    checkLabel.appendChild(info);

    const actions = document.createElement('div');
    actions.className = 'mastery-topic-actions';

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'btn btn-secondary btn-sm';
    openBtn.textContent = 'מעבר ליחידה';
    openBtn.addEventListener('click', () => callbacks.onOpenUnit(unit.id));

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'btn btn-ghost btn-sm';
    resetBtn.textContent = 'אפס קטע זה';
    resetBtn.addEventListener('click', () => callbacks.onResetUnit(unit));

    actions.appendChild(openBtn);
    actions.appendChild(resetBtn);

    row.appendChild(checkLabel);
    row.appendChild(actions);
    list.appendChild(row);
  }
  container.appendChild(list);

  toolbar.querySelector('#btn-select-weak').addEventListener('click', () => {
    selectedIds.clear();
    checkboxRefs.forEach((r) => {
      const check = r.status === 'needs_practice';
      r.cb.checked = check;
      if (check) selectedIds.add(r.id);
    });
  });

  toolbar.querySelector('#btn-select-all').addEventListener('click', () => {
    checkboxRefs.forEach((r) => {
      r.cb.checked = true;
      selectedIds.add(r.id);
    });
  });

  toolbar.querySelector('#btn-export-selected').addEventListener('click', () => {
    const ids = [...selectedIds];
    callbacks.onExportPrompt(ids.length > 0 ? ids : units.map((u) => u.id));
  });

  toolbar.querySelector('#btn-start-focused').addEventListener('click', () => {
    const ids = [...selectedIds];
    if (ids.length === 0) {
      alert('בחרו לפחות נושא אחד לתרגול חדש.');
      return;
    }
    callbacks.onStartPractice(ids);
  });
}
