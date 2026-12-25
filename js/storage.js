const STORAGE_PREFIX = 'hebrew_study_pilot_v1';
const CUSTOM_KEY = `${STORAGE_PREFIX}:custom_bundles_v1`;

function getLessonKey(courseId, lessonId) {
  return `${STORAGE_PREFIX}:${courseId}:${lessonId}`;
}

export function getTheme() {
  try {
    const saved = localStorage.getItem(`${STORAGE_PREFIX}:theme`);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore storage errors
  }
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function setTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  try {
    localStorage.setItem(`${STORAGE_PREFIX}:theme`, theme);
  } catch {
    // ignore storage errors
  }
}

export function loadLessonState(courseId, lessonId) {
  const empty = {
    activeUnitId: 'u1',
    answers: {},
    reinforcement: {}
  };
  try {
    const raw = localStorage.getItem(getLessonKey(courseId, lessonId));
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    return {
      activeUnitId: parsed.activeUnitId || 'u1',
      answers: parsed.answers && typeof parsed.answers === 'object' ? parsed.answers : {},
      reinforcement: parsed.reinforcement && typeof parsed.reinforcement === 'object' ? parsed.reinforcement : {}
    };
  } catch {
    return empty;
  }
}

export function saveLessonState(courseId, lessonId, state) {
  try {
    localStorage.setItem(getLessonKey(courseId, lessonId), JSON.stringify(state));
  } catch {
    // ignore quota or privacy errors
  }
}

export function recordQuestionAttempt(courseId, lessonId, questionId, result, isReinforcement = false) {
  const state = loadLessonState(courseId, lessonId);
  const bucket = isReinforcement ? state.reinforcement : state.answers;
  const prev = bucket[questionId];
  const attempts = (prev ? prev.attempts : 0) + 1;
  const firstTryCorrect = prev ? prev.firstTryCorrect : Boolean(result.isCorrect);

  bucket[questionId] = {
    ...prev,
    ...result,
    attempts,
    firstTryCorrect,
    updatedAt: new Date().toISOString()
  };

  saveLessonState(courseId, lessonId, state);
  return state;
}

export function setActiveUnit(courseId, lessonId, unitId) {
  const state = loadLessonState(courseId, lessonId);
  state.activeUnitId = unitId;
  saveLessonState(courseId, lessonId, state);
  return state;
}

export function resetUnit(courseId, lessonId, unit, reinforcementQuestions = []) {
  const state = loadLessonState(courseId, lessonId);
  for (const q of unit.questions || []) {
    delete state.answers[q.id];
  }
  for (const rq of reinforcementQuestions || []) {
    if (rq.unitId === unit.id) {
      delete state.reinforcement[rq.id];
    }
  }
  saveLessonState(courseId, lessonId, state);
  return state;
}

export function resetLesson(courseId, lessonId) {
  const fresh = {
    activeUnitId: 'u1',
    answers: {},
    reinforcement: {}
  };
  saveLessonState(courseId, lessonId, fresh);
  return fresh;
}

export function computeUnitMastery(unit, state) {
  const questions = unit.questions || [];
  if (questions.length === 0) {
    return { status: 'needs_practice', label: 'צריך תרגול', answered: 0, total: 0, correct: 0, firstTryCorrect: 0, firstTryPct: 0, troubleTags: [] };
  }

  let answered = 0;
  let correct = 0;
  let firstTryCorrect = 0;
  const troubleTags = [];

  for (const q of questions) {
    const rec = state.answers[q.id];
    if (!rec) continue;
    answered += 1;
    if (rec.isCorrect) correct += 1;
    if (rec.firstTryCorrect) {
      firstTryCorrect += 1;
    } else if (q.difficultyTag) {
      troubleTags.push(q.difficultyTag);
    }
  }

  const total = questions.length;
  const firstTryPct = Math.round((firstTryCorrect / total) * 100);

  let rubricBlocksMastery = false;
  for (const q of questions) {
    if (q.type !== 'self_explain') continue;
    const rec = state.answers[q.id];
    if (!rec || !rec.rubricRatings) {
      rubricBlocksMastery = true;
      continue;
    }
    const vals = Object.values(rec.rubricRatings);
    const fullCount = vals.filter((v) => v === 'full').length;
    const missingCount = vals.filter((v) => v === 'missing').length;
    const reqFull = Math.max(2, (q.rubric || []).length - 1);
    if (missingCount > 0 || fullCount < reqFull) {
      rubricBlocksMastery = true;
    }
  }

  let status = 'needs_practice';
  if (answered === 0) {
    status = 'needs_practice';
  } else if (correct === total && firstTryPct >= 80 && !rubricBlocksMastery) {
    status = 'mastered';
  } else if (answered === total && correct / total < 0.5) {
    status = 'needs_practice';
  } else if (correct === 0 && answered >= 1) {
    status = 'needs_practice';
  } else {
    status = 'in_progress';
  }

  const labels = {
    mastered: 'שולט',
    in_progress: 'בתהליך',
    needs_practice: 'צריך תרגול'
  };

  return {
    status,
    label: labels[status],
    answered,
    total,
    correct,
    firstTryCorrect,
    firstTryPct,
    troubleTags: [...new Set(troubleTags)]
  };
}

// Custom imported courses/lessons overlay (allows users & friends to add/edit materials in-browser)
export function loadCustomBundles() {
  const empty = { courses: {}, lessons: {} };
  try {
    const raw = localStorage.getItem(CUSTOM_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    return {
      courses: parsed.courses && typeof parsed.courses === 'object' ? parsed.courses : {},
      lessons: parsed.lessons && typeof parsed.lessons === 'object' ? parsed.lessons : {}
    };
  } catch {
    return empty;
  }
}

export function saveCustomBundles(bundles) {
  localStorage.setItem(CUSTOM_KEY, JSON.stringify(bundles));
}

export function upsertCustomLesson(lessonObj) {
  const bundles = loadCustomBundles();
  const key = `${lessonObj.courseId}:${lessonObj.lessonId}`;
  bundles.lessons[key] = lessonObj;
  saveCustomBundles(bundles);
  return bundles;
}

export function upsertCustomCourse(courseIndexObj) {
  const bundles = loadCustomBundles();
  bundles.courses[courseIndexObj.courseId] = courseIndexObj;
  saveCustomBundles(bundles);
  return bundles;
}

export function deleteCustomLesson(courseId, lessonId) {
  const bundles = loadCustomBundles();
  delete bundles.lessons[`${courseId}:${lessonId}`];
  saveCustomBundles(bundles);
  return bundles;
}

export function deleteCustomCourse(courseId) {
  const bundles = loadCustomBundles();
  delete bundles.courses[courseId];
  Object.keys(bundles.lessons).forEach((k) => {
    if (k.startsWith(`${courseId}:`)) delete bundles.lessons[k];
  });
  saveCustomBundles(bundles);
  return bundles;
}
