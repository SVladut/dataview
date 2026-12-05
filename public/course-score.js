import { athleteDisplayName } from './model.js?v=16';
import { withoutGroupSuffix } from './category-names.js?v=11';
import { changeCourseRun, courseElapsed, courseRanking, courseRun, formatCourseTime, nextCourseAthlete, PENALTY_SECONDS } from './course-model.js?v=3';
import { readCourse, updateCourse } from './course-session.js?v=2';
import { categoryStorage, changeCategory, selectDisplay, serverNow, syncCategory } from './competition-api.js?v=10';
import { courseSelection, openDisplayWindow, tatami } from './display.js?v=1';
import { operatorCategoryUrl, workflowUrl } from './operator-context.js?v=1';
import { podiumReleased } from './operator-model.js?v=1';

export function setupCourseScore(audience, podium, workflow = false) {
  const byId = id => document.getElementById(id);
  const view = byId('course-view');
  const arena = byId('course-arena');
  const toggle = byId('course-toggle');
  const mistakes = byId('course-mistakes');
  byId('course-mistake-rate').textContent = `+${PENALTY_SECONDS} s fiecare`;
  const finish = byId('course-finish');
  const reset = byId('course-reset');
  const startNext = byId('course-start-next');
  const showPodium = byId('course-show-podium');
  const reviewResults = byId('review-course-results');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let course;
  let athlete;
  let run;
  let next;
  let frame;
  let autoPodium;
  let review;
  let presentation;
  let saving = false;
  let finalizing = false;
  const pendingActions = [];

  function text(id, value) {
    const element = byId(id);
    if (element.textContent !== value) element.textContent = value;
  }

  function paint() {
    const now = serverNow();
    const age = now - (run.finishedAt ?? now);
    const animate = run.finished && run.mistakes > 0 && !motion.matches;
    const duration = animate ? Math.min(2400, 550 + run.mistakes * 275) : 0;
    const revealed = duration && age < duration
      ? Math.floor(run.mistakes * Math.max(0, age) / duration) : run.mistakes;
    const elapsed = Math.floor(courseElapsed(run, now) / 10);
    const penalty = revealed * PENALTY_SECONDS;
    text('course-timer', formatCourseTime(elapsed + penalty * 100));
    text('course-caption', run.finished && age >= duration ? 'Timp final' : 'Timp cronometrat');
    const label = revealed === 1 ? '1 greșeală' : `${revealed} greșeli`;
    text('course-penalty', run.finished ? `${formatCourseTime(elapsed)} · ${label} · +${penalty} s` : '');
    view.classList.toggle('is-adding-penalties', animate && age < duration);
    if (autoPodium && podium.key === autoPodium && age >= duration + 1300) {
      autoPodium = null;
      if (!podium.open) podium.show();
    }
    if (run.startedAt !== null || (animate && age < duration) || autoPodium) frame = requestAnimationFrame(paint);
  }

  function render() {
    run = courseRun(course, athlete.id);
    next = nextCourseAthlete(course, athlete.id);
    const ranking = courseRanking(course);
    const complete = ranking.length === course.athletes.length;
    const running = run.startedAt !== null;
    const stopped = !running && run.elapsedMs > 0;
    const position = course.athletes.indexOf(athlete) + 1;
    const categoryName = audience ? withoutGroupSuffix(course.categoryName) : course.categoryName;
    text('course-category', categoryName);
    text('course-progress', `Sportivul ${position} din ${course.athletes.length}`);
    text('course-athlete', athleteDisplayName(athlete.name));
    text('course-club', athlete.club || '');
    text('course-message', run.finished ? 'Rezultat salvat' : running ? 'Traseu în desfășurare'
      : stopped ? (audience ? 'Cronometrul este oprit' : 'Cronometrul este oprit. Introdu numărul de greșeli.') : 'Pregătit pentru start');
    byId('course-next-athlete').hidden = !next;
    byId('course-next-message').hidden = Boolean(next);
    text('course-next-message', complete ? 'Categoria s-a încheiat.' : 'Ultimul sportiv din categorie.');
    text('course-next-name', next ? athleteDisplayName(next.name) : '');
    text('course-next-club', next?.club || '');
    toggle.disabled = finalizing || run.finished;
    toggle.textContent = running ? 'Oprește · Space' : stopped ? 'Reia · Space' : 'Pornește · Space';
    mistakes.disabled = finish.disabled = finalizing || !stopped || run.finished;
    if (run.finished) mistakes.value = String(run.mistakes);
    reset.disabled = finalizing || (!running && !stopped);
    startNext.disabled = showPodium.disabled = finalizing;
    startNext.hidden = !run.finished || !next;
    reviewResults.hidden = audience || !complete || review !== 'pending';
    if (!reviewResults.hidden) reviewResults.href = operatorCategoryUrl(course.categoryId, tatami, true);
    const released = complete && podiumReleased(review, audience, presentation);
    showPodium.hidden = !released;
    if (released) {
      const places = ranking.filter(result => result.place <= 3)
        .map(result => ({ ...result, detail: formatCourseTime(result.time) }));
      const key = JSON.stringify(['traseu', course.categoryId, places.map(({ entrant, time }) => [entrant.id, time])]);
      if (podium.render(places, { categoryName, key }) && audience && !review) autoPodium = key;
    } else {
      autoPodium = null;
      podium.clear();
    }
    cancelAnimationFrame(frame);
    paint();
  }

  function load(categoryId, athleteId, presentPodium = false) {
    // Polling must not replace local stopwatch actions awaiting confirmation.
    if (saving) return;
    view.hidden = false;
    try {
      const storage = categoryStorage(categoryId);
      review = storage.resultReview;
      presentation = presentPodium;
      course = readCourse(categoryId, storage);
      const current = course?.athletes.find(person => person.id === athleteId);
      if (!current) throw new Error('Selectează un sportiv din lista de start.');
      if (athlete?.id !== athleteId || byId('back-course').dataset.category !== categoryId) mistakes.value = '0';
      athlete = current;
      const back = byId('back-course');
      back.dataset.category = categoryId;
      back.href = workflowUrl(`./traseu.html?category=${encodeURIComponent(categoryId)}`);
      document.title = `Traseu · ${athleteDisplayName(athlete.name)}`;
      arena.hidden = false;
      byId('course-open-public').disabled = false;
      render();
    } catch (error) {
      cancelAnimationFrame(frame);
      athlete = null;
      arena.hidden = true;
      byId('course-open-public').disabled = true;
      startNext.hidden = showPodium.hidden = reviewResults.hidden = byId('course-next-athlete').hidden = true;
      text('course-next-message', '');
      podium.clear();
      text('course-message', error.message);
    }
  }

  function act(action) {
    if (audience || !athlete || finalizing) return;
    const time = serverNow();
    try {
      const expected = run;
      const preview = changeCourseRun(run, action, time);
      finalizing = action.type !== 'toggle';
      if (!finalizing) course = { ...course, runs: { ...course.runs, [athlete.id]: preview } };
      pendingActions.push({ action, time, expected });
      if (!saving) saveActions();
      render();
    } catch (error) { text('course-message', error.message); }
  }

  async function saveActions() {
    saving = true;
    const categoryId = course.categoryId;
    const athleteId = athlete.id;
    let failure;
    try {
      while (pendingActions.length) {
        const { action, time, expected } = pendingActions.shift();
        await changeCategory(categoryId, storage => {
          const latestCourse = readCourse(categoryId, storage);
          if (!latestCourse) throw new Error('Lista de start a fost modificată. Revino la categorie.');
          const latest = courseRun(latestCourse, athleteId);
          if (['startedAt', 'elapsedMs', 'finishedAt', 'finished', 'mistakes'].some(field => expected[field] !== latest[field])) {
            throw new Error('Cronometrarea s-a schimbat. Verifică timpul și încearcă din nou.');
          }
          return updateCourse(categoryId, athleteId, action, storage, time);
        }, { requireReview: workflow });
      }
    } catch (error) {
      pendingActions.length = 0;
      finalizing = true;
      await syncCategory(categoryId).catch(() => {});
      failure = error;
    } finally {
      saving = false;
      finalizing = false;
      load(categoryId, athleteId);
      if (failure) text('course-message', `Salvarea nu a fost confirmată. ${failure.message}`);
    }
  }

  async function openPublic(id, { force = false, presentPodium = false } = {}) {
    const popup = openDisplayWindow(force);
    try {
      await selectDisplay(tatami, { ...courseSelection(course.categoryId, id), podium: presentPodium });
      if (!popup) text('course-message', 'Permite ferestrele pop-up sau deschide linkul public pe ecranul spectatorilor.');
      return true;
    } catch (error) { text('course-message', error.message); }
    return false;
  }

  toggle.addEventListener('click', () => act({ type: 'toggle' }));
  byId('course-save').addEventListener('submit', event => {
    event.preventDefault();
    act({ type: 'finish', count: mistakes.valueAsNumber });
  });
  reset.addEventListener('click', () => {
    if (!run?.finished || confirm('Ștergi timpul salvat și reiei traseul pentru acest sportiv?')) {
      mistakes.value = '0';
      act({ type: 'reset' });
    }
  });
  startNext.addEventListener('click', async () => {
    if (!next || !run.finished) return;
    const id = next.id;
    if (!await openPublic(id)) return;
    const url = new URL(location.href);
    url.searchParams.set('athlete', id);
    url.searchParams.delete('popup');
    location.replace(url);
  });
  byId('course-open-public').addEventListener('click', () => { if (athlete) openPublic(athlete.id, { force: true }); });
  showPodium.addEventListener('click', () => {
    if (!podium.key) return;
    if (!audience) openPublic(athlete.id, { presentPodium: true });
    autoPodium = null;
    podium.show();
  });

  document.addEventListener('keydown', event => {
    if (audience || view.hidden || podium.open || event.key !== ' ' || event.defaultPrevented
      || event.ctrlKey || event.altKey || event.metaKey || event.isComposing
      || event.target.closest('input, select, textarea, [contenteditable]')) return;
    event.preventDefault();
    if (!event.repeat && !toggle.disabled) toggle.click();
  });

  return {
    load,
    hide() {
      if (view.hidden) return;
      view.hidden = true;
      autoPodium = null;
      cancelAnimationFrame(frame);
      podium.clear();
    },
  };
}
