// Client-side static readiness gate for candidate / locally imported lessons.
// Pure static verification (zero server, zero external APIs):
// checks schema, privacy, math/RTL rendering, provenance completeness, and core/reinforcement coverage.
// Imported drafts ALWAYS remain 'pending_review' — never auto-marked ready or published.

import { renderMathTextHtml } from './math-render.js';

const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const ID_9_RE = /(?<![\d.])\d{9}(?!\d)/;
const PRIVATE_LEAK_REGEXES = [
  { label: 'קישור Google Drive/Docs פרטי', re: /https?:\/\/(?:drive|docs)\.google\.com\//i },
  { label: 'קישור Moodle פרטי', re: /https?:\/\/[^/\s"']*moodle[^/\s"']*/i },
  { label: 'כתובת דוא״ל אישית', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/ },
  { label: 'נתיב מערכת מקומי', re: /(?:^|[\s"'`(])(?:\/Users\/|\/home\/|[A-Za-z]:\\Users\\|\/Library\/Mobile\x20Documents\/|com~apple~[A-Za-z]+Docs)/i },
  { label: 'מניפסט סריקה פרטי', re: /\bsync-state\.json\b/i },
  { label: 'תוכן HTML/JS פעיל אסור', re: /<script\b|<iframe\b|\bonerror\s*=|\bonload\s*=|javascript:/i }
];

const VALID_Q_TYPES = new Set([
  'single_choice', 'multi_choice', 'tf_unknown', 'true_false',
  'fill_blank', 'matching', 'ordering', 'calculation',
  'self_explain', 'code_runner', 'cloze_paragraph', 'spot_error'
]);

function checkTagBalance(html) {
  const tagRe = /<(\/?)(span|bdi|sub|sup|var|br)\b[^>]*>/g;
  const stack = [];
  let m;
  while ((m = tagRe.exec(html)) !== null) {
    if (m[2] === 'br') continue;
    if (m[1] !== '/') {
      stack.push(m[2]);
    } else {
      if (!stack.length || stack.pop() !== m[2]) return false;
    }
  }
  return stack.length === 0;
}

function validateQuestion(q, ctx, errors) {
  for (const req of ['id', 'type', 'prompt', 'correctFeedback', 'wrongFeedback', 'remediation']) {
    if (!q || !q[req]) errors.push(`${ctx}: חסר שדה חובה '${req}'`);
  }
  if (!q) return;
  if (!q.remediation || !q.remediation.explanation || !q.remediation.example) {
    errors.push(`${ctx}: remediation חלקי (נדרשים explanation ו-example)`);
  }
  const qt = q.type;
  if (!VALID_Q_TYPES.has(qt)) {
    errors.push(`${ctx}: סוג שאלה לא נתמך '${qt}'`);
    return;
  }
  if (qt === 'single_choice') {
    const ids = new Set((q.options || []).map((o) => o.id));
    if (!ids.has(q.correctOptionId)) errors.push(`${ctx}: correctOptionId לא קיים באפשרויות`);
  } else if (qt === 'multi_choice') {
    if (!(q.options || []).some((o) => o.correct === true)) errors.push(`${ctx}: אין אף אפשרות נכונה ב-multi_choice`);
  } else if (qt === 'tf_unknown') {
    if (!['true', 'false', 'unknown'].includes(q.correctAnswer)) errors.push(`${ctx}: ערך לא תקין ב-tf_unknown`);
  } else if (qt === 'true_false') {
    if (!['true', 'false'].includes(q.correctAnswer)) errors.push(`${ctx}: ערך לא תקין ב-true_false`);
  } else if (qt === 'matching') {
    const rids = new Set((q.rightTargets || []).map((r) => r.id));
    for (const l of q.leftItems || []) {
      if (!rids.has(l.correctTargetId)) errors.push(`${ctx}: יעד התאמה לא תקין '${l.correctTargetId}'`);
    }
  } else if (qt === 'ordering') {
    const a = (q.items || []).map((i) => i.id).sort().join(',');
    const b = (q.correctOrder || []).slice().sort().join(',');
    if (!a || a !== b) errors.push(`${ctx}: correctOrder אינו תואם ל-items`);
  } else if (qt === 'calculation') {
    if (!Array.isArray(q.fields) || q.fields.length === 0) errors.push(`${ctx}: חסרים שדות חישוב`);
    for (const f of q.fields || []) {
      if (typeof f.expected !== 'number' || typeof f.tolerance !== 'number' || f.tolerance < 0 || !f.unit) {
        errors.push(`${ctx}: שדה חישוב חסר expected/tolerance/unit תקין`);
      }
    }
  } else if (qt === 'self_explain') {
    if (!Array.isArray(q.rubric) || q.rubric.length < 3) errors.push(`${ctx}: מחוון דורש לפחות 3 קריטריונים`);
  } else if (qt === 'cloze_paragraph') {
    const blanks = (q.templateParts || []).filter((p) => p.type === 'input' || p.type === 'select');
    if (blanks.length < 3) errors.push(`${ctx}: cloze_paragraph דורש לפחות 3 השלמות`);
  } else if (qt === 'spot_error') {
    const segs = new Set((q.segments || []).map((s) => s.id));
    const fids = new Set((q.fixOptions || []).map((f) => f.id));
    if (segs.size < 3 || fids.size < 3 || typeof q.hasError !== 'boolean') {
      errors.push(`${ctx}: מבנה spot_error לא תקין`);
    }
    if (q.hasError && (!segs.has(q.errorSegmentId) || !fids.has(q.correctFixId))) {
      errors.push(`${ctx}: errorSegmentId או correctFixId לא קיימים`);
    }
  } else if (qt === 'code_runner') {
    if (typeof q.starterCode !== 'string' || !Array.isArray(q.testCases) || q.testCases.length === 0) {
      errors.push(`${ctx}: code_runner חסר starterCode או testCases`);
    }
  }
}

export function evaluateLessonReadiness(lessonObj, opts = {}) {
  const minCorePerUnit = opts.minCorePerUnit ?? 4;
  const minReinfPerUnit = opts.minReinfPerUnit ?? 2;
  const courseId = String((lessonObj && lessonObj.courseId) || opts.courseId || '');

  const schemaErrors = [];
  const privacyErrors = [];
  const renderErrors = [];
  const provenanceErrors = [];
  const coverageErrors = [];
  const gaps = [];

  // 1. Schema check
  if (!lessonObj || typeof lessonObj !== 'object') {
    schemaErrors.push('אובייקט השיעור אינו JSON תקין');
  } else {
    if (!SAFE_ID_RE.test(String(lessonObj.courseId || ''))) schemaErrors.push('מזהה קורס (courseId) לא תקין');
    if (!SAFE_ID_RE.test(String(lessonObj.lessonId || ''))) schemaErrors.push('מזהה שיעור (lessonId) לא תקין');
    if (!lessonObj.title) schemaErrors.push('חסרה כותרת שיעור (title)');
    if (!Array.isArray(lessonObj.units) || lessonObj.units.length === 0) schemaErrors.push('חסרות יחידות לימוד (units)');
  }

  const units = Array.isArray(lessonObj && lessonObj.units) ? lessonObj.units : [];
  const reinf = Array.isArray(lessonObj && lessonObj.reinforcementQuestions) ? lessonObj.reinforcementQuestions : [];
  const unitIds = new Set();
  const seenQIds = new Set();

  for (const u of units) {
    if (!u || !u.id) {
      schemaErrors.push('יחידה ללא מזהה (id)');
      continue;
    }
    if (unitIds.has(u.id)) schemaErrors.push(`מזהה יחידה כפול: ${u.id}`);
    unitIds.add(u.id);
    if (!u.title) schemaErrors.push(`יחידה ${u.id}: חסרה כותרת`);
    if (!Array.isArray(u.explanationBlocks) || u.explanationBlocks.length === 0) {
      schemaErrors.push(`יחידה ${u.id}: חסרים בלוקי הסבר (explanationBlocks)`);
    }
    for (const q of u.questions || []) {
      if (q && q.id) {
        if (seenQIds.has(q.id)) schemaErrors.push(`מזהה שאלה כפול: ${q.id}`);
        seenQIds.add(q.id);
      }
      validateQuestion(q, `${u.id}/${(q && q.id) || '?'}`, schemaErrors);
    }
  }

  for (const rq of reinf) {
    if (!rq || !unitIds.has(rq.unitId)) {
      schemaErrors.push(`שאלת חיזוק ${(rq && rq.id) || '?'}: unitId לא קיים ביחידות השיעור`);
    }
    if (rq && rq.id) {
      if (seenQIds.has(rq.id)) schemaErrors.push(`מזהה שאלת חיזוק כפול: ${rq.id}`);
      seenQIds.add(rq.id);
    }
    validateQuestion(rq, `reinforcement/${(rq && rq.id) || '?'}`, schemaErrors);
  }

  // 2. Privacy & static-safety check (generic regex detectors; zero hardcoded PII)
  const rawSerialized = JSON.stringify(lessonObj || {});
  for (const { label, re } of PRIVATE_LEAK_REGEXES) {
    if (re.test(rawSerialized)) {
      privacyErrors.push(`זוהתה חשיפה אסורה/פרטית (${label})`);
    }
  }
  if (ID_9_RE.test(rawSerialized)) {
    privacyErrors.push('זוהה רצף בן 9 ספרות (חשד למספר ת״ז)');
  }

  // 3. Math & Bidi rendering check on all display texts
  const stringsToRender = [];
  if (lessonObj && lessonObj.title) stringsToRender.push(['title', lessonObj.title]);
  if (lessonObj && lessonObj.subtitle) stringsToRender.push(['subtitle', lessonObj.subtitle]);
  for (const u of units) {
    if (u.title) stringsToRender.push([`${u.id}.title`, u.title]);
    for (const blk of u.explanationBlocks || []) {
      if (blk.heading) stringsToRender.push([`${u.id}.heading`, blk.heading]);
      if (blk.body) stringsToRender.push([`${u.id}.body`, blk.body]);
      for (const line of blk.bullets || []) stringsToRender.push([`${u.id}.bullet`, line]);
    }
    if (u.pitfallBox && u.pitfallBox.text) stringsToRender.push([`${u.id}.pitfall`, u.pitfallBox.text]);
    for (const q of u.questions || []) {
      if (q.prompt) stringsToRender.push([`${q.id}.prompt`, q.prompt]);
      if (q.correctFeedback) stringsToRender.push([`${q.id}.ok`, q.correctFeedback]);
      if (q.wrongFeedback) stringsToRender.push([`${q.id}.err`, q.wrongFeedback]);
      for (const o of q.options || []) if (o.label) stringsToRender.push([`${q.id}.opt`, o.label]);
    }
  }
  for (const rq of reinf) {
    if (rq.prompt) stringsToRender.push([`${rq.id}.prompt`, rq.prompt]);
    for (const o of rq.options || []) if (o.label) stringsToRender.push([`${rq.id}.opt`, o.label]);
  }

  for (const [loc, txt] of stringsToRender) {
    const html = renderMathTextHtml(txt, { courseId });
    if (html.includes('\uE000') || html.includes('\uE001')) {
      renderErrors.push(`${loc}: דליפת placeholder פנימי ברינדור`);
    }
    if (!checkTagBalance(html)) {
      renderErrors.push(`${loc}: תגיות HTML לא מאוזנות ברינדור`);
    }
    const stripped = html.replace(/<[^>]+>/g, '');
    if (courseId !== '6110' && stripped.includes('⊢') && !String(txt).includes('⊢')) {
      renderErrors.push(`${loc}: קו ערך מוחלט/נורמה הפך לסימן לוגי ⊢`);
    }
    if (/[\u0590-\u05ff]−/.test(stripped) && !String(txt).includes('−')) {
      renderErrors.push(`${loc}: מקף מחבר בעברית הפך לסימן מינוס מתמטי`);
    }
  }

  // 4. Provenance verification check
  const sources = Array.isArray(lessonObj && lessonObj.officialSources) ? lessonObj.officialSources : [];
  if (sources.length === 0) {
    provenanceErrors.push('חסר officialSources[] (לא ניתן לסמן כמוכן בלי פרטי מקור מאושרים)');
    gaps.push('חסרים פרטי מקור מאושרים לשיעור זה.');
  } else {
    for (const s of sources) {
      if (!s.file || !s.role) provenanceErrors.push('רשומת מקור חסרה file או role');
    }
  }
  for (const u of units) {
    const p = u.provenance || {};
    for (const f of ['course', 'lesson', 'officialFile', 'slides']) {
      if (!p[f]) provenanceErrors.push(`יחידה ${u.id}: חסר provenance.${f}`);
    }
  }
  if (lessonObj && lessonObj.verificationNotice) {
    gaps.push(`הערת אימות מקור: ${lessonObj.verificationNotice}`);
  }

  // 5. Coverage check (core + reinforcement per unit + learningObjectives)
  if (!Array.isArray(lessonObj && lessonObj.learningObjectives) || lessonObj.learningObjectives.length === 0) {
    coverageErrors.push('חסרים יעדי למידה (learningObjectives)');
    gaps.push('לא הוגדרו יעדי למידה בשיעור.');
  }
  const reinfByUnit = new Map();
  for (const rq of reinf) {
    reinfByUnit.set(rq.unitId, (reinfByUnit.get(rq.unitId) || 0) + 1);
  }
  const perUnit = [];
  let coreTotal = 0;
  for (const u of units) {
    const cCnt = (u.questions || []).length;
    const rCnt = reinfByUnit.get(u.id) || 0;
    coreTotal += cCnt;
    perUnit.push({ unitId: u.id, core: cCnt, reinforcement: rCnt });
    if (cCnt < minCorePerUnit) {
      coverageErrors.push(`יחידה ${u.id}: ${cCnt} שאלות ליבה בלבד (יעד מינימלי למוכנות: ${minCorePerUnit})`);
      gaps.push(`כיסוי ליבה חסר ביחידה ${u.id} (${cCnt}/${minCorePerUnit}).`);
    }
    if (rCnt < minReinfPerUnit) {
      coverageErrors.push(`יחידה ${u.id}: ${rCnt} שאלות חיזוק בלבד (יעד מינימלי למוכנות: ${minReinfPerUnit})`);
      gaps.push(`כיסוי חיזוק חסר ביחידה ${u.id} (${rCnt}/${minReinfPerUnit}).`);
    }
  }

  const checks = [
    { id: 'schema', label: 'סכמת JSON וסוגי שאלות', passed: schemaErrors.length === 0, details: schemaErrors },
    { id: 'privacy', label: 'פרטיות, אבטחה ואתר סטטי', passed: privacyErrors.length === 0, details: privacyErrors },
    { id: 'rendering', label: 'תצוגה מתמטית וכיווניות RTL', passed: renderErrors.length === 0, details: renderErrors },
    { id: 'provenance', label: 'פרטי מקור וייחוס מאומתים', passed: provenanceErrors.length === 0, details: provenanceErrors },
    { id: 'coverage', label: 'כיסוי שאלות ליבה וחיזוק בכל יחידה', passed: coverageErrors.length === 0, details: coverageErrors }
  ];

  const passed = checks.every((c) => c.passed);
  return {
    passed,
    // Never auto-marks ready or publishes on local import!
    status: 'pending_review',
    checks,
    gaps,
    stats: {
      unitCount: units.length,
      coreCount: coreTotal,
      reinforcementCount: reinf.length,
      perUnit
    }
  };
}
