// Incremental Sync Diff Checker (Baseline vs Sync + SHA-256) & Course/Lesson JSON Import/Export UI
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
const BROWSER_BASELINE_KEY = 'hebrew_study_pilot_v1:browser_scan_baseline_v1';
const EXCLUDED_PATTERNS = [
  '~$', 'דוח קריאה', 'מטלות', 'מבחני עבר', 'בחנים לדוגמא',
  'פתרון', 'with_answers', 'Principles-of-Neurobiology', 'Molecular Cell Biology',
  'Anna’s Archive', "Anna's Archive", 'תשלום מקדמה', 'אישור לימודים',
  'אישור גובה שכל', 'התאמות 26', 'מתווה מילואים', 'קובץ מעקב שנה א',
  'sync-state.json', 'תפיסת נסיבות.pdf'
];

function isExcludedPath(relPath) {
  if (ID_RE.test(relPath)) return true;
  if (relPath.includes('/data/courses/') || relPath.includes('/.git/')) return true;
  return EXCLUDED_PATTERNS.some((p) => relPath.includes(p));
}

function loadBrowserBaseline() {
  try {
    const raw = localStorage.getItem(BROWSER_BASELINE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.files)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveBrowserBaseline(baselineObj) {
  try {
    localStorage.setItem(BROWSER_BASELINE_KEY, JSON.stringify(baselineObj));
    return true;
  } catch {
    return false;
  }
}

function clearBrowserBaseline() {
  try {
    localStorage.removeItem(BROWSER_BASELINE_KEY);
  } catch {
    // ignore storage errors
  }
}

async function computeSha256Hex(file) {
  if (!window.crypto || !window.crypto.subtle) return null;
  try {
    const buf = await file.arrayBuffer();
    const digest = await window.crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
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

function resolveBaseline(syncState, browserBaseline) {
  if (browserBaseline && Array.isArray(browserBaseline.files) && browserBaseline.files.length > 0) {
    return {
      source: 'browser',
      timestamp: browserBaseline.savedAt,
      files: browserBaseline.files
    };
  }
  if (syncState && syncState.lastScanAt && Array.isArray(syncState.localFiles) && syncState.localFiles.length > 0) {
    return {
      source: 'private_manifest',
      timestamp: syncState.lastScanAt,
      files: syncState.localFiles
    };
  }
  return null;
}

export async function renderSyncDialogBody(container, fetchJson) {
  let syncState = null;
  try {
    syncState = await fetchJson('data/sync-state.json');
  } catch {
    syncState = null;
  }

  let browserBaseline = loadBrowserBaseline();
  let activeBaseline = resolveBaseline(syncState, browserBaseline);
  let lastSnapshot = null;

  const baselineStatusText = activeBaseline
    ? (activeBaseline.source === 'browser'
      ? `קו בסיס מקומי בדפדפן (${new Date(activeBaseline.timestamp).toLocaleString('he-IL')} · ${activeBaseline.files.length} קבצים)`
      : `מניפסט פרטי מקומי (${new Date(activeBaseline.timestamp).toLocaleString('he-IL')} · ${activeBaseline.files.length} קבצים)`)
    : 'טרם נקבע קו בסיס';

  const courseRows = syncState && syncState.courses
    ? Object.entries(syncState.courses).map(([cid, info]) => `
        <tr>
          <td><span class="ltr-inline">${escapeHtml(cid)}</span></td>
          <td style="text-align:start;">${escapeHtml(info.name || cid)}</td>
          <td><span class="ltr-inline">${info.driveCount || 0}</span></td>
          <td><span class="ltr-inline">${info.localCount || 0}</span></td>
        </tr>
      `).join('')
    : '<tr><td colspan="4" style="text-align:start;"><strong>טרם נקבע קו בסיס פרטי בשרת:</strong> קובץ המניפסט הפרטי (<code class="ltr-inline">data/sync-state.json</code>) אינו מתווסף לענף הציבורי לשמירה על פרטיות. כדי לקבוע קו בסיס מקומי בדפדפן זה בחרו תיקייה למטה, או הריצו מקומית <code class="ltr-inline">sync_scan_template.py</code>.</td></tr>';

  const defaultPrompt = buildIncrementalPrompt(activeBaseline, []);

  container.innerHTML = `
    <section style="margin-block-end:1rem;padding:0.85rem;border:1px solid var(--border);border-radius:var(--radius-md);background:var(--bg-subtle);">
      <p style="margin:0 0 0.45rem;font-size:0.92rem;">
        מצב קו בסיס נוכחי: <strong id="sync-baseline-label">${escapeHtml(baselineStatusText)}</strong>
      </p>
      <ul style="margin:0;padding-inline-start:1.2rem;font-size:0.84rem;color:var(--ink-secondary);">
        <li><strong>הפרדת קו בסיס מסנכרון:</strong> כשאין מניפסט קודם מוצג <strong>״טרם נקבע קו בסיס״</strong> — בחירת תיקייה ראשונה קובעת קו בסיס בלי לדווח שכל הקבצים חדשים ובלי להציג את האתר כאילו פורסם מחדש.</li>
        <li><strong>סינון ראשוני + SHA-256:</strong> שם/נתיב, גודל וזמן שינוי משמשים סינון ראשוני בלבד; כשנדרש אימות תכולה מתבצעת השוואת <strong>SHA-256</strong>. קובץ ששינה שם או זמן בלבד אינו דורש חידוש שיעור.</li>
        <li><strong>פעולה מקומית לדפדפן בלבד:</strong> בחירת תיקייה וייבוא JSON פועלים מקומית בדפדפן זה בלבד ואינם מפרסמים את האתר — <strong>רק בנייה ופרסום מחליפים את נתוני ברירת המחדל לכולם</strong>.</li>
      </ul>
    </section>

    <section style="margin-block-end:1.1rem;">
      <div class="data-table-wrap">
        <table class="data-table">
          <thead><tr><th>קוד</th><th>קורס</th><th>פריטים (דרייב)</th><th>קבצים (מקומי)</th></tr></thead>
          <tbody>${courseRows}</tbody>
        </table>
      </div>
    </section>

    <section style="margin-block-end:1.1rem;padding:0.9rem;border:1px solid var(--border);border-radius:var(--radius-md);background:var(--bg-subtle);">
      <h3 style="margin:0 0 0.45rem;font-size:1rem;">1. בדיקת שינויים מקומית בדפדפן (ללא העלאת קבצים)</h3>
      <p style="margin:0 0 0.6rem;font-size:0.86rem;color:var(--ink-secondary);">
        בחרו את תיקיית הקורסים המקומית במחשב. הקבצים נבדקים מקומית בדפדפן בלבד (סינון ראשוני לפי נתיב/גודל/זמן שינוי ואימות תכולה באמצעות <span class="ltr-inline">SHA-256</span>). פעולה זו אינה משנה את נתוני הלימוד שלכם ואינה מפרסמת את האתר.
      </p>
      <label style="display:inline-flex;align-items:center;gap:0.4rem;font-size:0.84rem;margin-block-end:0.65rem;cursor:pointer;">
        <input type="checkbox" id="sync-force-sha256" />
        <span>אמת <span class="ltr-inline">SHA-256</span> מלא לכל הקבצים (גם אם גודל וזמן שינוי לא השתנו)</span>
      </label>
      <div style="display:flex;flex-wrap:wrap;gap:0.5rem;align-items:center;">
        <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
          📂 בחירת תיקייה (קביעת קו בסיס / השוואה)
          <input type="file" id="sync-dir-input" webkitdirectory multiple hidden />
        </label>
        <button type="button" id="btn-save-browser-baseline" class="btn btn-secondary btn-sm" hidden>💾 שמור תמונת מצב כקו בסיס בדפדפן</button>
        <button type="button" id="btn-clear-browser-baseline" class="btn btn-ghost btn-sm" ${browserBaseline ? '' : 'hidden'}>איפוס קו בסיס מקומי</button>
        <span id="sync-diff-status" style="font-size:0.85rem;color:var(--ink-muted);" role="status" aria-live="polite"></span>
      </div>
      <div id="sync-diff-results" style="margin-block-start:0.65rem;"></div>
    </section>

    <section style="margin-block-end:1rem;">
      <h3 style="margin:0 0 0.4rem;font-size:1rem;">2. פקודה מוכנה לסריקה מקומית / סוכן</h3>
      <p style="margin:0 0 0.45rem;font-size:0.85rem;color:var(--ink-secondary);">
        בטרמינל מקומי (עם מניפסט פרטי שאינו עולה לענף הציבורי): <code class="ltr-inline">python3 sync_scan_template.py --local &lt;courses_dir&gt; --state &lt;private_manifest.json&gt;</code> — או הדביקו את הפרומפט הבא לסוכן:
      </p>
      <textarea id="sync-prompt-ta" class="prompt-preview" style="min-block-size:9.5rem;" readonly>${escapeHtml(defaultPrompt)}</textarea>
      <div style="display:flex;flex-wrap:wrap;gap:0.5rem;align-items:center;margin-block-start:0.5rem;">
        <button type="button" id="btn-copy-sync-prompt" class="btn btn-primary btn-sm">העתק פקודת סריקה לסוכן</button>
        <span id="sync-copy-msg" class="copy-status" role="status" aria-live="polite"></span>
      </div>
    </section>
  `;

  const dirInput = container.querySelector('#sync-dir-input');
  const forceShaCb = container.querySelector('#sync-force-sha256');
  const baselineLabel = container.querySelector('#sync-baseline-label');
  const saveBaselineBtn = container.querySelector('#btn-save-browser-baseline');
  const clearBaselineBtn = container.querySelector('#btn-clear-browser-baseline');
  const diffStatus = container.querySelector('#sync-diff-status');
  const diffResults = container.querySelector('#sync-diff-results');
  const promptTa = container.querySelector('#sync-prompt-ta');

  saveBaselineBtn.addEventListener('click', () => {
    if (!lastSnapshot) return;
    const savedObj = {
      savedAt: new Date().toISOString(),
      files: lastSnapshot
    };
    saveBrowserBaseline(savedObj);
    browserBaseline = savedObj;
    activeBaseline = resolveBaseline(syncState, browserBaseline);
    baselineLabel.textContent = `קו בסיס מקומי בדפדפן (${new Date(savedObj.savedAt).toLocaleString('he-IL')} · ${savedObj.files.length} קבצים)`;
    saveBaselineBtn.hidden = true;
    clearBaselineBtn.hidden = false;
    diffStatus.textContent = '✓ קו הבסיס המקומי בדפדפן עודכן (מקומי לדפדפן זה בלבד; האתר לא פורסם מחדש ונתוני הלימוד לא אופסו).';
  });

  clearBaselineBtn.addEventListener('click', () => {
    clearBrowserBaseline();
    browserBaseline = null;
    activeBaseline = resolveBaseline(syncState, null);
    baselineLabel.textContent = activeBaseline
      ? `מניפסט פרטי מקומי (${new Date(activeBaseline.timestamp).toLocaleString('he-IL')} · ${activeBaseline.files.length} קבצים)`
      : 'טרם נקבע קו בסיס';
    clearBaselineBtn.hidden = true;
    saveBaselineBtn.hidden = true;
    diffResults.innerHTML = '';
    diffStatus.textContent = 'קו הבסיס המקומי בדפדפן נוקה (נתוני הלימוד וההתקדמות נשמרו ללא שינוי).';
    promptTa.value = buildIncrementalPrompt(activeBaseline, []);
  });

  dirInput.addEventListener('change', async () => {
    const files = Array.from(dirInput.files || []);
    if (files.length === 0) return;

    diffStatus.textContent = `מבצע סינון ראשוני ואימות SHA-256 עבור ${files.length} קבצים...`;
    diffResults.innerHTML = '';
    saveBaselineBtn.hidden = true;

    const eligible = [];
    let skippedExcluded = 0;

    for (const f of files) {
      const rel = f.webkitRelativePath || f.name;
      if (rel.includes('/.') || rel.startsWith('.')) continue;
      if (isExcludedPath(rel)) {
        skippedExcluded += 1;
        continue;
      }
      const parts = rel.split('/');
      const key = parts.length >= 2 ? parts.slice(1).join('/') : rel;
      const mtimeSec = Math.floor((f.lastModified || 0) / 1000);
      eligible.push({ file: f, key, size: f.size, mtime: mtimeSec });
    }

    const cryptoAvailable = Boolean(window.crypto && window.crypto.subtle);

    // Case A: No prior baseline -> establish initial baseline without reporting all files as new!
    if (!activeBaseline) {
      const snapshot = [];
      for (const item of eligible) {
        const sha256 = cryptoAvailable ? await computeSha256Hex(item.file) : null;
        snapshot.push({ key: item.key, size: item.size, mtime: item.mtime, sha256 });
      }
      const savedObj = { savedAt: new Date().toISOString(), files: snapshot };
      saveBrowserBaseline(savedObj);
      browserBaseline = savedObj;
      activeBaseline = resolveBaseline(syncState, browserBaseline);
      lastSnapshot = snapshot;

      baselineLabel.textContent = `קו בסיס מקומי בדפדפן (${new Date(savedObj.savedAt).toLocaleString('he-IL')} · ${snapshot.length} קבצים)`;
      clearBaselineBtn.hidden = false;
      diffStatus.textContent = `נקבע קו בסיס ראשוני בדפדפן (${snapshot.length} קבצים תקינים, ${skippedExcluded} מוחרגים/פרטיים דולגו).`;
      diffResults.innerHTML = `
        <div style="padding:0.75rem;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--surface);font-size:0.86rem;">
          <p style="margin:0 0 0.4rem;"><strong>טרם נקבע קו בסיס קודם</strong> — ולכן התיקייה נשמרה כעת כ<strong>קו בסיס ראשוני מקומי בדפדפן זה בלבד</strong> (${cryptoAvailable ? 'כולל טביעות SHA-256' : 'ללא SHA-256 — נדרש HTTPS או localhost'}).</p>
          <p style="margin:0;color:var(--ink-secondary);">הקבצים <strong>לא</strong> דווחו כחדשים והאתר <strong>לא</strong> פורסם מחדש. בבדיקה הבאה של התיקייה יוצגו רק שינויי תוכן אמיתיים מול קו בסיס זה.</p>
        </div>
      `;
      promptTa.value = buildIncrementalPrompt(activeBaseline, []);
      return;
    }

    // Case B: Prior baseline exists -> pre-filter by (key, size, mtime), verify content via SHA-256
    const knownByKey = new Map();
    const knownByHash = new Map();
    for (const prev of activeBaseline.files) {
      knownByKey.set(prev.key, prev);
      if (prev.sha256) {
        if (!knownByHash.has(prev.sha256)) knownByHash.set(prev.sha256, []);
        knownByHash.get(prev.sha256).push(prev.key);
      }
    }

    const forceFullSha = Boolean(forceShaCb && forceShaCb.checked);
    const added = [];
    const modified = [];
    const modifiedNoBaselineHash = [];
    const renamedOnly = [];
    const mtimeOnly = [];
    const nextSnapshot = [];

    for (const item of eligible) {
      const prev = knownByKey.get(item.key);
      const fastMatch = Boolean(
        prev &&
        prev.size === item.size &&
        Math.abs((prev.mtime || 0) - item.mtime) <= 5
      );

      if (fastMatch && !forceFullSha) {
        nextSnapshot.push({
          key: item.key,
          size: item.size,
          mtime: item.mtime,
          sha256: prev.sha256 || null
        });
        continue;
      }

      const curHash = cryptoAvailable ? await computeSha256Hex(item.file) : null;
      nextSnapshot.push({
        key: item.key,
        size: item.size,
        mtime: item.mtime,
        sha256: curHash || (prev && prev.sha256) || null
      });

      if (prev) {
        if (curHash && prev.sha256) {
          if (curHash === prev.sha256) {
            if (!fastMatch) mtimeOnly.push({ key: item.key });
          } else {
            modified.push({ key: item.key, size: item.size, mtime: item.mtime });
          }
        } else if (!fastMatch) {
          modifiedNoBaselineHash.push({ key: item.key, size: item.size, mtime: item.mtime });
        }
      } else {
        if (curHash && knownByHash.has(curHash)) {
          renamedOnly.push({ key: item.key, oldKey: knownByHash.get(curHash)[0] });
        } else {
          added.push({ key: item.key, size: item.size, mtime: item.mtime });
        }
      }
    }

    lastSnapshot = nextSnapshot;
    saveBaselineBtn.hidden = false;

    const realChangesCount = added.length + modified.length + modifiedNoBaselineHash.length;
    const metaOnlyCount = renamedOnly.length + mtimeOnly.length;

    diffStatus.textContent = `נסרקו ${eligible.length} קבצים תקינים (${skippedExcluded} מוחרגים דולגו) · ${realChangesCount} שינויי תוכן ממשיים · ${metaOnlyCount} שינוי שם/זמן בלבד (ללא צורך בחידוש שיעור).`;

    const deltaList = [
      ...added.map((x) => `[חדש] ${x.key}`),
      ...modified.map((x) => `[תוכן שונה — SHA-256] ${x.key}`),
      ...modifiedNoBaselineHash.map((x) => `[גודל/זמן שונה — נדרש אימות SHA-256 במניפסט] ${x.key}`)
    ];

    let html = '';
    if (realChangesCount === 0) {
      html += '<p style="margin:0 0 0.5rem;color:var(--ok-ink);font-weight:600;">✓ לא זוהו שינויי תוכן ממשיים הדורשים חידוש שיעור מול קו הבסיס.</p>';
    } else {
      html += `
        <div style="margin-block-end:0.65rem;">
          <p style="margin:0 0 0.35rem;font-weight:700;font-size:0.88rem;">שינויי תוכן ממשיים (דורשים עדכון שיעור, בנייה ופרסום):</p>
          <ul style="margin:0;padding-inline-start:1.2rem;font-size:0.85rem;max-block-size:10rem;overflow:auto;">
            ${deltaList.slice(0, 60).map((d) => `<li>${formatRtlSafeHtml(d)}</li>`).join('')}
            ${deltaList.length > 60 ? `<li>…ועוד ${deltaList.length - 60} קבצים</li>` : ''}
          </ul>
        </div>
      `;
    }

    if (metaOnlyCount > 0) {
      html += `
        <div style="padding:0.6rem 0.75rem;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--surface);font-size:0.84rem;color:var(--ink-secondary);margin-block-end:0.5rem;">
          <strong>שינוי שם או זמן שינוי בלבד (SHA-256 זהה — אין צורך לחדש שיעור):</strong>
          <ul style="margin:0.35rem 0 0;padding-inline-start:1.2rem;max-block-size:7rem;overflow:auto;">
            ${renamedOnly.slice(0, 20).map((r) => `<li>[שם שונה בלבד] ${formatRtlSafeHtml(r.oldKey)} ← ${formatRtlSafeHtml(r.key)}</li>`).join('')}
            ${mtimeOnly.slice(0, 20).map((m) => `<li>[זמן שינוי בלבד] ${formatRtlSafeHtml(m.key)}</li>`).join('')}
          </ul>
        </div>
      `;
    }

    html += '<p style="margin:0;font-size:0.82rem;color:var(--ink-muted);">הערה: בדיקה זו פועלת מקומית בדפדפן בלבד ואינה מפרסמת מחדש את האתר. רק בנייה ופרסום של קובצי האתר מחליפים את נתוני ברירת המחדל לכולם.</p>';
    diffResults.innerHTML = html;

    promptTa.value = buildIncrementalPrompt(activeBaseline, deltaList);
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

function buildIncrementalPrompt(activeBaseline, deltaList) {
  const ts = (activeBaseline && activeBaseline.timestamp) || 'טרם נקבע קו בסיס';
  const lines = [
    `בצע בדיקת סנכרון אינקרמנטלית מול המניפסט הפרטי המקומי (מצב קו בסיס: ${ts}).`,
    `השתמש ב-sync_scan_template.py (או בסקריפט המקומי שלך) עם סינון ראשוני לפי שם/גודל/זמן שינוי ואימות תכולה ב-SHA-256:`,
    `1. אם אין מניפסט קודם — קבע קו בסיס בלבד ("טרם נקבע קו בסיס") בלי לדווח שכל הקבצים חדשים.`,
    `2. קובץ ששינה שם או זמן שינוי בלבד (SHA-256 זהה) אינו דורש חידוש שיעור.`,
    `3. עדכן רק שיעורים שתוכנם השתנה בפועל, שמור את המניפסט הפרטי מקומית בלבד (לעולם לא להעלות את data/sync-state.json לענף הציבורי), והצג diff לפני בנייה ופרסום.`,
    `4. הקפד לא לפתוח קובצי ת״ז, מסמכים אישיים, פתרונות מטלות או סריקות ספרים מלאות.`
  ];
  if (deltaList && deltaList.length > 0) {
    lines.push('', 'שינויי תוכן שזוהו בבדיקה המקומית בדפדפן:');
    deltaList.slice(0, 25).forEach((d) => lines.push(`- ${d}`));
  }
  return lines.join('\n');
}

export async function renderManageDialogBody(container, catalog, currentLessonContext, onDataChanged) {
  const bundles = loadCustomBundles();
  const customLessonEntries = Object.entries(bundles.lessons || {});
  const customCourseEntries = Object.entries(bundles.courses || {});
  const activeCourseIds = new Set((catalog && catalog.courses ? catalog.courses : []).map((c) => c.id));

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
      <h3 style="margin:0 0 0.45rem;font-size:1rem;">ייבוא וייצוא שיעורים וקורסים (JSON) — מקומי לדפדפן זה בלבד</h3>
      <div style="margin:0 0 0.65rem;padding:0.7rem 0.85rem;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--bg-subtle);font-size:0.84rem;color:var(--ink-secondary);">
        <ul style="margin:0;padding-inline-start:1.2rem;">
          <li><strong>מקומי לדפדפן בלבד:</strong> ייבוא JSON נשמר ב־<code class="ltr-inline">localStorage</code> של דפדפן זה בלבד ואינו מפרסם שינויים לאתר. <strong>רק בנייה ופרסום מחליפים את נתוני ברירת המחדל לכולם.</strong></li>
          <li><strong>עדיפות על שיעור ברירת מחדל:</strong> ייבוא שיעור עם מזהה (<code class="ltr-inline">lessonId</code>) קיים <strong>יגבור (Override)</strong> על שיעור ברירת המחדל בדפדפן זה.</li>
          <li><strong>השוואה בטוחה ללא איפוס התקדמות:</strong> להשוואה מול גרסת ברירת המחדל הנקייה פתחו את האתר ב<strong>חלון פרטי נקי (Incognito)</strong> — אל תאפסו את נתוני הלימוד שלכם. הסרת ייבוא למטה מחזירה את ברירת המחדל תוך שמירה מלאה על ההתקדמות.</li>
        </ul>
      </div>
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
                קורס: <strong>${escapeHtml(c.name)} (${escapeHtml(cid)})</strong>${activeCourseIds.has(cid) ? ' <span class="badge badge-warn">גובר על ברירת המחדל</span>' : ''}
                <button type="button" class="btn btn-ghost btn-sm" data-del-course="${escapeHtml(cid)}">הסר ייבוא (שמור התקדמות)</button>
              </li>
            `).join('')}
            ${customLessonEntries.map(([k, l]) => `
              <li style="margin-block-end:0.35rem;">
                שיעור: <strong>${escapeHtml(l.title)}</strong> (קורס <span class="ltr-inline">${escapeHtml(l.courseId)}</span>, מזהה <span class="ltr-inline">${escapeHtml(l.lessonId)}</span>)${activeCourseIds.has(l.courseId) ? ' <span class="badge badge-warn">ייבוא מקומי (עשוי לגבור על ברירת המחדל)</span>' : ''}
                <a href="#/course/${encodeURIComponent(l.courseId)}/lesson/${encodeURIComponent(l.lessonId)}" class="btn btn-secondary btn-sm">פתח</a>
                <button type="button" class="btn btn-ghost btn-sm" data-del-lesson="${escapeHtml(k)}">הסר ייבוא (שמור התקדמות)</button>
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
        impStatus.innerHTML = `<span style="color:var(--ok-ink);">✓ השיעור "${escapeHtml(obj.title || obj.lessonId)}" יובא מקומית לדפדפן זה בלבד לקורס ${escapeHtml(obj.courseId)} (אם קיים שיעור ברירת מחדל באותו מזהה — הייבוא גובר עליו בדפדפן זה; נתוני הלימוד לא אופסו).</span>`;
        if (onDataChanged) onDataChanged();
      } else if (obj.courseId && Array.isArray(obj.lessons)) {
        upsertCustomCourse(obj);
        impStatus.innerHTML = `<span style="color:var(--ok-ink);">✓ אינדקס הקורס "${escapeHtml(obj.name || obj.courseId)}" יובא מקומית לדפדפן זה בלבד (נתוני הלימוד לא אופסו).</span>`;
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
