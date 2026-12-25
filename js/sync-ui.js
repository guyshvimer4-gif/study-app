// Incremental Sync Diff Checker & Course/Lesson JSON Import/Export UI
import { escapeHtml, formatRtlSafeHtml } from './bidi.js';
import {
  loadCustomBundles,
  upsertCustomLesson,
  upsertCustomCourse,
  deleteCustomLesson,
  deleteCustomCourse
} from './storage.js';

const ID_RE = /\b\d{8,9}\b/;
const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const EXCLUDED_PATTERNS = [
  '~$', 'דוח קריאה', 'מטלות', 'מבחני עבר', 'בחנים לדוגמא',
  'פתרון', 'with_answers', 'Principles-of-Neurobiology', 'Molecular Cell Biology',
  'Anna’s Archive', "Anna's Archive", 'תשלום מקדמה', 'אישור לימודים',
  'אישור גובה שכל', 'התאמות 26', 'מתווה מילואים', 'קובץ מעקב שנה א'
];

function isExcludedPath(relPath) {
  if (ID_RE.test(relPath)) return true;
  return EXCLUDED_PATTERNS.some((p) => relPath.includes(p));
}

function downloadJsonFile(filename, obj) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function renderSyncDialogBody(container, fetchJson) {
  let syncState = null;
  try {
    syncState = await fetchJson('data/sync-state.json');
  } catch {
    syncState = null;
  }

  const lastScan = syncState && syncState.lastScanAt
    ? new Date(syncState.lastScanAt).toLocaleString('he-IL')
    : 'טרם נשמרה נקודת סריקה';

  const courseRows = syncState && syncState.courses
    ? Object.entries(syncState.courses).map(([cid, info]) => `
        <tr>
          <td><span class="ltr-inline">${escapeHtml(cid)}</span></td>
          <td style="text-align:start;">${escapeHtml(info.name || cid)}</td>
          <td><span class="ltr-inline">${info.driveCount || 0}</span></td>
          <td><span class="ltr-inline">${info.localCount || 0}</span></td>
        </tr>
      `).join('')
    : '<tr><td colspan="4" style="text-align:start;">בגרסה המקוונת אין קובץ סנכרון פרטי (לשמירה על פרטיות). כדי להוסיף או לערוך קורסים/שיעורים משלכם בדפדפן, השתמשו בכפתור <strong>📦 ייבוא / ייצוא</strong>, או בצעו <span class="ltr-inline">Fork</span> לריפוזיטורי ב-<span class="ltr-inline">GitHub</span> כדי להקים עותק עצמאי.</td></tr>';

  const defaultPrompt = buildIncrementalPrompt(syncState, []);

  const adaptPrompt = [
    'יש בידיי את אפליקציית הלימוד הסטטית "גיא אפליקצית למידה" (מבוססת HTML/CSS/JS ו-JSON ב-RTL מלא).',
    'אנא התאם את האתר לקורסים ולחומרי הלימוד שלי (שאצרף כאן / בתיקייה המקומית או בדרייב):',
    '1. שמור על המבנה הקיים: data/catalog.json ו-data/courses/<courseId>/{index.json, lessons/lesson-XX.json} עם טעינה עצלה לפי שיעור.',
    '2. בנה לכל שיעור הסבר מדורג בעברית פשוטה + שאלות מקוריות (בחירה, התאמה/סידור עם תמיכה במקלדת, חישובים עם יחידות וטווח שגיאה, תשובה פתוחה עם מחוון, השלמת פסקה cloze_paragraph, וזיהוי טעות בפסקה spot_error כולל פסקאות תקינות) + משוב מיידי + דוגמה חלופית בטעות.',
    '3. אל תעתיק שאלות, פתרונות מטלות או קטעים מילוליים מהמקור, ואל תכלול מספרי ת״ז (8–9 ספרות), מיילים אישיים, ציונים או מזהי דרייב פרטיים.',
    '4. ציין לצד כל יחידה את שם קובץ המקור והשקופיות וסמן פערי חומר בשקיפות. התחל בפיילוט של קורס אחד ושיעור אחד לפני הרחבה לשאר הקורסים.'
  ].join('\n');

  container.innerHTML = `
    <section style="margin-block-end:1.1rem;">
      <p style="margin:0 0 0.65rem;font-size:0.92rem;color:var(--ink-secondary);">
        נקודת הסריקה האחרונה: <strong>${escapeHtml(lastScan)}</strong>.
        סריקה אינקרמנטלית בודקת <strong>רק קבצים חדשים או שהשתנו מאז הסריקה האחרונה</strong> ומדלגת אוטומטית על קבצים שלא השתנו, קובצי שורש, מסמכים אישיים, קובצי ת״ז וסריקות ספרים.
      </p>
      <div class="data-table-wrap">
        <table class="data-table">
          <thead><tr><th>קוד</th><th>קורס</th><th>קבצים שמופו (דרייב)</th><th>קבצים שמופו (מקומי)</th></tr></thead>
          <tbody>${courseRows}</tbody>
        </table>
      </div>
    </section>

    <section style="margin-block-end:1.1rem;padding:0.9rem;border:1px solid var(--border);border-radius:var(--radius-md);background:var(--bg-subtle);">
      <h3 style="margin:0 0 0.45rem;font-size:1rem;">1. בדיקת שינויים מיידית בדפדפן (ללא העלאת קבצים)</h3>
      <p style="margin:0 0 0.6rem;font-size:0.86rem;color:var(--ink-secondary);">
        בחרו את תיקיית הקורסים המקומית (למשל <code class="ltr-inline">תואר יאיייי</code>) — הדפדפן משווה רק שם, גודל ותאריך שינוי מול נקודת הסריקה האחרונה.
      </p>
      <div style="display:flex;flex-wrap:wrap;gap:0.5rem;align-items:center;">
        <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
          📂 בחירת תיקייה להשוואה אינקרמנטלית
          <input type="file" id="sync-dir-input" webkitdirectory multiple hidden />
        </label>
        <span id="sync-diff-status" style="font-size:0.85rem;color:var(--ink-muted);"></span>
      </div>
      <div id="sync-diff-results" style="margin-block-start:0.65rem;"></div>
    </section>

    <section style="margin-block-end:1rem;">
      <h3 style="margin:0 0 0.4rem;font-size:1rem;">2. פקודה מוכנה לסוכן (Antigravity) / טרמינל</h3>
      <p style="margin:0 0 0.45rem;font-size:0.85rem;color:var(--ink-secondary);">
        בטרמינל בתוך <code class="ltr-inline">אפליקצית לימוד</code>: <code class="ltr-inline">./scan_updates.sh</code> — או הדביקו את הפרומפט הבא לסוכן:
      </p>
      <textarea id="sync-prompt-ta" class="prompt-preview" style="min-block-size:9.5rem;" readonly>${escapeHtml(defaultPrompt)}</textarea>
      <div style="display:flex;flex-wrap:wrap;gap:0.5rem;align-items:center;margin-block-start:0.5rem;">
        <button type="button" id="btn-copy-sync-prompt" class="btn btn-primary btn-sm">העתק פקודת סריקה לסוכן</button>
        <span id="sync-copy-msg" class="copy-status" role="status" aria-live="polite"></span>
      </div>
    </section>
  `;

  const dirInput = container.querySelector('#sync-dir-input');
  const diffStatus = container.querySelector('#sync-diff-status');
  const diffResults = container.querySelector('#sync-diff-results');
  const promptTa = container.querySelector('#sync-prompt-ta');

  dirInput.addEventListener('change', () => {
    const files = Array.from(dirInput.files || []);
    if (files.length === 0) return;

    // Build lookup map of known local files from syncState
    const known = new Map();
    if (syncState && syncState.localFiles) {
      for (const f of syncState.localFiles) {
        known.set(f.key, f);
      }
    }

    const added = [];
    const modified = [];
    let skippedExcluded = 0;

    for (const f of files) {
      const rel = f.webkitRelativePath || f.name;
      if (rel.includes('/.') || rel.startsWith('.') || rel.includes('אפליקצית לימוד')) continue;
      if (isExcludedPath(rel)) {
        skippedExcluded += 1;
        continue;
      }
      // Match by normalized suffix "courseFolder/relPath" or exact filename+size
      const parts = rel.split('/');
      const key = parts.length >= 2 ? parts.slice(1).join('/') : rel;
      const mtimeSec = Math.floor((f.lastModified || 0) / 1000);
      const prev = known.get(key);
      if (!prev) {
        added.push({ key, size: f.size, mtime: mtimeSec });
      } else if (prev.size !== f.size || Math.abs(prev.mtime - mtimeSec) > 5) {
        modified.push({ key, size: f.size, mtime: mtimeSec });
      }
    }

    diffStatus.textContent = `נסרקו ${files.length} קבצים · ${added.length} חדשים · ${modified.length} שונו · ${skippedExcluded} מוחרגים/פרטיים דולגו.`;

    const deltaList = [
      ...added.map((x) => `[חדש] ${x.key}`),
      ...modified.map((x) => `[עודכן] ${x.key}`)
    ];

    if (deltaList.length === 0) {
      diffResults.innerHTML = '<p style="margin:0;color:var(--ok-ink);font-weight:600;">✓ אין קבצים חדשים או מעודכנים מאז הסריקה האחרונה!</p>';
    } else {
      diffResults.innerHTML = `
        <ul style="margin:0;padding-inline-start:1.2rem;font-size:0.86rem;max-block-size:11rem;overflow:auto;">
          ${deltaList.slice(0, 60).map((d) => `<li>${formatRtlSafeHtml(d)}</li>`).join('')}
          ${deltaList.length > 60 ? `<li>…ועוד ${deltaList.length - 60} קבצים</li>` : ''}
        </ul>
      `;
    }

    promptTa.value = buildIncrementalPrompt(syncState, deltaList);
  });

  container.querySelector('#btn-copy-sync-prompt').addEventListener('click', async () => {
    const msg = container.querySelector('#sync-copy-msg');
    try {
      await navigator.clipboard.writeText(promptTa.value);
      msg.textContent = '✓ הועתק ללוח!';
    } catch {
      promptTa.select();
      document.execCommand('copy');
      msg.textContent = '✓ הועתק ללוח!';
    }
    setTimeout(() => { msg.textContent = ''; }, 3000);
  });
}

function buildIncrementalPrompt(syncState, deltaList) {
  const ts = (syncState && syncState.lastScanAt) || 'הסריקה האחרונה';
  const lines = [
    `סרוק אינקרמנטלית רק קבצים חדשים או שהשתנו מאז נקודת הסריקה האחרונה (${ts}).`,
    `הרץ את הסקריפט ./scan_updates.sh בתוך תיקיית "אפליקצית לימוד" (או python3 sync_scan.py --drive --local "../"),`,
    `עדכן אך ורק את קובצי ה-JSON של השיעורים/הקורסים שהשתנו, שמור נקודת סריקה חדשה ב-data/sync-state.json,`,
    `והקפד לא לפתוח קובצי ת״ז, מסמכים אישיים, פתרונות מטלות או סריקות ספרים מלאות.`
  ];
  if (deltaList && deltaList.length > 0) {
    lines.push('', 'קבצים שזוהו כחדשים/מעודכנים בבדיקה המקומית:');
    deltaList.slice(0, 25).forEach((d) => lines.push(`- ${d}`));
  }
  return lines.join('\n');
}

export async function renderManageDialogBody(container, catalog, currentLessonContext, onDataChanged) {
  const bundles = loadCustomBundles();
  const customLessonEntries = Object.entries(bundles.lessons || {});
  const customCourseEntries = Object.entries(bundles.courses || {});

  const lessonTemplate = {
    courseId: '51102',
    courseName: 'שם הקורס',
    lessonId: 'lesson-custom-1',
    lessonNumber: 99,
    title: 'שיעור מותאם אישית: כותרת לדוגמה',
    subtitle: 'תיאור קצר של הנושא',
    officialSources: [{ file: 'my_lecture.pdf', role: 'מקור רשמי', coverage: 'שקופיות 1–20' }],
    excludedAndGaps: [],
    learningObjectives: ['מטרת למידה ראשונה'],
    formulaReference: [],
    units: [
      {
        id: 'u1',
        number: 1,
        title: 'יחידה 1: מושג יסוד',
        englishTitle: 'Core Concept',
        summary: 'תקציר היחידה',
        provenance: { course: 'שם הקורס', lesson: 'שיעור מותאם', officialFile: 'my_lecture.pdf', slides: 'שקופיות 1–10', gaps: [] },
        explanationBlocks: [{ heading: 'הסבר מרכזי', body: 'כתבו כאן הסבר ברור בעברית פשוטה.' }],
        pitfallBox: { title: 'שימו לב', text: 'נקודה שחשוב לא להתבלבל בה.' },
        questions: [
          {
            id: 'custom_u1_q1',
            type: 'single_choice',
            difficultyTag: 'הבנה',
            prompt: 'שאלת תרגול חדשה לדוגמה:',
            options: [
              { id: 'a', label: 'תשובה נכונה' },
              { id: 'b', label: 'מסיח לדוגמה' }
            ],
            correctOptionId: 'a',
            correctFeedback: 'כל הכבוד — הסבר למה זה נכון.',
            wrongFeedback: 'לא מדויק — הסבר מה לתקן.',
            remediation: { explanation: 'הסבר נוסף במילים אחרות.', example: 'דוגמה חלופית חדשה.' }
          }
        ]
      }
    ],
    reinforcementQuestions: []
  };

  const adaptPrompt = [
    'יש בידיי את אפליקציית הלימוד הסטטית "גיא אפליקצית למידה" (מבוססת HTML/CSS/JS ו-JSON ב-RTL מלא).',
    'אנא התאם את האתר לקורסים ולחומרי הלימוד שלי (שאצרף כאן / בתיקייה המקומית או בדרייב):',
    '1. שמור על המבנה הקיים: data/catalog.json ו-data/courses/<courseId>/{index.json, lessons/lesson-XX.json} עם טעינה עצלה לפי שיעור.',
    '2. בנה לכל שיעור הסבר מדורג בעברית פשוטה + שאלות מקוריות (בחירה, התאמה/סידור עם תמיכה במקלדת, חישובים עם יחידות וטווח שגיאה, תשובה פתוחה עם מחוון, השלמת פסקה cloze_paragraph, וזיהוי טעות בפסקה spot_error כולל פסקאות תקינות) + משוב מיידי + דוגמה חלופית בטעות.',
    '3. אל תעתיק שאלות, פתרונות מטלות או קטעים מילוליים מהמקור, ואל תכלול מספרי ת״ז (8–9 ספרות), מיילים אישיים, ציונים או מזהי דרייב פרטיים.',
    '4. ציין לצד כל יחידה את שם קובץ המקור והשקופיות וסמן פערי חומר בשקיפות. התחל בפיילוט של קורס אחד ושיעור אחד לפני הרחבה לשאר הקורסים.'
  ].join('\n');

  container.innerHTML = `
    <section style="margin-block-end:1.1rem;padding:0.9rem;border:1px solid var(--border);border-radius:var(--radius-md);background:var(--bg-subtle);">
      <h3 style="margin:0 0 0.45rem;font-size:1rem;">💾 הורדת קובץ האתר להרצה מקומית (ZIP)</h3>
      <p style="margin:0 0 0.55rem;font-size:0.86rem;color:var(--ink-secondary);">
        רוצים להריץ את האתר אופליין על המחשב או לערוך/להוסיף קורסים משלכם בחופשיות? הורידו את הגרסה העדכנית ביותר כקובץ <code class="ltr-inline">ZIP</code>:
      </p>
      <div style="display:flex;flex-wrap:wrap;gap:0.5rem;margin-block-end:0.6rem;">
        <a href="https://github.com/guyshvimer4-gif/study-app/archive/refs/heads/main.zip" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">⬇ הורדת האתר כקובץ ZIP להרצה מקומית</a>
        <a href="https://github.com/guyshvimer4-gif/study-app" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">🔗 פתיחה ב־GitHub ל־Fork</a>
      </div>
      <ol style="margin:0;padding-inline-start:1.25rem;font-size:0.83rem;color:var(--ink-secondary);">
        <li>חלצו את קובץ ה־<code class="ltr-inline">ZIP</code> לתיקייה במחשב.</li>
        <li><strong>ב־Windows:</strong> לחיצה כפולה על <code class="ltr-inline">run_local.bat</code>.</li>
        <li><strong>ב־Mac:</strong> לחיצה כפולה על <code class="ltr-inline">run_local.command</code> (או <code class="ltr-inline">./run_local.sh</code> בטרמינל) — ופתחו <code class="ltr-inline">http://localhost:8765</code>.</li>
      </ol>
    </section>

    <section style="margin-block-end:1.1rem;">
      <h3 style="margin:0 0 0.45rem;font-size:1rem;">ייבוא וייצוא שיעורים וקורסים (JSON)</h3>
      <p style="margin:0 0 0.6rem;font-size:0.9rem;color:var(--ink-secondary);">
        כל משתמש יכול לייצא או לייבא שיעורים וקורסים בפורמט <code class="ltr-inline">JSON</code> — החומרים המותאמים נשמרים מקומית בדפדפן בלי לשנות את קובצי המקור.
      </p>
      <div style="display:flex;flex-wrap:wrap;gap:0.5rem;">
        <button type="button" id="btn-dl-template" class="btn btn-secondary btn-sm">⬇ הורדת תבנית שיעור ריקה (JSON)</button>
        ${currentLessonContext ? '<button type="button" id="btn-dl-current-lesson" class="btn btn-secondary btn-sm">⬇ ייצוא השיעור הפעיל (JSON)</button>' : ''}
        <label class="btn btn-primary btn-sm" style="cursor:pointer;">
          ⬆ ייבוא קובץ שיעור או קורס (JSON)
          <input type="file" id="import-json-input" accept=".json,application/json" hidden />
        </label>
      </div>
      <div id="import-status" style="margin-block-start:0.6rem;font-size:0.88rem;" role="status" aria-live="polite"></div>
    </section>

    <section style="margin-block-end:1.1rem;padding:0.9rem;border:1px solid var(--border);border-radius:var(--radius-md);background:var(--bg-subtle);">
      <h3 style="margin:0 0 0.4rem;font-size:1rem;">🤖 פרומפט לסוכן AI להתאמת האתר לקורסים שלכם</h3>
      <p style="margin:0 0 0.5rem;font-size:0.84rem;color:var(--ink-secondary);">
        העתיקו והדביקו לסוכן AI (Antigravity / Cursor / Claude / ChatGPT) יחד עם קובץ ה־ZIP וחומרי הקורסים שלכם:
      </p>
      <textarea id="adapt-prompt-ta" class="prompt-preview" style="min-block-size:9.5rem;" readonly>${escapeHtml(adaptPrompt)}</textarea>
      <div style="display:flex;flex-wrap:wrap;gap:0.5rem;align-items:center;margin-block-start:0.5rem;">
        <button type="button" id="btn-copy-adapt-prompt" class="btn btn-primary btn-sm">העתק פרומפט התאמה לסוכן</button>
        <span id="adapt-copy-msg" class="copy-status" role="status" aria-live="polite"></span>
      </div>
    </section>

    <section>
      <h3 style="margin:0 0 0.45rem;font-size:1rem;">חומרים מותאמים שמיובאים בדפדפן זה</h3>
      ${customCourseEntries.length === 0 && customLessonEntries.length === 0
        ? '<p style="margin:0;font-size:0.86rem;color:var(--ink-muted);">אין כרגע שיעורים או קורסים מותאמים שמיובאים בדפדפן זה.</p>'
        : `
          <ul style="margin:0;padding-inline-start:1.2rem;font-size:0.88rem;">
            ${customCourseEntries.map(([cid, c]) => `
              <li style="margin-block-end:0.35rem;">
                קורס: <strong>${escapeHtml(c.name)} (${escapeHtml(cid)})</strong>
                <button type="button" class="btn btn-ghost btn-sm" data-del-course="${escapeHtml(cid)}">הסר</button>
              </li>
            `).join('')}
            ${customLessonEntries.map(([k, l]) => `
              <li style="margin-block-end:0.35rem;">
                שיעור: <strong>${escapeHtml(l.title)}</strong> (קורס <span class="ltr-inline">${escapeHtml(l.courseId)}</span>)
                <a href="#/course/${encodeURIComponent(l.courseId)}/lesson/${encodeURIComponent(l.lessonId)}" class="btn btn-secondary btn-sm">פתח</a>
                <button type="button" class="btn btn-ghost btn-sm" data-del-lesson="${escapeHtml(k)}">הסר</button>
              </li>
            `).join('')}
          </ul>
        `}
    </section>
  `;

  container.querySelector('#btn-dl-template').addEventListener('click', () => {
    downloadJsonFile('lesson-template.json', lessonTemplate);
  });

  const adaptBtn = container.querySelector('#btn-copy-adapt-prompt');
  if (adaptBtn) {
    adaptBtn.addEventListener('click', async () => {
      const ta = container.querySelector('#adapt-prompt-ta');
      const msg = container.querySelector('#adapt-copy-msg');
      try {
        await navigator.clipboard.writeText(ta.value);
        msg.textContent = '✓ הפרומפט הועתק ללוח!';
      } catch {
        ta.select();
        document.execCommand('copy');
        msg.textContent = '✓ הפרומפט הועתק ללוח!';
      }
      setTimeout(() => { msg.textContent = ''; }, 3000);
    });
  }

  const curBtn = container.querySelector('#btn-dl-current-lesson');
  if (curBtn && currentLessonContext) {
    curBtn.addEventListener('click', () => {
      const { courseId, lessonId, lessonData } = currentLessonContext;
      downloadJsonFile(`${courseId}-${lessonId}.json`, lessonData);
    });
  }

  const impInput = container.querySelector('#import-json-input');
  const impStatus = container.querySelector('#import-status');
  impInput.addEventListener('change', async () => {
    const file = impInput.files && impInput.files[0];
    if (!file) return;
    try {
      const raw = await file.text();
      if (ID_RE.test(raw)) {
        impStatus.innerHTML = '<span style="color:var(--err-ink);">✗ הקובץ נדחה בבדיקת פרטיות: זוהה רצף של 8–9 ספרות (חשד למספר ת״ז).</span>';
        return;
      }
      const obj = JSON.parse(raw);
      if (obj.courseId && !SAFE_ID_RE.test(String(obj.courseId))) {
        impStatus.innerHTML = '<span style="color:var(--err-ink);">✗ מזהה קורס (courseId) לא תקין. מותרות אותיות באנגלית, ספרות, מקף או קו תחתון בלבד.</span>';
        return;
      }
      if (obj.lessonId && !SAFE_ID_RE.test(String(obj.lessonId))) {
        impStatus.innerHTML = '<span style="color:var(--err-ink);">✗ מזהה שיעור (lessonId) לא תקין. מותרות אותיות באנגלית, ספרות, מקף או קו תחתון בלבד.</span>';
        return;
      }
      if (obj.lessonId && obj.courseId && Array.isArray(obj.units)) {
        upsertCustomLesson(obj);
        impStatus.innerHTML = `<span style="color:var(--ok-ink);">✓ השיעור "${escapeHtml(obj.title || obj.lessonId)}" יובא בהצלחה לקורס ${escapeHtml(obj.courseId)}!</span>`;
        if (onDataChanged) onDataChanged();
      } else if (obj.courseId && Array.isArray(obj.lessons)) {
        upsertCustomCourse(obj);
        impStatus.innerHTML = `<span style="color:var(--ok-ink);">✓ אינדקס הקורס "${escapeHtml(obj.name || obj.courseId)}" יובא בהצלחה!</span>`;
        if (onDataChanged) onDataChanged();
      } else {
        impStatus.innerHTML = '<span style="color:var(--err-ink);">✗ מבנה JSON לא מזוהה. יש לייבא קובץ שיעור (עם courseId, lessonId, units) או קובץ אינדקס קורס.</span>';
      }
    } catch (e) {
      impStatus.innerHTML = `<span style="color:var(--err-ink);">✗ שגיאה בקריאת JSON: ${escapeHtml(e.message)}</span>`;
    }
  });

  container.querySelectorAll('[data-del-lesson]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [cid, lid] = btn.dataset.delLesson.split(':');
      deleteCustomLesson(cid, lid);
      if (onDataChanged) onDataChanged();
      renderManageDialogBody(container, catalog, currentLessonContext, onDataChanged);
    });
  });

  container.querySelectorAll('[data-del-course]').forEach((btn) => {
    btn.addEventListener('click', () => {
      deleteCustomCourse(btn.dataset.delCourse);
      if (onDataChanged) onDataChanged();
      renderManageDialogBody(container, catalog, currentLessonContext, onDataChanged);
    });
  });
}
