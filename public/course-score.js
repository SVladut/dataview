import { athleteDisplayName } from './model.js?v=16';
import { courseElapsed, courseRanking, courseRun, formatCourseTime, nextCourseAthlete, PENALTY_SECONDS } from './course-model.js?v=1';
import { readCourse, updateCourse } from './course-session.js?v=1';
import { openCourseAudience } from './score-session.js?v=20';
import { sendPodium } from './podium.js?v=2';

export function setupCourseScore(audience, podium) {
  const byId = id => document.getElementById(id);
  const view = byId('course-view');
  const arena = byId('course-arena');
  const toggle = byId('course-toggle');
  const mistakes = byId('course-mistakes');
  const finish = byId('course-finish');
  const reset = byId('course-reset');
  const startNext = byId('course-start-next');
  const showPodium = byId('course-show-podium');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let course;
  let athlete;
  let run;
  let next;
  let frame;
  let autoPodium;

  function text(id, value) {
    const element = byId(id);
    if (element.textContent !== value) element.textContent = value;
  }

  function paint() {
    const now = Date.now();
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
    text('course-category', course.categoryName);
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
    toggle.disabled = run.finished;
    toggle.textContent = running ? 'Oprește · Space' : stopped ? 'Reia · Space' : 'Pornește · Space';
    mistakes.disabled = finish.disabled = !stopped || run.finished;
    if (run.finished) mistakes.value = String(run.mistakes);
    reset.disabled = !running && !stopped;
    startNext.hidden = !run.finished || !next;
    showPodium.hidden = !complete;
    if (complete) {
      const places = ranking.filter(result => result.place <= 3)
        .map(result => ({ ...result, detail: formatCourseTime(result.time) }));
      const key = JSON.stringify(['traseu', course.categoryId, places.map(({ entrant, time }) => [entrant.id, time])]);
      const finishedAt = Math.max(...course.athletes.map(person => courseRun(course, person.id).finishedAt ?? 0)) || undefined;
      if (podium.render(places, { categoryName: course.categoryName, categoryId: course.categoryId, finishedAt, key }) && audience) autoPodium = key;
    } else {
      autoPodium = null;
      podium.clear();
    }
    cancelAnimationFrame(frame);
    paint();
  }

  function load(categoryId, athleteId) {
    view.hidden = false;
    try {
      course = readCourse(categoryId);
      const current = course?.athletes.find(person => person.id === athleteId);
      if (!current) throw new Error('Selectează un sportiv din lista de start.');
      if (athlete?.id !== athleteId || byId('back-course').dataset.category !== categoryId) mistakes.value = '0';
      athlete = current;
      const back = byId('back-course');
      back.dataset.category = categoryId;
      back.href = `./traseu.html?category=${encodeURIComponent(categoryId)}`;
      document.title = `Traseu · ${athleteDisplayName(athlete.name)}`;
      arena.hidden = false;
      byId('course-open-public').disabled = false;
      render();
    } catch (error) {
      cancelAnimationFrame(frame);
      athlete = null;
      arena.hidden = true;
      byId('course-open-public').disabled = true;
      startNext.hidden = showPodium.hidden = byId('course-next-athlete').hidden = true;
      text('course-next-message', '');
      podium.clear();
      text('course-message', error.message);
    }
  }

  function act(action) {
    if (audience || !athlete) return;
    try {
      updateCourse(course.categoryId, athlete.id, action);
      load(course.categoryId, athlete.id);
    } catch (error) { text('course-message', error.message); }
  }

  function openPublic(id, force = false) {
    try {
      if (openCourseAudience(course.categoryId, id, localStorage, force)) return true;
      text('course-message', 'Permite ferestrele pop-up pentru a afișa traseul spectatorilor.');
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
  startNext.addEventListener('click', () => {
    if (!next || !run.finished) return;
    openPublic(next.id);
    const url = new URL(location.href);
    url.searchParams.set('athlete', next.id);
    history.replaceState(null, '', url);
    load(course.categoryId, next.id);
  });
  byId('course-open-public').addEventListener('click', () => { if (athlete) openPublic(athlete.id, true); });
  showPodium.addEventListener('click', () => {
    if (!podium.key) return;
    if (!audience && openPublic(athlete.id)) {
      try { sendPodium(podium.key); }
      catch (error) { text('course-message', error.message); }
    }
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
