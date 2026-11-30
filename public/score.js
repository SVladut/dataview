import { SIDES, remainingTime, formatTime } from './score-model.js?v=15';
import { athleteDisplayName } from './model.js?v=16';
import { getCategoryFullName } from './category-names.js?v=10';
import { podiumPlaces } from './bracket-model.js?v=20';
import { currentScore, updateMatch, scoreKey, drawKey, channelName, notifyMatch, openAudience, activeMatch, activeCourse, activeMatchKey, audiencePresenceKey, readDraw, upcomingMatch, prepareMatch } from './score-session.js?v=20';
import { setupCourseScore } from './course-score.js?v=2';
import { courseKey } from './course-session.js?v=1';
import { createPodium, presentPodiumKey, sendPodium } from './podium.js?v=2';
import { setupDiplomaControls } from './diploma-controls.js?v=1';

const params = new URL(location.href).searchParams;
const audience = params.get('view') === 'public';
let categoryId = params.get('category');
let drawId = params.get('draw');
let matchId = params.get('match');
let epoch = Number(params.get('epoch'));
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(channelName) : null;
const message = document.querySelector('#score-message');
const arena = document.querySelector('#score-arena');
const clock = document.querySelector('#match-timer');
const podium = createPodium();
const courseScore = setupCourseScore(audience, podium);
const matchView = document.querySelector('#match-view');
const showPodium = document.querySelector('#show-podium');
if (!audience) setupDiplomaControls();
let match;
let available = false;
const audienceId = crypto.randomUUID();
let lastPresence = 0;
const shortcuts = new Map();
const penaltyKeys = { blue: ['qwe', 'asd'], red: ['iop', 'jkl'] };

function bindShortcut(key, button, label = key.toUpperCase()) {
  shortcuts.set(key === 'Space' ? ' ' : key.toLowerCase(), button);
  button.setAttribute('aria-keyshortcuts', key.length === 1 ? key.toUpperCase() : key);
  button.title = `Scurtătură · ${label}`;
}

function markAudience() {
  if (!audience) return;
  try {
    lastPresence = Date.now();
    localStorage.setItem(audiencePresenceKey, JSON.stringify({ id: audienceId, lastSeen: lastPresence }));
  } catch { /* Mesajul despre stocarea indisponibilă este afișat de refresh. */ }
}

function text(id, value) {
  const element = document.getElementById(id);
  if (element.textContent !== value) element.textContent = value;
}

function refreshPodium(draw, categoryName) {
  const places = draw && match?.winner && match.roundName === 'Finală' ? podiumPlaces(draw.state) : [];
  const complete = places.length > 0 && places[0].entrant.id === match[match.winner]?.id;
  showPodium.hidden = !complete;
  if (!complete) {
    podium.clear();
    return;
  }

  const key = JSON.stringify([draw.drawId, places.map(({ entrant }) => entrant.id)]);
  const finishedAt = draw.results[matchId]?.finishedAt ?? match.finishedAt;
  if (podium.render(places, { categoryId, categoryName, finishedAt, key }) && audience && !podium.open) podium.show();
}

showPodium.addEventListener('click', () => {
  refresh();
  if (!podium.key || matchView.hidden) return;
  if (!audience) {
    try {
      if (openAudience(match)) sendPodium(podium.key);
      else {
        message.textContent = 'Permite ferestrele pop-up pentru a prezenta podiumul spectatorilor.';
      }
    } catch {
      message.textContent = 'Ecranul public nu a putut fi deschis. Verifică stocarea locală a browserului.';
    }
  }
  podium.show();
});

for (const side of SIDES) {
  const grid = document.querySelector(`#penalties-${side}`);
  ['K', 'HK', 'H'].forEach((label, column) => {
    const group = document.createElement('div');
    group.className = 'penalty-column';
    const heading = document.createElement('span');
    heading.textContent = label;
    group.append(heading);
    for (let row = 0; row < 2; row++) {
      const index = column * 2 + row;
      const pip = document.createElement(audience ? 'span' : 'button');
      pip.className = 'penalty-pip';
      pip.dataset.side = side;
      pip.dataset.penalty = index;
      pip.setAttribute('aria-label', `${label}, rândul ${row + 1}, ${side === 'red' ? 'roșu' : 'albastru'}`);
      if (!audience) {
        pip.type = 'button';
        pip.addEventListener('click', () => act({ type: 'penalty', side, index }));
        bindShortcut(penaltyKeys[side][row][column], pip);
      }
      group.append(pip);
    }
    grid.append(group);
  });
}

function paintClock() {
  if (!match || !available) return;
  const time = remainingTime(match);
  text('match-timer', formatTime(time));
  clock.classList.toggle('is-urgent', time <= 30000);
  text('timer-state', match.winner ? 'Meci încheiat' : time === 0 ? 'Timp expirat' : match.running ? 'În desfășurare' : 'Oprit');
}

function render() {
  if (!match || !available) return;
  arena.classList.remove('is-unavailable');
  const categoryName = getCategoryFullName(match.categoryId) ?? match.categoryName;
  text('score-category', categoryName);
  text('score-round', `${match.roundName} · Meciul ${match.index + 1}`);
  document.title = `${audience ? 'Public' : 'Operator'} · ${athleteDisplayName(match.red.name)} / ${athleteDisplayName(match.blue.name)}`;
  for (const side of SIDES) {
    text(`name-${side}`, athleteDisplayName(match[side].name));
    text(`club-${side}`, match[side].members.length ? '' : match[side].club || '');
    text(`members-${side}`, match[side].members.map(athleteDisplayName).join(' · '));
    text(`points-${side}`, String(match.scores[side]));
    document.querySelector(`#fighter-${side}`).classList.toggle('is-winner', match.winner === side);
    for (const [index, active] of match.penalties[side].entries()) {
      const pip = document.querySelector(`[data-side="${side}"][data-penalty="${index}"]`);
      pip.classList.toggle('is-active', active);
      if (audience) pip.setAttribute('aria-label', `${['K', 'HK', 'H'][Math.floor(index / 2)]}, rândul ${index % 2 + 1}, ${active ? 'activ' : 'inactiv'}`);
      else { pip.setAttribute('aria-pressed', String(active)); pip.disabled = Boolean(match.winner); }
    }
  }
  if (!audience) {
    const duration = document.querySelector('#duration');
    duration.value = String(match.durationMs / 1000);
    duration.disabled = match.running || Boolean(match.winner);
    const toggle = document.querySelector('#toggle-clock');
    toggle.textContent = match.running ? 'Stop cronometru' : 'Start cronometru';
    toggle.disabled = Boolean(match.winner) || remainingTime(match) <= 0;
    document.querySelectorAll('[data-score], #minus-time, #plus-time').forEach(button => { button.disabled = Boolean(match.winner); });
    document.querySelectorAll('[data-finish], #reset-match').forEach(button => { button.disabled = false; });
  }
  text('score-message', match.winner ? `Câștigător: ${athleteDisplayName(match[match.winner].name)} · Rezultat confirmat`
    : audience ? 'Meciul curent' : 'Notează scorul și penalizările. La final, confirmă câștigătorul pentru avansarea în bracket.');
  const draw = readDraw(categoryId);
  const next = upcomingMatch(draw, matchId);
  refreshPodium(draw, categoryName);
  document.querySelector('#next-pair').hidden = !next;
  document.querySelector('#next-message').hidden = Boolean(next);
  document.querySelector('#start-next').disabled = !next || !match.winner;
  document.querySelector('#start-next').hidden = !showPodium.hidden;
  if (next) {
    text('next-round', `${next.roundName} · Meciul ${next.index + 1}`);
    for (const side of SIDES) {
      text(`next-${side}`, athleteDisplayName(next[side].name));
      text(`next-${side}-club`, next[side].members.length ? next[side].members.map(athleteDisplayName).join(' · ') : next[side].club);
    }
  } else {
    text('next-round', 'În aceeași categorie');
    const final = match.roundName === 'Finală';
    text('next-message', final ? (match.winner ? 'Categoria este încheiată.' : 'Ultimul meci al categoriei.') : 'Se stabilesc participanții următorului meci.');
  }
  paintClock();
}

function updateAudienceUrl(active) {
  const url = new URL(location.href);
  for (const key of ['category', 'athlete', 'draw', 'match', 'epoch']) {
    if (key in active) url.searchParams.set(key, active[key]);
    else url.searchParams.delete(key);
  }
  if (url.href !== location.href) history.replaceState(null, '', url);
}

function refresh() {
  try {
    const active = audience ? activeMatch() : null;
    const locationParams = new URLSearchParams(location.search);
    const athlete = locationParams.get('athlete');
    const course = audience ? activeCourse() : null;
    if (course || (!active && athlete)) {
      if (!matchView.hidden) podium.clear();
      matchView.hidden = true;
      available = false;
      if (course) updateAudienceUrl(course);
      courseScore.load(course?.category ?? locationParams.get('category'), course?.athlete ?? athlete);
      return;
    }
    courseScore.hide();
    matchView.hidden = false;
    if (active) {
      categoryId = active.category;
      drawId = active.draw;
      matchId = active.match;
      epoch = active.epoch;
      updateAudienceUrl(active);
    }
    const latest = currentScore(categoryId, drawId, matchId);
    if (latest.epoch !== epoch) throw new Error('Meciul a fost modificat în bracket. Deschide din nou meciul curent.');
    match = latest;
    available = true;
    render();
  } catch (error) {
    available = false;
    refreshPodium(null);
    message.textContent = error.message;
    arena.classList.add('is-unavailable');
    document.querySelectorAll('#score-arena button, #duration, #start-next').forEach(button => { button.disabled = true; });
    document.querySelector('#next-pair').hidden = true;
    document.querySelector('#next-message').hidden = false;
    text('next-message', 'Selectează meciul curent din bracket.');
  } finally { arena.setAttribute('aria-busy', 'false'); }
}

function act(action) {
  if (audience || !available) return;
  try {
    const latest = currentScore(categoryId, drawId, matchId);
    if (latest.epoch !== epoch) throw new Error('Meciul a fost modificat. Revino la bracket.');
    match = updateMatch(categoryId, drawId, matchId, action);
    notifyMatch(channel);
    render();
  } catch (error) { refresh(); message.textContent = error.message; }
}

document.querySelector('#back-bracket').href = `./bracket.html?category=${encodeURIComponent(categoryId ?? '')}`;
document.querySelector('#open-public').addEventListener('click', () => {
  if (!match || !available) return;
  try {
    const popup = openAudience(match, localStorage, true);
    notifyMatch(channel);
    if (!popup) message.textContent = 'Permite ferestrele pop-up pentru acest site, apoi apasă din nou „Deschide ecranul public”.';
  } catch { message.textContent = 'Ecranul public nu a putut fi deschis. Verifică stocarea locală a browserului.'; }
});

if (!audience) {
  document.querySelector('#start-next').addEventListener('click', () => {
    if (!available || !match?.winner) return;
    try {
      const current = currentScore(categoryId, drawId, matchId);
      if (!current.winner || current.epoch !== epoch) { refresh(); return; }
      const draw = readDraw(categoryId);
      if (!draw || draw.drawId !== drawId) throw new Error('Tragerea la sorți a fost modificată. Revino la bracket.');
      const context = upcomingMatch(draw, matchId);
      if (!context) return;
      const next = prepareMatch(draw, context.matchId);
      openAudience(next);
      notifyMatch(channel);
      const url = new URL(location.href);
      for (const [key, value] of Object.entries({ category: next.categoryId, draw: next.drawId, match: next.matchId, epoch: next.epoch })) url.searchParams.set(key, value);
      location.assign(url.href);
    } catch (error) { message.textContent = error.message; }
  });
  document.querySelectorAll('[data-score]').forEach(button => button.addEventListener('click', () => act({ type: 'score', side: button.dataset.side, amount: Number(button.dataset.score) })));
  document.querySelectorAll('[data-finish]').forEach(button => button.addEventListener('click', () => act({ type: 'finish', side: button.dataset.finish })));
  document.querySelector('#duration').addEventListener('change', event => act({ type: 'duration', seconds: Number(event.target.value) }));
  document.querySelector('#toggle-clock').addEventListener('click', () => act({ type: match?.running ? 'pause' : 'start' }));
  document.querySelector('#minus-time').addEventListener('click', () => act({ type: 'adjust', seconds: -1 }));
  document.querySelector('#plus-time').addEventListener('click', () => act({ type: 'adjust', seconds: 1 }));
  document.querySelector('#reset-match').addEventListener('click', () => act({ type: 'reset' }));

  bindShortcut('Space', document.querySelector('#toggle-clock'), 'Space');
  bindShortcut('ArrowLeft', document.querySelector('#minus-time'), '←');
  bindShortcut('ArrowRight', document.querySelector('#plus-time'), '→');
  bindShortcut('z', document.querySelector('[data-side="blue"][data-score="1"]'));
  bindShortcut('x', document.querySelector('[data-side="blue"][data-score="-1"]'));
  bindShortcut(',', document.querySelector('[data-side="red"][data-score="1"]'));
  bindShortcut('.', document.querySelector('[data-side="red"][data-score="-1"]'));

  document.addEventListener('keydown', event => {
    if (podium.open) return;
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    const button = shortcuts.get(event.key.toLowerCase());
    if (!button || !available) return;
    event.preventDefault();
    if (!event.repeat && !button.disabled) button.click();
  });
}

const fullscreen = document.querySelectorAll('#score-fullscreen, #course-fullscreen');
for (const button of fullscreen) {
  button.hidden = !document.fullscreenEnabled;
  button.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      const notice = matchView.hidden ? document.querySelector('#course-message') : message;
      notice.textContent = 'Ecranul complet nu este disponibil în această fereastră.';
    }
  });
}
document.addEventListener('fullscreenchange', () => {
  for (const button of fullscreen) button.textContent = document.fullscreenElement ? 'Ieși din ecran complet' : 'Ecran complet';
});
window.addEventListener('storage', event => {
  if (audience && event.key === presentPodiumKey && event.newValue) {
    refresh();
    if (podium.key === event.newValue) podium.show();
    return;
  }
  if (event.key?.startsWith(courseKey(''))
    || [scoreKey(drawId, matchId), drawKey(categoryId), ...(audience ? [activeMatchKey] : []), null].includes(event.key)) refresh();
});
channel?.addEventListener('message', refresh);
setInterval(() => {
  if (audience && Date.now() - lastPresence > 2000) markAudience();
  paintClock();
  if (!audience && available && match?.running && remainingTime(match) <= 0) act({ type: 'expire' });
}, 200);
window.addEventListener('pageshow', markAudience);
window.addEventListener('pagehide', () => {
  if (!audience) return;
  try {
    if (JSON.parse(localStorage.getItem(audiencePresenceKey))?.id === audienceId) localStorage.removeItem(audiencePresenceKey);
  } catch { /* Închiderea ferestrei nu trebuie să depindă de stocare. */ }
});
markAudience();
refresh();
