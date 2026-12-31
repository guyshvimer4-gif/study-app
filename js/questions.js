import { escapeHtml, formatRtlSafeHtml, isolateLtrPlain } from './bidi.js';

// Unbiased Fisher-Yates shuffle (automatic on every render — no toggle button)
export function shuffleArray(items) {
  const arr = Array.isArray(items) ? [...items] : [];
  if (arr.length <= 1) return arr;
  for (let i = arr.length - 1; i > 0; i--) {
    let j;
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      j = buf[0] % (i + 1);
    } else {
      j = Math.floor(Math.random() * (i + 1));
    }
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function shuffleOrdering(ids, correctOrder) {
  const base = Array.isArray(ids) ? [...ids] : [];
  if (base.length <= 1) return base;
  const target = Array.isArray(correctOrder) && correctOrder.length === base.length ? correctOrder : base;
  for (let attempt = 0; attempt < 12; attempt++) {
    const candidate = shuffleArray(base);
    if (candidate.some((v, idx) => v !== target[idx])) {
      return candidate;
    }
  }
  const rotated = [...base];
  rotated.push(rotated.shift());
  return rotated;
}

function shuffleSelectOptions(options) {
  if (!Array.isArray(options) || options.length <= 2) return Array.isArray(options) ? [...options] : [];
  const [placeholder, ...rest] = options;
  return [placeholder, ...shuffleArray(rest)];
}

function normalizeNumericString(raw) {
  return String(raw || '')
    .trim()
    .replace(/,/g, '')
    .replace(/\u2212/g, '-') // unicode minus to ASCII minus
    .replace(/%$/g, '');
}

function parseNumeric(raw) {
  const cleaned = normalizeNumericString(raw);
  if (cleaned === '') return NaN;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

function formatFeedbackHtml(isCorrect, mainText, remediation, trapMessages = [], showRetry = true) {
  const trapsHtml = trapMessages.length > 0
    ? `<div style="margin-block-start:0.5rem;">${trapMessages.map((m) => `<p class="field-trap-msg">⚠ ${formatRtlSafeHtml(m)}</p>`).join('')}</div>`
    : '';

  const remediationHtml = !isCorrect && remediation
    ? `<div class="remediation-box">
        <h4>💡 הסבר נוסף ודוגמה אחרת</h4>
        <p>${formatRtlSafeHtml(remediation.explanation)}</p>
        <p><strong>דוגמה חלופית:</strong> ${formatRtlSafeHtml(remediation.example)}</p>
      </div>`
    : '';

  const nextHint = !isCorrect && showRetry
    ? `<p style="margin:0.55rem 0 0;font-size:0.84rem;color:var(--ink-secondary);">אפשר לתקן את התשובה ולבדוק שוב, או להמשיך ליחידה הבאה ולחזור לחיזוק ממפת החוזקות.</p>`
    : '';

  return `
    <div class="feedback-banner ${isCorrect ? 'is-ok' : 'is-err'}" role="status" aria-live="polite">
      <p class="feedback-title">${isCorrect ? '✓ כל הכבוד — תשובה נכונה!' : '✗ לא מדויק — בואו נתקן יחד'}</p>
      <p class="feedback-body">${formatRtlSafeHtml(mainText)}</p>
      ${trapsHtml}
      ${remediationHtml}
      ${nextHint}
    </div>
  `;
}

export function renderQuestionCard(question, indexLabel, savedRecord, onAttempt, options = {}) {
  const examMode = Boolean(options.examMode);
  const onExamChange = typeof options.onExamChange === 'function' ? options.onExamChange : null;

  const card = document.createElement('article');
  card.className = 'question-card' + (examMode ? ' is-exam-mode' : '');
  card.id = `q-card-${question.id}`;
  if (!examMode && savedRecord) {
    card.classList.add(savedRecord.isCorrect ? 'is-correct' : 'is-wrong');
  }

  const meta = document.createElement('div');
  meta.className = 'question-meta';
  const statusBadge = examMode
    ? (options.pointsLabel ? `<span class="badge badge-accent">${escapeHtml(options.pointsLabel)}</span>` : '')
    : (savedRecord
      ? (savedRecord.isCorrect
          ? '<span class="badge badge-active">✓ הושלם בהצלחה</span>'
          : '<span class="badge badge-err">נדרש תיקון</span>')
      : '<span class="badge badge-pending">טרם נפתר</span>');

  const diffChip = !examMode && question.difficultyLevel === 'exam_level'
    ? '<span class="badge badge-warn">רמת מבחן</span>'
    : (!examMode && question.difficultyLevel === 'advanced'
      ? '<span class="badge badge-accent">מאתגר</span>'
      : '');

  meta.innerHTML = `
    <span class="question-index">${formatRtlSafeHtml(indexLabel)}${!examMode && question.difficultyTag ? ` · ${formatRtlSafeHtml(question.difficultyTag)}` : ''}</span>
    <span style="display:inline-flex;gap:0.35rem;align-items:center;">${diffChip}${statusBadge}</span>
  `;
  card.appendChild(meta);

  const promptEl = document.createElement('p');
  promptEl.className = 'question-prompt';
  promptEl.innerHTML = formatRtlSafeHtml(question.prompt);
  card.appendChild(promptEl);

  if (question.codeBlock) {
    const pre = document.createElement('pre');
    pre.className = 'code-block';
    pre.dir = 'ltr';
    const code = document.createElement('code');
    code.textContent = question.codeBlock;
    pre.appendChild(code);
    card.appendChild(pre);
  }

  if (question.dataTable && Array.isArray(question.dataTable.headers) && Array.isArray(question.dataTable.rows)) {
    const wrap = document.createElement('div');
    wrap.className = 'data-table-wrap';
    const captionHtml = question.dataTable.caption ? `<caption>${formatRtlSafeHtml(question.dataTable.caption)}</caption>` : '';
    const headHtml = question.dataTable.headers.map((h) => `<th>${formatRtlSafeHtml(String(h))}</th>`).join('');
    const bodyHtml = question.dataTable.rows.map((r) =>
      `<tr>${r.map((cell) => `<td>${formatRtlSafeHtml(String(cell))}</td>`).join('')}</tr>`
    ).join('');
    wrap.innerHTML = `<table class="data-table">${captionHtml}<thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table>`;
    card.appendChild(wrap);
  }

  if (question.frequencyTable && Array.isArray(question.frequencyTable)) {
    const wrap = document.createElement('div');
    wrap.className = 'data-table-wrap';
    const rows = question.frequencyTable.map((r) => `
      <tr>
        <td>${r.value}</td>
        <td>${r.freq}</td>
        <td>${r.cumFreq}</td>
        <td><span class="ltr-inline">${escapeHtml(r.percentile)}</span></td>
      </tr>
    `).join('');
    wrap.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th>ציון (<span class="ltr-inline">x</span>)</th>
            <th>שכיחות (<span class="ltr-inline">f</span>)</th>
            <th>שכיחות מצטברת</th>
            <th>אחוזון (<span class="ltr-inline">C<sub>x</sub></span>)</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
    card.appendChild(wrap);
  }

  const body = document.createElement('div');
  body.className = 'question-body';
  card.appendChild(body);

  const feedbackSlot = document.createElement('div');
  feedbackSlot.className = 'feedback-slot';

  function updateCardStatus(isCorrect, feedbackText, trapMessages = []) {
    if (examMode) return;
    card.classList.toggle('is-correct', isCorrect);
    card.classList.toggle('is-wrong', !isCorrect);
    const badge = meta.querySelector('.badge:last-child');
    if (badge) {
      badge.className = isCorrect ? 'badge badge-active' : 'badge badge-err';
      badge.textContent = isCorrect ? '✓ הושלם בהצלחה' : 'נדרש תיקון';
    }
    feedbackSlot.innerHTML = formatFeedbackHtml(isCorrect, feedbackText, question.remediation, trapMessages);
  }

  function showValidationMessage(msg) {
    if (examMode) return;
    feedbackSlot.innerHTML = `
      <div class="feedback-banner is-err" role="status" aria-live="polite">
        <p class="feedback-title">חסרה תשובה</p>
        <p class="feedback-body">${escapeHtml(msg)}</p>
      </div>
    `;
  }

  const mountOpts = { examMode, onExamChange };

  // Dispatch by question type
  switch (question.type) {
    case 'fill_blank':
      mountFillBlank(body, question, savedRecord, (res) => {
        if (examMode) { if (onExamChange) onExamChange(question.id, res); return; }
        if (res.validationError) { showValidationMessage(res.validationError); return; }
        onAttempt(question.id, res);
        updateCardStatus(res.isCorrect, res.isCorrect ? question.correctFeedback : question.wrongFeedback);
      }, mountOpts);
      break;

    case 'tf_unknown':
      mountTfUnknown(body, question, savedRecord, (res) => {
        if (examMode) { if (onExamChange) onExamChange(question.id, res); return; }
        if (res.validationError) { showValidationMessage(res.validationError); return; }
        onAttempt(question.id, res);
        updateCardStatus(res.isCorrect, res.isCorrect ? question.correctFeedback : question.wrongFeedback);
      }, mountOpts);
      break;

    case 'true_false':
      mountTrueFalse(body, question, savedRecord, (res) => {
        if (examMode) { if (onExamChange) onExamChange(question.id, res); return; }
        if (res.validationError) { showValidationMessage(res.validationError); return; }
        onAttempt(question.id, res);
        updateCardStatus(res.isCorrect, res.isCorrect ? question.correctFeedback : question.wrongFeedback);
      }, mountOpts);
      break;

    case 'ordering':
      mountOrdering(body, question, savedRecord, (res) => {
        if (examMode) { if (onExamChange) onExamChange(question.id, res); return; }
        if (res.validationError) { showValidationMessage(res.validationError); return; }
        onAttempt(question.id, res);
        updateCardStatus(res.isCorrect, res.isCorrect ? question.correctFeedback : question.wrongFeedback, res.trapMessages);
      }, mountOpts);
      break;

    case 'code_runner':
      mountCodeRunner(body, question, savedRecord, (res) => {
        if (examMode) { if (onExamChange) onExamChange(question.id, res); return; }
        if (res.validationError) { showValidationMessage(res.validationError); return; }
        onAttempt(question.id, res);
        updateCardStatus(res.isCorrect, res.isCorrect ? question.correctFeedback : question.wrongFeedback, res.trapMessages);
      }, mountOpts);
      break;

    case 'cloze_paragraph':
      mountClozeParagraph(body, question, savedRecord, (res) => {
        if (examMode) { if (onExamChange) onExamChange(question.id, res); return; }
        if (res.validationError) { showValidationMessage(res.validationError); return; }
        onAttempt(question.id, res);
        updateCardStatus(res.isCorrect, res.isCorrect ? question.correctFeedback : question.wrongFeedback, res.trapMessages);
      }, mountOpts);
      break;

    case 'spot_error':
      mountSpotError(body, question, savedRecord, (res) => {
        if (examMode) { if (onExamChange) onExamChange(question.id, res); return; }
        if (res.validationError) { showValidationMessage(res.validationError); return; }
        onAttempt(question.id, res);
        updateCardStatus(res.isCorrect, res.isCorrect ? question.correctFeedback : question.wrongFeedback, res.trapMessages);
      }, mountOpts);
      break;

    case 'single_choice':
      mountSingleChoice(body, question, savedRecord, (res) => {
        if (examMode) { if (onExamChange) onExamChange(question.id, res); return; }
        if (res.validationError) { showValidationMessage(res.validationError); return; }
        onAttempt(question.id, res);
        updateCardStatus(res.isCorrect, res.isCorrect ? question.correctFeedback : question.wrongFeedback);
      }, mountOpts);
      break;

    case 'multi_choice':
      mountMultiChoice(body, question, savedRecord, (res) => {
        if (examMode) { if (onExamChange) onExamChange(question.id, res); return; }
        if (res.validationError) { showValidationMessage(res.validationError); return; }
        onAttempt(question.id, res);
        updateCardStatus(res.isCorrect, res.isCorrect ? question.correctFeedback : question.wrongFeedback, res.trapMessages);
      }, mountOpts);
      break;

    case 'matching':
      mountMatching(body, question, savedRecord, (res) => {
        if (examMode) { if (onExamChange) onExamChange(question.id, res); return; }
        if (res.validationError) { showValidationMessage(res.validationError); return; }
        onAttempt(question.id, res);
        updateCardStatus(res.isCorrect, res.isCorrect ? question.correctFeedback : question.wrongFeedback, res.trapMessages);
      }, mountOpts);
      break;

    case 'calculation':
      mountCalculation(body, question, savedRecord, (res) => {
        if (examMode) { if (onExamChange) onExamChange(question.id, res); return; }
        if (res.validationError) { showValidationMessage(res.validationError); return; }
        onAttempt(question.id, res);
        updateCardStatus(res.isCorrect, res.isCorrect ? question.correctFeedback : question.wrongFeedback, res.trapMessages);
      }, mountOpts);
      break;

    case 'self_explain':
      mountSelfExplain(body, question, savedRecord, (res) => {
        if (examMode) { if (onExamChange) onExamChange(question.id, res); return; }
        if (res.validationError) { showValidationMessage(res.validationError); return; }
        onAttempt(question.id, res);
        updateCardStatus(res.isCorrect, res.isCorrect ? question.correctFeedback : question.wrongFeedback);
      }, mountOpts);
      break;
  }

  // Restore saved feedback on initial render (NEVER in examMode!)
  if (!examMode && savedRecord && typeof savedRecord.isCorrect === 'boolean') {
    feedbackSlot.innerHTML = formatFeedbackHtml(
      savedRecord.isCorrect,
      savedRecord.isCorrect ? question.correctFeedback : question.wrongFeedback,
      question.remediation,
      savedRecord.trapMessages || []
    );
  }

  if (!examMode) {
    card.appendChild(feedbackSlot);
  }
  if (options.onAfterMount) options.onAfterMount(card);
  return card;
}

function mountFillBlank(body, q, saved, submit, opts = {}) {
  const examMode = Boolean(opts.examMode);
  const savedVal = (saved && saved.value) || {};
  const wrap = document.createElement('div');
  wrap.className = 'fill-blank-sentence';

  const inputs = [];
  function evaluateFillBlank(requireAll) {
    const valMap = {};
    let allCorrect = true;
    let filledCount = 0;
    for (const item of inputs) {
      const raw = item.el.value.trim();
      if (raw !== '') filledCount += 1;
      if (requireAll && raw === '') {
        return { validationError: 'אנא מלאו את כל השדות במשפט לפני הבדיקה.' };
      }
      valMap[item.def.id] = raw;
      if (raw === '') {
        allCorrect = false;
      } else if (item.def.numeric) {
        const n = parseNumeric(raw);
        const exp = Number(item.def.expected);
        const tol = Number(item.def.tolerance || 0);
        if (!Number.isFinite(n) || Math.abs(n - exp) > tol) allCorrect = false;
      } else {
        const norm = (s) => {
          let t = String(s || '').trim().replace(/\s+/g, ' ').replace(/\s*([=(),])\s*/g, '$1');
          return item.def.caseInsensitive ? t.toLowerCase() : t;
        };
        const expectedList = Array.isArray(item.def.expected) ? item.def.expected : [item.def.expected];
        const ok = expectedList.some((cand) => raw === cand || norm(raw) === norm(cand));
        if (!ok) allCorrect = false;
      }
    }
    return { value: valMap, isCorrect: allCorrect, answered: filledCount === inputs.length, trapMessages: [] };
  }

  for (const part of q.templateParts) {
    if (part.type === 'text') {
      const span = document.createElement('span');
      span.innerHTML = formatRtlSafeHtml(part.value);
      wrap.appendChild(span);
    } else if (part.type === 'input') {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'inline-input';
      inp.id = `${q.id}-${part.id}`;
      inp.placeholder = part.placeholder || '';
      inp.setAttribute('aria-label', part.ariaLabel || part.id);
      inp.setAttribute('inputmode', part.numeric ? 'decimal' : 'text');
      if (savedVal[part.id] !== undefined) inp.value = savedVal[part.id];
      if (examMode) inp.addEventListener('input', () => submit(evaluateFillBlank(false)));
      inputs.push({ def: part, el: inp });
      wrap.appendChild(inp);
    } else if (part.type === 'select') {
      const sel = document.createElement('select');
      sel.className = 'inline-select';
      sel.id = `${q.id}-${part.id}`;
      sel.setAttribute('aria-label', part.ariaLabel || part.id);
      const shuffledOpts = shuffleSelectOptions(part.options);
      shuffledOpts.forEach((opt, i) => {
        const o = document.createElement('option');
        o.value = i === 0 ? '' : opt;
        o.textContent = i === 0 ? opt : isolateLtrPlain(opt);
        if (savedVal[part.id] === opt) o.selected = true;
        sel.appendChild(o);
      });
      if (examMode) sel.addEventListener('change', () => submit(evaluateFillBlank(false)));
      inputs.push({ def: part, el: sel });
      wrap.appendChild(sel);
    }
  }
  body.appendChild(wrap);

  if (!examMode) {
    const actions = document.createElement('div');
    actions.className = 'question-actions';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary';
    btn.textContent = 'בדיקת תשובה';
    btn.addEventListener('click', () => submit(evaluateFillBlank(true)));
    actions.appendChild(btn);
    body.appendChild(actions);
  }
}

function mountTfUnknown(body, q, saved, submit, opts = {}) {
  const examMode = Boolean(opts.examMode);
  const choices = [
    { id: 'true', label: 'נכון' },
    { id: 'false', label: 'לא נכון' },
    { id: 'unknown', label: 'אי אפשר לדעת' }
  ];
  const group = document.createElement('div');
  group.className = 'tf-group';
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', q.prompt);

  let selected = saved ? saved.value : '';
  const labels = [];

  for (const ch of choices) {
    const lbl = document.createElement('label');
    lbl.className = 'tf-option' + (selected === ch.id ? ' is-selected' : '');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = `tf-${q.id}`;
    radio.value = ch.id;
    radio.checked = selected === ch.id;
    radio.addEventListener('change', () => {
      selected = ch.id;
      labels.forEach((l) => l.classList.toggle('is-selected', l === lbl));
      if (examMode) submit({ value: selected, isCorrect: selected === q.correctAnswer, answered: true, trapMessages: [] });
    });
    lbl.appendChild(radio);
    const span = document.createElement('span');
    span.textContent = ch.label;
    lbl.appendChild(span);
    labels.push(lbl);
    group.appendChild(lbl);
  }
  body.appendChild(group);

  if (!examMode) {
    const actions = document.createElement('div');
    actions.className = 'question-actions';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary';
    btn.textContent = 'בדיקת תשובה';
    btn.addEventListener('click', () => {
      if (!selected) {
        submit({ validationError: 'בחרו נכון, לא נכון או אי אפשר לדעת.' });
        return;
      }
      submit({ value: selected, isCorrect: selected === q.correctAnswer, trapMessages: [] });
    });
    actions.appendChild(btn);
    body.appendChild(actions);
  }
}

function mountSingleChoice(body, q, saved, submit, opts = {}) {
  const examMode = Boolean(opts.examMode);
  const list = document.createElement('div');
  list.className = 'options-list';
  list.setAttribute('role', 'radiogroup');
  let selected = saved ? saved.value : '';
  const labels = [];

  for (const opt of shuffleArray(q.options || [])) {
    const lbl = document.createElement('label');
    lbl.className = 'choice-option' + (selected === opt.id ? ' is-selected' : '');
    const inp = document.createElement('input');
    inp.type = 'radio';
    inp.name = `sc-${q.id}`;
    inp.value = opt.id;
    inp.checked = selected === opt.id;
    inp.addEventListener('change', () => {
      selected = opt.id;
      labels.forEach((l) => l.classList.toggle('is-selected', l === lbl));
      if (examMode) submit({ value: selected, isCorrect: selected === q.correctOptionId, answered: true, trapMessages: [] });
    });
    const span = document.createElement('span');
    span.innerHTML = formatRtlSafeHtml(opt.label);
    lbl.appendChild(inp);
    lbl.appendChild(span);
    labels.push(lbl);
    list.appendChild(lbl);
  }
  body.appendChild(list);

  if (!examMode) {
    const actions = document.createElement('div');
    actions.className = 'question-actions';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary';
    btn.textContent = 'בדיקת תשובה';
    btn.addEventListener('click', () => {
      if (!selected) {
        submit({ validationError: 'בחרו תשובה אחת לפני הבדיקה.' });
        return;
      }
      submit({ value: selected, isCorrect: selected === q.correctOptionId, trapMessages: [] });
    });
    actions.appendChild(btn);
    body.appendChild(actions);
  }
}

function mountMultiChoice(body, q, saved, submit, opts = {}) {
  const examMode = Boolean(opts.examMode);
  const savedSet = new Set(Array.isArray(saved && saved.value) ? saved.value : []);
  const hint = document.createElement('p');
  hint.className = 'matching-helper';
  hint.textContent = 'ניתן לסמן יותר מתשובה אחת.';
  body.appendChild(hint);

  const list = document.createElement('div');
  list.className = 'options-list';
  const checkboxes = [];

  function evaluateMulti(requireOne) {
    const chosen = checkboxes.filter((c) => c.inp.checked).map((c) => c.opt.id);
    if (requireOne && chosen.length === 0) {
      return { validationError: 'סמנו לפחות היגד אחד לפני הבדיקה.' };
    }
    const correctIds = (q.options || []).filter((o) => o.correct).map((o) => o.id);
    const chosenSet = new Set(chosen);
    const missed = correctIds.filter((id) => !chosenSet.has(id)).length;
    const extra = chosen.filter((id) => !correctIds.includes(id)).length;
    const isCorrect = chosen.length > 0 && missed === 0 && extra === 0;
    const trapMessages = [];
    if (!isCorrect && chosen.length > 0) {
      if (missed > 0) trapMessages.push(`חסרים ${missed} היגדים נכונים.`);
      if (extra > 0) trapMessages.push(`סומנו ${extra} היגדים שאינם נכונים בהכרח.`);
    }
    return { value: chosen, isCorrect, answered: chosen.length > 0, trapMessages };
  }

  for (const opt of shuffleArray(q.options || [])) {
    const lbl = document.createElement('label');
    lbl.className = 'choice-option' + (savedSet.has(opt.id) ? ' is-selected' : '');
    const inp = document.createElement('input');
    inp.type = 'checkbox';
    inp.value = opt.id;
    inp.checked = savedSet.has(opt.id);
    inp.addEventListener('change', () => {
      lbl.classList.toggle('is-selected', inp.checked);
      if (examMode) submit(evaluateMulti(false));
    });
    const span = document.createElement('span');
    span.innerHTML = formatRtlSafeHtml(opt.label);
    lbl.appendChild(inp);
    lbl.appendChild(span);
    checkboxes.push({ opt, inp });
    list.appendChild(lbl);
  }
  body.appendChild(list);

  if (!examMode) {
    const actions = document.createElement('div');
    actions.className = 'question-actions';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary';
    btn.textContent = 'בדיקת תשובה';
    btn.addEventListener('click', () => submit(evaluateMulti(true)));
    actions.appendChild(btn);
    body.appendChild(actions);
  }
}

function mountMatching(body, q, saved, submit, opts = {}) {
  const examMode = Boolean(opts.examMode);
  const savedMap = (saved && saved.value) || {};
  let pickedTargetId = null;

  const shuffledTargets = shuffleArray(q.rightTargets || []);
  const shuffledLefts = shuffleArray(q.leftItems || []);

  const helper = document.createElement('p');
  helper.className = 'matching-helper';
  helper.textContent = 'אפשר לגרור כרטיסייה אל השורה המתאימה, או להשתמש בחלופת המקלדת: בחרו מתוך הרשימה הנפתחת בכל שורה (או לחצו על כרטיסייה עם Enter ואז על השורה).';
  body.appendChild(helper);

  const pool = document.createElement('div');
  pool.className = 'matching-pool';
  pool.setAttribute('aria-label', 'בנק אפשרויות לגרירה או לבחירה');

  const chipEls = new Map();
  const selectEls = new Map();

  function evaluateMatching(requireAll) {
    const valMap = {};
    let wrongCount = 0;
    let filledCount = 0;
    const wrongLabels = [];
    for (const left of shuffledLefts) {
      const v = selectEls.get(left.id).value;
      if (v) filledCount += 1;
      if (requireAll && !v) {
        return { validationError: 'אנא התאימו אפשרות לכל אחת מהשורות.' };
      }
      valMap[left.id] = v;
      if (v !== left.correctTargetId) {
        wrongCount += 1;
        wrongLabels.push(left.label);
      }
    }
    const isCorrect = filledCount === shuffledLefts.length && wrongCount === 0;
    const trapMessages = isCorrect ? [] : [`כדאי לבדוק שוב את ההתאמה עבור: ${wrongLabels.join(', ')}.`];
    return { value: valMap, isCorrect, answered: filledCount === shuffledLefts.length, trapMessages };
  }

  function refreshChips() {
    for (const [tid, chip] of chipEls.entries()) {
      chip.classList.toggle('is-picked', pickedTargetId === tid);
    }
  }

  for (const t of shuffledTargets) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'drag-chip';
    chip.draggable = true;
    chip.dataset.targetId = t.id;
    chip.innerHTML = formatRtlSafeHtml(t.label);
    chip.setAttribute('aria-pressed', 'false');

    chip.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/plain', t.id);
      e.dataTransfer.effectAllowed = 'copyMove';
      pickedTargetId = t.id;
      refreshChips();
    });

    chip.addEventListener('click', () => {
      pickedTargetId = pickedTargetId === t.id ? null : t.id;
      chip.setAttribute('aria-pressed', String(pickedTargetId === t.id));
      refreshChips();
    });

    chipEls.set(t.id, chip);
    pool.appendChild(chip);
  }
  body.appendChild(pool);

  const grid = document.createElement('div');
  grid.className = 'matching-grid';

  for (const left of shuffledLefts) {
    const row = document.createElement('div');
    row.className = 'match-row';
    row.dataset.leftId = left.id;

    const lbl = document.createElement('label');
    lbl.className = 'match-left';
    lbl.htmlFor = `match-${q.id}-${left.id}`;
    lbl.innerHTML = formatRtlSafeHtml(left.label);

    const sel = document.createElement('select');
    sel.id = `match-${q.id}-${left.id}`;
    sel.setAttribute('aria-label', `בחירת התאמה עבור ${left.label}`);

    const emptyOpt = document.createElement('option');
    emptyOpt.value = '';
    emptyOpt.textContent = 'בחרו התאמה…';
    sel.appendChild(emptyOpt);

    for (const t of shuffledTargets) {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = isolateLtrPlain(t.label);
      if (savedMap[left.id] === t.id) opt.selected = true;
      sel.appendChild(opt);
    }

    sel.addEventListener('change', () => {
      if (examMode) submit(evaluateMatching(false));
    });

    row.addEventListener('dragover', (e) => {
      e.preventDefault();
      row.classList.add('is-drag-over');
    });
    row.addEventListener('dragleave', () => row.classList.remove('is-drag-over'));
    row.addEventListener('drop', (e) => {
      e.preventDefault();
      row.classList.remove('is-drag-over');
      const tid = e.dataTransfer.getData('text/plain') || pickedTargetId;
      if (tid) {
        sel.value = tid;
        pickedTargetId = null;
        refreshChips();
        if (examMode) submit(evaluateMatching(false));
      }
    });

    row.addEventListener('click', (e) => {
      if (pickedTargetId && e.target !== sel) {
        sel.value = pickedTargetId;
        pickedTargetId = null;
        refreshChips();
        if (examMode) submit(evaluateMatching(false));
      }
    });

    selectEls.set(left.id, sel);
    row.appendChild(lbl);
    row.appendChild(sel);
    grid.appendChild(row);
  }
  body.appendChild(grid);

  if (!examMode) {
    const actions = document.createElement('div');
    actions.className = 'question-actions';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary';
    btn.textContent = 'בדיקת התאמות';
    btn.addEventListener('click', () => submit(evaluateMatching(true)));
    actions.appendChild(btn);
    body.appendChild(actions);
  }
}

function mountCalculation(body, q, saved, submit, opts = {}) {
  const examMode = Boolean(opts.examMode);
  const savedVals = (saved && saved.value) || {};
  const wrap = document.createElement('div');
  wrap.className = 'calc-fields';

  const fieldRefs = [];
  let choiceSelectVal = savedVals.__choice || '';

  function evaluateCalc(requireAll) {
    const valMap = {};
    let allCorrect = true;
    let filledCount = 0;
    const trapMessages = [];

    for (const ref of fieldRefs) {
      const raw = ref.inp.value.trim();
      if (raw !== '') filledCount += 1;
      if (requireAll && raw === '') {
        return { validationError: 'אנא הזינו ערך מספרי בכל השדות.' };
      }
      valMap[ref.def.id] = raw;
      if (raw === '') {
        allCorrect = false;
        continue;
      }
      const n = parseNumeric(raw);
      if (!Number.isFinite(n)) {
        if (requireAll) return { validationError: `הערך "${raw}" אינו מספר תקין.` };
        allCorrect = false;
        continue;
      }
      if (Math.abs(n - ref.def.expected) > ref.def.tolerance) {
        allCorrect = false;
        let matchedTrap = false;
        for (const trap of ref.def.trapChecks || []) {
          if (Math.abs(n - trap.value) <= trap.tolerance) {
            trapMessages.push(`${ref.def.label}: ${trap.message}`);
            matchedTrap = true;
            break;
          }
        }
        if (!matchedTrap) {
          trapMessages.push(`${ref.def.label}: הערך שהזנתם מחוץ לטווח המותר (±${ref.def.tolerance}).`);
        }
      }
    }

    let choiceFilled = true;
    if (q.choiceSupplement) {
      if (requireAll && !choiceSelectVal) {
        return { validationError: 'בחרו תשובה גם בשאלת ההשוואה שבתחתית.' };
      }
      choiceFilled = Boolean(choiceSelectVal);
      valMap.__choice = choiceSelectVal;
      if (choiceSelectVal !== q.choiceSupplement.correctId) {
        allCorrect = false;
        trapMessages.push('שאלת ההשוואה: בחרו את האפשרות המתאימה בהתאם לחישוב.');
      }
    }

    return { value: valMap, isCorrect: allCorrect, answered: filledCount === fieldRefs.length && choiceFilled, trapMessages };
  }

  for (const f of q.fields) {
    const box = document.createElement('div');
    box.className = 'calc-field';

    const lbl = document.createElement('label');
    lbl.htmlFor = `calc-${q.id}-${f.id}`;
    lbl.innerHTML = formatRtlSafeHtml(f.label);
    box.appendChild(lbl);

    const row = document.createElement('div');
    row.className = 'calc-input-row';

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.inputMode = 'decimal';
    inp.id = `calc-${q.id}-${f.id}`;
    inp.className = 'calc-input';
    inp.placeholder = 'הקלידו מספר';
    if (savedVals[f.id] !== undefined) inp.value = savedVals[f.id];
    if (examMode) inp.addEventListener('input', () => submit(evaluateCalc(false)));

    const unit = document.createElement('span');
    unit.className = 'unit-tag';
    unit.innerHTML = `יחידות: ${formatRtlSafeHtml(f.unit)}`;

    const tol = document.createElement('span');
    tol.className = 'tol-tag';
    tol.textContent = `טווח תשובה מותר: ±${f.tolerance}`;

    row.appendChild(inp);
    row.appendChild(unit);
    row.appendChild(tol);
    box.appendChild(row);
    wrap.appendChild(box);
    fieldRefs.push({ def: f, inp });
  }

  if (q.choiceSupplement) {
    const cBox = document.createElement('div');
    cBox.className = 'calc-field';
    const cLbl = document.createElement('label');
    cLbl.htmlFor = `calc-choice-${q.id}`;
    cLbl.innerHTML = formatRtlSafeHtml(q.choiceSupplement.label);
    cBox.appendChild(cLbl);

    const cSel = document.createElement('select');
    cSel.id = `calc-choice-${q.id}`;
    cSel.className = 'inline-select';
    cSel.style.minInlineSize = 'min(100%, 15rem)';
    cSel.style.maxInlineSize = '100%';

    const empty = document.createElement('option');
    empty.value = '';
    empty.textContent = 'בחרו תשובה…';
    cSel.appendChild(empty);

    for (const o of shuffleArray(q.choiceSupplement.options || [])) {
      const opt = document.createElement('option');
      opt.value = o.id;
      opt.textContent = isolateLtrPlain(o.label);
      if (choiceSelectVal === o.id) opt.selected = true;
      cSel.appendChild(opt);
    }
    cSel.addEventListener('change', () => {
      choiceSelectVal = cSel.value;
      if (examMode) submit(evaluateCalc(false));
    });
    cBox.appendChild(cSel);
    wrap.appendChild(cBox);
  }

  body.appendChild(wrap);

  if (!examMode) {
    const actions = document.createElement('div');
    actions.className = 'question-actions';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary';
    btn.textContent = 'בדיקת חישוב';
    btn.addEventListener('click', () => submit(evaluateCalc(true)));
    actions.appendChild(btn);
    body.appendChild(actions);
  }
}

function mountSelfExplain(body, q, saved, submit, opts = {}) {
  const examMode = Boolean(opts.examMode);
  const savedDraft = (saved && saved.draftText) || '';
  const savedRatings = (saved && saved.rubricRatings) || {};

  const taLabel = document.createElement('label');
  taLabel.htmlFor = `se-ta-${q.id}`;
  taLabel.className = 'sr-only';
  taLabel.textContent = 'תשובה חופשית';
  body.appendChild(taLabel);

  const ta = document.createElement('textarea');
  ta.id = `se-ta-${q.id}`;
  ta.className = 'self-textarea';
  ta.placeholder = q.placeholder || 'כתבו כאן במילים שלכם…';
  ta.value = savedDraft;
  body.appendChild(ta);

  if (examMode) {
    const examHint = document.createElement('p');
    examHint.className = 'matching-helper';
    examHint.textContent = 'בסימולציית מבחן התשובה נשמרת אוטומטית; מחוון הניקוד ייפתח רק לאחר הגשת המבחן.';
    body.appendChild(examHint);
    ta.addEventListener('input', () => {
      const draft = ta.value.trim();
      submit({ value: draft, draftText: draft, isCorrect: null, answered: draft.length >= 4, needsSelfGrade: true, trapMessages: [] });
    });
    return;
  }

  const openRubricBtn = document.createElement('button');
  openRubricBtn.type = 'button';
  openRubricBtn.className = 'btn btn-secondary';
  openRubricBtn.textContent = 'פתיחת המחוון לבדיקה עצמית (ללא התאמת מחרוזת)';

  const actions = document.createElement('div');
  actions.className = 'question-actions';
  actions.appendChild(openRubricBtn);
  body.appendChild(actions);

  const rubricContainer = document.createElement('div');
  body.appendChild(rubricContainer);

  function renderRubric() {
    const draft = ta.value.trim();
    const draftLower = draft.toLowerCase();

    rubricContainer.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'rubric-box';

    const title = document.createElement('h4');
    title.textContent = `מחוון הערכה עצמית (${(q.rubric || []).length} קריטריונים)`;
    box.appendChild(title);

    const sub = document.createElement('p');
    sub.className = 'matching-helper';
    sub.textContent = 'אין בדיקה נוקשה של ניסוח. בדקו כל קריטריון מול התשובה שלכם וסמנו אם כיסיתם אותו במלואו, חלקית או חסר.';
    box.appendChild(sub);

    const ratings = { ...savedRatings };

    for (const item of q.rubric) {
      const hit = (item.hintKeywords || []).some((kw) => draftLower.includes(kw.toLowerCase()));
      const row = document.createElement('div');
      row.className = 'rubric-item';

      const head = document.createElement('div');
      head.className = 'rubric-item-head';
      head.innerHTML = `
        <span class="rubric-item-label">${formatRtlSafeHtml(item.label)}</span>
        <span class="badge ${hit ? 'badge-accent' : 'badge-pending'}">${hit ? 'רמז עזר: זוהה מושג קרוב בטיוטה' : 'רמז עזר: בדקו ידנית בטיוטה'}</span>
      `;
      row.appendChild(head);

      const model = document.createElement('p');
      model.className = 'rubric-model';
      model.innerHTML = `<strong>נקודת מופת להשוואה:</strong> ${formatRtlSafeHtml(item.modelPoint)}`;
      row.appendChild(model);

      const radios = document.createElement('div');
      radios.className = 'rubric-radios';
      const optsList = [
        { v: 'full', label: 'כיסיתי במלואו' },
        { v: 'partial', label: 'חלקית' },
        { v: 'missing', label: 'חסר' }
      ];
      for (const o of optsList) {
        const lbl = document.createElement('label');
        const inp = document.createElement('input');
        inp.type = 'radio';
        inp.name = `rub-${q.id}-${item.id}`;
        inp.value = o.v;
        if (ratings[item.id] === o.v) inp.checked = true;
        inp.addEventListener('change', () => { ratings[item.id] = o.v; });
        lbl.appendChild(inp);
        lbl.appendChild(document.createTextNode(o.label));
        radios.appendChild(lbl);
      }
      row.appendChild(radios);
      box.appendChild(row);
    }

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'btn btn-primary';
    saveBtn.style.marginBlockStart = '0.9rem';
    saveBtn.textContent = 'שמירת הערכה עצמית וקבלת משוב';
    saveBtn.addEventListener('click', () => {
      for (const item of q.rubric) {
        if (!ratings[item.id]) {
          submit({ validationError: `דרגו את כל ${(q.rubric || []).length} הקריטריונים במחוון לפני השמירה.` });
          return;
        }
      }
      const vals = Object.values(ratings);
      const fullCount = vals.filter((v) => v === 'full').length;
      const missingCount = vals.filter((v) => v === 'missing').length;
      const reqFull = Math.max(2, (q.rubric || []).length - 1);
      const isCorrect = missingCount === 0 && fullCount >= reqFull;
      submit({
        value: draft,
        draftText: draft,
        rubricRatings: ratings,
        isCorrect,
        trapMessages: []
      });
    });

    box.appendChild(saveBtn);
    rubricContainer.appendChild(box);
  }

  openRubricBtn.addEventListener('click', () => {
    if (ta.value.trim().length < 8) {
      submit({ validationError: 'כתבו לפחות משפט קצר אחד במילים שלכם לפני פתיחת המחוון.' });
      return;
    }
    renderRubric();
  });

  if (saved && saved.rubricRatings) {
    renderRubric();
  }
}

function mountTrueFalse(body, q, saved, submit, opts = {}) {
  const examMode = Boolean(opts.examMode);
  const choices = [
    { id: 'true', label: 'נכון' },
    { id: 'false', label: 'לא נכון' }
  ];
  const group = document.createElement('div');
  group.className = 'tf-group';
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', q.prompt);

  let selected = saved ? saved.value : '';
  const labels = [];

  for (const ch of choices) {
    const lbl = document.createElement('label');
    lbl.className = 'tf-option' + (selected === ch.id ? ' is-selected' : '');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = `tf2-${q.id}`;
    radio.value = ch.id;
    radio.checked = selected === ch.id;
    radio.addEventListener('change', () => {
      selected = ch.id;
      labels.forEach((l) => l.classList.toggle('is-selected', l === lbl));
      if (examMode) submit({ value: selected, isCorrect: selected === q.correctAnswer, answered: true, trapMessages: [] });
    });
    lbl.appendChild(radio);
    const span = document.createElement('span');
    span.textContent = ch.label;
    lbl.appendChild(span);
    labels.push(lbl);
    group.appendChild(lbl);
  }
  body.appendChild(group);

  if (!examMode) {
    const actions = document.createElement('div');
    actions.className = 'question-actions';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary';
    btn.textContent = 'בדיקת תשובה';
    btn.addEventListener('click', () => {
      if (!selected) {
        submit({ validationError: 'בחרו נכון או לא נכון לפני הבדיקה.' });
        return;
      }
      submit({ value: selected, isCorrect: selected === q.correctAnswer, trapMessages: [] });
    });
    actions.appendChild(btn);
    body.appendChild(actions);
  }
}

function mountOrdering(body, q, saved, submit, opts = {}) {
  const examMode = Boolean(opts.examMode);
  const itemById = new Map((q.items || []).map((it) => [it.id, it]));
  const allIds = (q.items || []).map((it) => it.id);
  let order = Array.isArray(saved && saved.value) && saved.value.length === allIds.length
    ? [...saved.value]
    : shuffleOrdering(allIds, q.correctOrder || allIds);
  let userMoved = Boolean(saved && Array.isArray(saved.value));

  function evaluateOrdering() {
    const target = q.correctOrder || [];
    let mismatches = 0;
    const wrongPos = [];
    for (let i = 0; i < target.length; i++) {
      if (order[i] !== target[i]) {
        mismatches += 1;
        wrongPos.push(i + 1);
      }
    }
    const isCorrect = mismatches === 0;
    const trapMessages = isCorrect ? [] : [`שימו לב למיקומים הבאים שאינם במקומם הנכון: שלבים ${wrongPos.join(', ')}.`];
    return { value: [...order], isCorrect, answered: userMoved, trapMessages };
  }

  const helper = document.createElement('p');
  helper.className = 'matching-helper';
  helper.textContent = 'סדרו את השלבים מלמעלה למטה (שלב 1 ← שלב אחרון): ניתן לגרור פריט או להשתמש בחלופת המקלדת — כפתורי ↑ / ↓ או בחירת מספר שלב.';
  body.appendChild(helper);

  const list = document.createElement('ol');
  list.className = 'ordering-list';
  body.appendChild(list);

  let dragFromIdx = null;

  function commitMove() {
    userMoved = true;
    renderList();
    if (examMode) submit(evaluateOrdering());
  }

  function renderList() {
    list.innerHTML = '';
    order.forEach((id, idx) => {
      const item = itemById.get(id);
      if (!item) return;
      const li = document.createElement('li');
      li.className = 'ordering-item';
      li.draggable = true;
      li.dataset.idx = String(idx);

      li.addEventListener('dragstart', (e) => {
        dragFromIdx = idx;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(idx));
        li.classList.add('is-dragging');
      });
      li.addEventListener('dragend', () => {
        dragFromIdx = null;
        li.classList.remove('is-dragging');
      });
      li.addEventListener('dragover', (e) => {
        e.preventDefault();
        li.classList.add('is-drag-over');
      });
      li.addEventListener('dragleave', () => li.classList.remove('is-drag-over'));
      li.addEventListener('drop', (e) => {
        e.preventDefault();
        li.classList.remove('is-drag-over');
        const from = dragFromIdx !== null ? dragFromIdx : Number(e.dataTransfer.getData('text/plain'));
        if (Number.isInteger(from) && from !== idx && from >= 0 && from < order.length) {
          const [moved] = order.splice(from, 1);
          order.splice(idx, 0, moved);
          commitMove();
        }
      });

      const posSel = document.createElement('select');
      posSel.className = 'ordering-pos-select';
      posSel.setAttribute('aria-label', `מיקום עבור ${item.label}`);
      for (let p = 0; p < order.length; p++) {
        const opt = document.createElement('option');
        opt.value = String(p);
        opt.textContent = `שלב ${p + 1}`;
        if (p === idx) opt.selected = true;
        posSel.appendChild(opt);
      }
      posSel.addEventListener('change', () => {
        const nextIdx = Number(posSel.value);
        if (nextIdx !== idx) {
          const [moved] = order.splice(idx, 1);
          order.splice(nextIdx, 0, moved);
          commitMove();
        }
      });

      const textSpan = document.createElement('span');
      textSpan.className = 'ordering-text';
      textSpan.innerHTML = formatRtlSafeHtml(item.label);

      const controls = document.createElement('div');
      controls.className = 'ordering-controls';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'btn btn-ghost btn-sm';
      upBtn.textContent = '↑';
      upBtn.disabled = idx === 0;
      upBtn.setAttribute('aria-label', `הזז למעלה: ${item.label}`);
      upBtn.addEventListener('click', () => {
        if (idx > 0) {
          [order[idx - 1], order[idx]] = [order[idx], order[idx - 1]];
          commitMove();
        }
      });

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'btn btn-ghost btn-sm';
      downBtn.textContent = '↓';
      downBtn.disabled = idx === order.length - 1;
      downBtn.setAttribute('aria-label', `הזז למטה: ${item.label}`);
      downBtn.addEventListener('click', () => {
        if (idx < order.length - 1) {
          [order[idx + 1], order[idx]] = [order[idx], order[idx + 1]];
          commitMove();
        }
      });

      controls.appendChild(upBtn);
      controls.appendChild(downBtn);
      li.appendChild(posSel);
      li.appendChild(textSpan);
      li.appendChild(controls);
      list.appendChild(li);
    });
  }

  renderList();

  if (!examMode) {
    const actions = document.createElement('div');
    actions.className = 'question-actions';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary';
    btn.textContent = 'בדיקת סדר השלבים';
    btn.addEventListener('click', () => {
      userMoved = true;
      submit(evaluateOrdering());
    });
    actions.appendChild(btn);
    body.appendChild(actions);
  }
}

// Isolated Python worker manager (shared worker, terminated immediately on timeout)
let sharedPyWorker = null;
let pyReqSeq = 0;

function runInPythonSandbox(code, testCases, virtualFiles, onStatus) {
  return new Promise((resolve) => {
    if (typeof Worker === 'undefined') {
      resolve({ offline: true, error: 'הדפדפן אינו תומך ב-Web Workers.' });
      return;
    }
    if (!sharedPyWorker) {
      try {
        sharedPyWorker = new Worker('js/python-worker.js');
      } catch (e) {
        resolve({ offline: true, error: 'לא ניתן להפעיל Web Worker בסביבה זו.' });
        return;
      }
    }
    const reqId = ++pyReqSeq;
    let settled = false;
    // Allow generous timeout on first load (Pyodide download) and 4s after first ready
    const timeoutMs = window.__pyodideReadyOnce ? 4000 : 22000;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { sharedPyWorker.terminate(); } catch {}
      sharedPyWorker = null;
      window.__pyodideReadyOnce = false;
      resolve({
        ok: false,
        timeout: true,
        compileError: 'הקוד הופסק לאחר חריגת זמן (ייתכן לולאה אינסופית או חיבור איטי בטעינה הראשונית).',
        results: []
      });
    }, timeoutMs);

    const handleMsg = (e) => {
      const msg = e.data || {};
      if (msg.type === 'status') {
        if (onStatus) onStatus(msg.text);
        return;
      }
      if (msg.id !== reqId) return;
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      sharedPyWorker.removeEventListener('message', handleMsg);
      sharedPyWorker.removeEventListener('error', handleErr);
      if (msg.type === 'result') {
        window.__pyodideReadyOnce = true;
        resolve(msg.payload);
      } else {
        resolve({ offline: true, error: msg.error || 'סביבת פייתון אינה זמינה כרגע.' });
      }
    };

    const handleErr = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { sharedPyWorker.terminate(); } catch {}
      sharedPyWorker = null;
      resolve({ offline: true, error: 'שגיאה בטעינת סביבת פייתון המבודדת.' });
    };

    sharedPyWorker.addEventListener('message', handleMsg);
    sharedPyWorker.addEventListener('error', handleErr);
    sharedPyWorker.postMessage({ id: reqId, code, testCases, virtualFiles: virtualFiles || {} });
  });
}

function mountCodeRunner(body, q, saved, submit, opts = {}) {
  const examMode = Boolean(opts.examMode);
  const savedCode = (saved && typeof saved.value === 'string') ? saved.value : (q.starterCode || '');

  const note = document.createElement('p');
  note.className = 'matching-helper';
  note.textContent = examMode
    ? '🔒 בסימולציית מבחן הקוד נשמר אוטומטית; בדיקת הקוד והמשוב יוצגו רק לאחר הגשת המבחן.'
    : '🔒 הרצת קוד מבודדת בדפדפן (WebAssembly Worker) — ללא גישה לקבצי המחשב וללא גישה לרשת.';
  body.appendChild(note);

  if (q.virtualFiles && Object.keys(q.virtualFiles).length > 0) {
    const vfBox = document.createElement('div');
    vfBox.className = 'virtual-files-box';
    vfBox.innerHTML = '<strong>קובצי טקסט וירטואליים בזיכרון (לצורך התרגיל בלבד):</strong>';
    for (const [fname, content] of Object.entries(q.virtualFiles)) {
      const pre = document.createElement('pre');
      pre.className = 'code-block';
      pre.dir = 'ltr';
      pre.innerHTML = `<code># ${escapeHtml(fname)}\n${escapeHtml(content)}</code>`;
      vfBox.appendChild(pre);
    }
    body.appendChild(vfBox);
  }

  if (Array.isArray(q.testCases) && q.testCases.length > 0) {
    const tcWrap = document.createElement('div');
    tcWrap.className = 'data-table-wrap';
    tcWrap.innerHTML = `
      <table class="data-table">
        <caption>בדיקות יחידה מוגדרות (${q.testCases.length})</caption>
        <thead><tr><th>בדיקה</th><th>קריאה</th><th>פלט צפוי</th></tr></thead>
        <tbody>
          ${q.testCases.map((t) => `
            <tr>
              <td style="text-align:start;">${escapeHtml(t.label || '')}</td>
              <td><code class="ltr-inline">${escapeHtml(t.expr)}</code></td>
              <td><code class="ltr-inline">${escapeHtml(String(t.expected))}</code></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
    body.appendChild(tcWrap);
  }

  const edLabel = document.createElement('label');
  edLabel.htmlFor = `code-ed-${q.id}`;
  edLabel.className = 'sr-only';
  edLabel.textContent = 'עורך קוד פייתון';
  body.appendChild(edLabel);

  const ta = document.createElement('textarea');
  ta.id = `code-ed-${q.id}`;
  ta.className = 'code-editor';
  ta.dir = 'ltr';
  ta.spellcheck = false;
  ta.rows = Math.max(6, Math.min(14, savedCode.split('\n').length + 2));
  ta.value = savedCode;
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const s = ta.selectionStart;
      const end = ta.selectionEnd;
      ta.value = ta.value.slice(0, s) + '    ' + ta.value.slice(end);
      ta.selectionStart = ta.selectionEnd = s + 4;
    }
  });
  body.appendChild(ta);

  if (examMode) {
    ta.addEventListener('input', () => {
      const code = ta.value;
      const modified = code.trim() !== (q.starterCode || '').trim() && code.trim().length > 0;
      submit({ value: code, isCorrect: null, answered: modified, needsCodeEval: true, trapMessages: [] });
    });
    return;
  }

  const actions = document.createElement('div');
  actions.className = 'question-actions';

  const runBtn = document.createElement('button');
  runBtn.type = 'button';
  runBtn.className = 'btn btn-primary';
  runBtn.textContent = '▶ הרצת בדיקות (סביבה מבודדת)';

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'btn btn-ghost btn-sm';
  resetBtn.textContent = 'איפוס קוד התחלתי';
  resetBtn.addEventListener('click', () => {
    ta.value = q.starterCode || '';
  });

  const hintBtn = document.createElement('button');
  hintBtn.type = 'button';
  hintBtn.className = 'btn btn-secondary btn-sm';
  hintBtn.textContent = 'רמז כיוון';

  actions.appendChild(runBtn);
  actions.appendChild(resetBtn);
  if (q.solutionHint) actions.appendChild(hintBtn);
  body.appendChild(actions);

  const hintBox = document.createElement('div');
  hintBox.hidden = true;
  hintBox.className = 'pitfall-box';
  hintBox.style.marginBlockStart = '0.7rem';
  hintBox.innerHTML = `<strong>רמז:</strong><p>${formatRtlSafeHtml(q.solutionHint || '')}</p>`;
  body.appendChild(hintBox);

  hintBtn.addEventListener('click', () => {
    hintBox.hidden = !hintBox.hidden;
  });

  const runOut = document.createElement('div');
  runOut.className = 'code-run-output';
  body.appendChild(runOut);

  runBtn.addEventListener('click', async () => {
    const code = ta.value;
    if (!code.trim()) {
      submit({ validationError: 'כתבו קוד פייתון לפני ההרצה.' });
      return;
    }
    runBtn.disabled = true;
    runOut.innerHTML = '<p class="matching-helper">מריץ בדיקות בסביבה מבודדת…</p>';
    const res = await runInPythonSandbox(code, q.testCases || [], q.virtualFiles || {}, (statusText) => {
      runOut.innerHTML = `<p class="matching-helper">${escapeHtml(statusText)}</p>`;
    });
    runBtn.disabled = false;

    if (res.offline) {
      runOut.innerHTML = `
        <div class="rubric-box">
          <h4>מצב בדיקה עצמית (אופליין)</h4>
          <p class="matching-helper">${escapeHtml(res.error)} — ניתן להשוות את הקוד שלכם מול רמז הפתרון ולסמן ידנית.</p>
          ${q.solutionHint ? `<p><strong>נקודת מופת:</strong> ${formatRtlSafeHtml(q.solutionHint)}</p>` : ''}
          <div class="question-actions">
            <button type="button" class="btn btn-primary btn-sm" id="offline-pass-${q.id}">הקוד שלי עונה על כל הבדיקות</button>
            <button type="button" class="btn btn-secondary btn-sm" id="offline-fail-${q.id}">צריך לתקן — הצג הסבר ודוגמה</button>
          </div>
        </div>
      `;
      runOut.querySelector(`#offline-pass-${q.id}`).addEventListener('click', () => {
        submit({ value: code, isCorrect: true, trapMessages: [] });
      });
      runOut.querySelector(`#offline-fail-${q.id}`).addEventListener('click', () => {
        submit({ value: code, isCorrect: false, trapMessages: ['בדיקה עצמית במצב אופליין: השוו את הקוד למפרט ולבדיקות הקצה.'] });
      });
      return;
    }

    if (!res.ok) {
      runOut.innerHTML = `<pre class="code-block code-error" dir="ltr"><code>${escapeHtml(res.compileError || 'שגיאת ריצה')}</code></pre>`;
      submit({
        value: code,
        isCorrect: false,
        trapMessages: [`שגיאת פייתון: ${res.compileError || 'שגיאה בקוד'}`]
      });
      return;
    }

    const rowsHtml = (res.results || []).map((r) => `
      <tr>
        <td style="text-align:start;">${escapeHtml(r.label)}</td>
        <td><code class="ltr-inline">${escapeHtml(r.expected)}</code></td>
        <td><code class="ltr-inline">${escapeHtml(r.error ? r.error : r.actual)}</code></td>
        <td><span class="badge ${r.passed ? 'badge-active' : 'badge-err'}">${r.passed ? '✓ עבר' : '✗ נכשל'}</span></td>
      </tr>
    `).join('');

    runOut.innerHTML = `
      <div class="data-table-wrap">
        <table class="data-table">
          <thead><tr><th>בדיקה</th><th>צפוי</th><th>התקבל</th><th>תוצאה</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
      ${res.stdout ? `<pre class="code-block" dir="ltr"><code># stdout:\n${escapeHtml(res.stdout)}</code></pre>` : ''}
    `;

    const failed = (res.results || []).filter((r) => !r.passed);
    const trapMessages = failed.map((f) =>
      f.error
        ? `בדיקה "${f.label}" זרקה שגיאה: ${f.error}`
        : `בדיקה "${f.label}": צפוי ${f.expected}, התקבל ${f.actual}`
    );
    submit({ value: code, isCorrect: Boolean(res.allPassed), trapMessages });
  });
}

export { runInPythonSandbox };

function mountClozeParagraph(body, q, saved, submit, opts = {}) {
  const examMode = Boolean(opts.examMode);
  const savedVal = (saved && saved.value) || {};

  if (Array.isArray(q.wordBank) && q.wordBank.length > 0) {
    const bank = document.createElement('div');
    bank.className = 'cloze-word-bank';
    bank.innerHTML = `<span class="cloze-bank-label">בנק מונחים אפשריים:</span> ` +
      shuffleArray(q.wordBank).map((w) => `<span class="cloze-bank-chip">${formatRtlSafeHtml(w)}</span>`).join(' ');
    body.appendChild(bank);
  }

  const para = document.createElement('div');
  para.className = 'cloze-paragraph-box';

  const blanks = [];
  function evaluateCloze(requireAll, paintClasses) {
    const valMap = {};
    let wrongCount = 0;
    let filledCount = 0;
    const wrongDetails = [];

    for (let i = 0; i < blanks.length; i++) {
      const item = blanks[i];
      const raw = item.el.value.trim();
      if (raw !== '') filledCount += 1;
      if (requireAll && raw === '') {
        return { validationError: 'אנא השלימו את כל המילים החסרות בפסקה לפני הבדיקה.' };
      }
      valMap[item.def.id] = raw;
      let ok = false;
      if (raw !== '') {
        if (item.def.numeric) {
          const n = parseNumeric(raw);
          const exp = Number(item.def.expected);
          const tol = Number(item.def.tolerance || 0);
          ok = Number.isFinite(n) && Math.abs(n - exp) <= tol;
        } else {
          const norm = (s) => {
            let t = String(s || '').trim().replace(/\s+/g, ' ').replace(/\s*([=(),])\s*/g, '$1');
            return item.def.caseInsensitive !== false ? t.toLowerCase() : t;
          };
          const expectedList = Array.isArray(item.def.expected) ? item.def.expected : [item.def.expected];
          ok = expectedList.some((cand) => raw === cand || norm(raw) === norm(cand));
        }
      }
      if (paintClasses) {
        item.el.classList.toggle('is-blank-ok', ok);
        item.el.classList.toggle('is-blank-err', !ok);
      }
      if (!ok) {
        wrongCount += 1;
        wrongDetails.push(`השלמה #${i + 1} (${item.def.ariaLabel || item.def.id})`);
      }
    }

    const isCorrect = filledCount === blanks.length && wrongCount === 0;
    const trapMessages = isCorrect ? [] : [`כדאי לתקן את: ${wrongDetails.join(', ')}.`];
    return { value: valMap, isCorrect, answered: filledCount === blanks.length, trapMessages };
  }

  for (const part of q.templateParts || []) {
    if (part.type === 'text') {
      const span = document.createElement('span');
      span.innerHTML = formatRtlSafeHtml(part.value);
      para.appendChild(span);
    } else if (part.type === 'select') {
      const sel = document.createElement('select');
      sel.className = 'inline-select cloze-control';
      sel.id = `cloze-${q.id}-${part.id}`;
      sel.setAttribute('aria-label', part.ariaLabel || `השלמה ${part.id}`);
      shuffleSelectOptions(part.options || []).forEach((opt, i) => {
        const o = document.createElement('option');
        o.value = i === 0 ? '' : opt;
        o.textContent = i === 0 ? opt : isolateLtrPlain(opt);
        if (savedVal[part.id] === opt) o.selected = true;
        sel.appendChild(o);
      });
      if (examMode) sel.addEventListener('change', () => submit(evaluateCloze(false, false)));
      blanks.push({ def: part, el: sel });
      para.appendChild(sel);
    } else if (part.type === 'input') {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'inline-input cloze-control';
      inp.id = `cloze-${q.id}-${part.id}`;
      inp.placeholder = part.placeholder || 'השלימו…';
      inp.setAttribute('aria-label', part.ariaLabel || `השלמה ${part.id}`);
      if (part.numeric) inp.setAttribute('inputmode', 'decimal');
      if (savedVal[part.id] !== undefined) inp.value = savedVal[part.id];
      if (examMode) inp.addEventListener('input', () => submit(evaluateCloze(false, false)));
      blanks.push({ def: part, el: inp });
      para.appendChild(inp);
    }
  }
  body.appendChild(para);

  if (!examMode) {
    const actions = document.createElement('div');
    actions.className = 'question-actions';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary';
    btn.textContent = 'בדיקת השלמת הפסקה';
    btn.addEventListener('click', () => submit(evaluateCloze(true, true)));
    actions.appendChild(btn);
    body.appendChild(actions);
  }
}

function mountSpotError(body, q, saved, submit, opts = {}) {
  const examMode = Boolean(opts.examMode);
  const savedVal = (saved && saved.value) || {};
  let verdict = savedVal.verdict || '';
  let pickedSeg = savedVal.segmentId || '';
  let pickedFix = savedVal.fixId || '';

  const segList = q.segments || [];
  const shuffledFixOptions = shuffleArray(q.fixOptions || []);

  function evaluateSpotError(requireComplete) {
    if (requireComplete && !verdict) {
      return { validationError: 'קבעו תחילה בשלב 1 אם הפסקה נכונה או שיש בה טעות.' };
    }
    if (requireComplete && verdict === 'has_error' && (!pickedSeg || !pickedFix)) {
      return { validationError: 'מאחר שסימנתם שיש טעות, בחרו גם את המשפט השגוי וגם את התיקון הנכון.' };
    }
    const answered = verdict === 'clean' || (verdict === 'has_error' && Boolean(pickedSeg) && Boolean(pickedFix));
    const trapMessages = [];
    let isCorrect = false;
    if (answered) {
      if (!q.hasError) {
        isCorrect = verdict === 'clean';
        if (!isCorrect) {
          trapMessages.push('למעשה הפסקה הזו מדויקת לחלוטין ואין בה טעות! קראו שוב כל משפט וודאו מדוע כל הקביעות תקפות.');
        }
      } else if (verdict === 'clean') {
        trapMessages.push('יש בפסקה טעות מהותית! עברו משפט-משפט וחפשו היכן הקביעה סותרת את העיקרון שנלמד.');
      } else {
        const segOk = pickedSeg === q.errorSegmentId;
        const fixOk = pickedFix === q.correctFixId;
        isCorrect = segOk && fixOk;
        if (!segOk) {
          const pickedIdx = segList.findIndex((s) => s.id === pickedSeg) + 1;
          trapMessages.push(`זיהיתם נכון שיש טעות בפסקה, אך משפט ${pickedIdx} תקין — הטעות נמצאת במשפט אחר.`);
        }
        if (segOk && !fixOk) {
          trapMessages.push('איתרתם בדיוק את המשפט שבו הטעות! כעת בדקו שוב איזה תיקון באמת פותר את השגיאה.');
        }
      }
    }
    return {
      value: { verdict, segmentId: pickedSeg, fixId: pickedFix },
      isCorrect,
      answered,
      trapMessages
    };
  }

  const paraCard = document.createElement('div');
  paraCard.className = 'spot-error-paragraph';
  paraCard.setAttribute('aria-label', 'הפסקה לבדיקה');

  const segButtons = new Map();
  segList.forEach((seg, idx) => {
    const segBtn = document.createElement('button');
    segBtn.type = 'button';
    segBtn.className = 'spot-segment' + (pickedSeg === seg.id ? ' is-picked' : '');
    segBtn.dataset.segId = seg.id;
    segBtn.setAttribute('aria-pressed', String(pickedSeg === seg.id));
    segBtn.innerHTML = `<span class="spot-seg-num">${idx + 1}</span><span>${formatRtlSafeHtml(seg.text)}</span>`;
    segBtn.addEventListener('click', () => {
      verdict = 'has_error';
      pickedSeg = seg.id;
      syncUi(true);
    });
    segButtons.set(seg.id, segBtn);
    paraCard.appendChild(segBtn);
  });
  body.appendChild(paraCard);

  const step1 = document.createElement('div');
  step1.className = 'spot-step';
  step1.innerHTML = `<p class="spot-step-title">שלב 1: האם הפסקה נכונה כולה, או שיש בה טעות?</p>`;
  const vGroup = document.createElement('div');
  vGroup.className = 'tf-group';
  vGroup.setAttribute('role', 'radiogroup');
  vGroup.setAttribute('aria-label', 'האם יש טעות בפסקה');

  const verdictChoices = [
    { id: 'clean', label: '✓ הפסקה נכונה — אין בה טעות' },
    { id: 'has_error', label: '✗ יש טעות בפסקה — אאתר ואתקן אותה' }
  ];
  const vRadios = {};
  const vLabels = {};

  for (const vc of verdictChoices) {
    const lbl = document.createElement('label');
    lbl.className = 'tf-option';
    const inp = document.createElement('input');
    inp.type = 'radio';
    inp.name = `se-verdict-${q.id}`;
    inp.value = vc.id;
    inp.addEventListener('change', () => {
      verdict = vc.id;
      if (verdict === 'clean') {
        pickedSeg = '';
        pickedFix = '';
      }
      syncUi(true);
    });
    lbl.appendChild(inp);
    const sp = document.createElement('span');
    sp.textContent = vc.label;
    lbl.appendChild(sp);
    vRadios[vc.id] = inp;
    vLabels[vc.id] = lbl;
    vGroup.appendChild(lbl);
  }
  step1.appendChild(vGroup);
  body.appendChild(step1);

  const step2 = document.createElement('div');
  step2.className = 'spot-step spot-step-locate';
  step2.hidden = verdict !== 'has_error';

  const segSelectLabel = document.createElement('label');
  segSelectLabel.className = 'spot-step-title';
  segSelectLabel.htmlFor = `se-seg-sel-${q.id}`;
  segSelectLabel.textContent = 'שלב 2א: באיזה משפט נמצאת הטעות? (לחצו על המשפט בפסקה או בחרו כאן)';
  step2.appendChild(segSelectLabel);

  const segSel = document.createElement('select');
  segSel.id = `se-seg-sel-${q.id}`;
  segSel.className = 'inline-select';
  segSel.style.inlineSize = '100%';
  segSel.style.marginBlockEnd = '0.75rem';
  const emptySegOpt = document.createElement('option');
  emptySegOpt.value = '';
  emptySegOpt.textContent = 'בחרו את המשפט שבו נמצאת הטעות…';
  segSel.appendChild(emptySegOpt);
  segList.forEach((seg, idx) => {
    const o = document.createElement('option');
    o.value = seg.id;
    const preview = isolateLtrPlain(seg.text);
    o.textContent = `משפט ${idx + 1}: ${preview.slice(0, 72)}${preview.length > 72 ? '…' : ''}`;
    segSel.appendChild(o);
  });
  segSel.addEventListener('change', () => {
    pickedSeg = segSel.value;
    syncUi(true);
  });
  step2.appendChild(segSel);

  const fixTitle = document.createElement('p');
  fixTitle.className = 'spot-step-title';
  fixTitle.textContent = 'שלב 2ב: מהי הטעות ומה התיקון הנכון?';
  step2.appendChild(fixTitle);

  const fixList = document.createElement('div');
  fixList.className = 'options-list';
  fixList.setAttribute('role', 'radiogroup');
  const fixLabels = {};
  const fixRadios = {};

  for (const fo of shuffledFixOptions) {
    const lbl = document.createElement('label');
    lbl.className = 'choice-option';
    const inp = document.createElement('input');
    inp.type = 'radio';
    inp.name = `se-fix-${q.id}`;
    inp.value = fo.id;
    inp.addEventListener('change', () => {
      pickedFix = fo.id;
      syncUi(true);
    });
    const sp = document.createElement('span');
    sp.innerHTML = formatRtlSafeHtml(fo.label);
    lbl.appendChild(inp);
    lbl.appendChild(sp);
    fixLabels[fo.id] = lbl;
    fixRadios[fo.id] = inp;
    fixList.appendChild(lbl);
  }
  step2.appendChild(fixList);
  body.appendChild(step2);

  function syncUi(notifyExam = false) {
    for (const vc of verdictChoices) {
      vRadios[vc.id].checked = verdict === vc.id;
      vLabels[vc.id].classList.toggle('is-selected', verdict === vc.id);
    }
    step2.hidden = verdict !== 'has_error';
    segSel.value = pickedSeg;
    for (const [sid, btn] of segButtons.entries()) {
      const isP = verdict === 'has_error' && pickedSeg === sid;
      btn.classList.toggle('is-picked', isP);
      btn.setAttribute('aria-pressed', String(isP));
    }
    for (const fo of shuffledFixOptions) {
      fixRadios[fo.id].checked = pickedFix === fo.id;
      fixLabels[fo.id].classList.toggle('is-selected', pickedFix === fo.id);
    }
    if (notifyExam && examMode) submit(evaluateSpotError(false));
  }
  syncUi(false);

  if (!examMode) {
    const actions = document.createElement('div');
    actions.className = 'question-actions';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary';
    btn.textContent = 'בדיקת הפסקה';
    btn.addEventListener('click', () => submit(evaluateSpotError(true)));
    actions.appendChild(btn);
    body.appendChild(actions);
  }
}
