import { computeUnitMastery } from './storage.js';

const COURSE_GUIDANCE_FALLBACKS = {
  '51102': 'הקפד לכתוב נוסחאות ומספרים שליליים בבהירות (למשל S\' = |b|·S), ולהשתמש במוסכמת הקורס לשונות תיאורית (חלוקה ב-n).',
  '6116': 'הקפד לבקש דרך פתרון מלאה, חלוקה מסודרת למקרים לפי פרמטר ונימוק אלגברי לפני הצגת התשובה הסופית.',
  '6141': 'כתוב שאלות פייתון בסגנון חיזוי פלט, מעקב קריאות פונקציה ומימוש קצר ממפרט — ללא גישה לקבצים חיצוניים או לרשת.',
  '6112': 'שלב נתונים סינתטיים חדשים לכלל פונולוגי, ניתוח מבנה תחבירי/מבחני צירוף, או הבחנה בין entailment, presupposition ו-implicature.',
  '51101': 'התמקד בתכנון ניסוי, משתנים (בלתי תלוי, תלוי, מתערב), בקרות, תוצאה צפויה מול סותרת והבחנה בין מתאם לסיבתיות (סגנון מטלות).',
  '51033': 'השתמש אך ורק בנתוני תרגול סינתטיים ושאל על השלמת קוד ב-R, שרשרת dplyr/tidyr והיסטוגרמות ב-ggplot2.',
  '6164': 'שלב שאלות מבנה מול תפקיד, סדר שלבי איתות, פרשנות עקומת פוטנציאל וחישובים עם יחידות מידה.',
  '6110': 'בקש שחזור טיעון (הנחות ← מסקנה), השוואה בין עמדות מתחרות, השלמה פורמלית והצגת התנגדות ותגובה.',
  '51184': 'בנה תרחישים יומיומיים/חברתיים חדשים לזיהוי מושגי תפיסה והבחנה בין חשיבה מהירה למושכלת (כהצעת תרגול בלבד).'
};

export function buildExportPrompt(lessonData, selectedUnitIds, state) {
  const units = (lessonData.units || []).filter((u) => selectedUnitIds.includes(u.id));
  const targetUnits = units.length > 0 ? units : lessonData.units;
  const guidance = lessonData.promptGuidance
    || COURSE_GUIDANCE_FALLBACKS[lessonData.courseId]
    || 'הקפד להציג דוגמאות חדשות, להסביר שלב אחר שלב ולבדוק הבנה לפני הצגת הפתרון.';

  const lines = [
    `אתה עוזר הוראה סבלני וברור. עזור לי ללמוד ולתרגל בעברית פשוטה (עם המונחים באנגלית בסוגריים כשזה מועיל).`,
    ``,
    `הקשר כללי:`,
    `- קורס: ${lessonData.courseName} (${lessonData.courseId})`,
    `- שיעור: ${lessonData.title}`,
    `- הפניה למקור רשמי (ללא צורך בטקסט המקורי): ${(lessonData.officialSources || []).map((s) => s.file).join(', ')}`,
    ``,
    `נושאים ומצב שליטה איכותני (ללא ציונים מספריים):`
  ];

  for (const unit of targetUnits) {
    const m = computeUnitMastery(unit, state);
    const troubleText = m.troubleTags.length > 0
      ? ` · סוגי שאלות שבהם נדרש חיזוק: ${m.troubleTags.join(', ')}`
      : '';
    const refSlides = unit.provenance && unit.provenance.slides ? ` (${unit.provenance.slides})` : '';
    lines.push(`- ${unit.title}${refSlides} — סטטוס: ${m.label}${troubleText}`);
  }

  lines.push(
    ``,
    `מה אני מבקש ממך:`,
    `1. הסבר את המושגים המרכזיים בנושאים המסומנים 'צריך תרגול' או 'בתהליך' בשפה פשוטה ועם דוגמה יומיומית חדשה (לא מהמצגת).`,
    `2. חבר 3 שאלות תרגול חדשות ומגוונות בסגנון הקורס.`,
    `3. חכה לתשובה שלי לפני שתציג את הפתרון. אם אטעה, תן הסבר נוסף ודוגמה אחרת.`,
    `4. ${guidance}`,
    ``,
    `הערת פרטיות: פרומפט זה אינו כולל טקסט מקורי מהקורס, ציונים מספריים או פרטים אישיים.`
  );

  return lines.join('\n');
}
