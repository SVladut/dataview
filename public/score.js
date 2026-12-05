import { SIDES, changeScore, remainingTime, formatTime, isKataCategory, kataFlagWinner } from './score-model.js?v=16';
import { athleteDisplayName } from './model.js?v=16';
import { getCategoryFullName, withoutGroupSuffix } from './category-names.js?v=11';
import { podiumPlaces } from './bracket-model.js?v=22';
import { currentScore, updateMatch, channelName, notifyMatch, readDraw, upcomingMatch, prepareMatch } from './score-session.js?v=24';
import { setupKataScore, startKataStage } from './open-kata-score.js?v=1';
import { kataStage, openKataLabels } from './open-kata-model.js?v=1';
import { setupCourseScore } from './course-score.js?v=10';
import { createPodium } from './podium.js?v=4';
import { setupDiplomaControls } from './diploma-controls.js?v=5';
import { categoryStorage, changeCategory, readDisplayView, selectDisplay, serverNow, syncCategory } from './competition-api.js?v=10';
import { displayUrl, matchSelection, openDisplayWindow, tatami, trackDisplayWindow } from './display.js?v=1';
import { operatorCategoryUrl, operatorMode, workflowUrl } from './operator-context.js?v=1';
import { podiumReleased } from './operator-model.js?v=1';

const params = new URL(location.href).searchParams;
const audience = params.get('view') === 'public';
const workflow = operatorMode();
let categoryId = params.get('category');
let drawId = params.get('draw');
let matchId = params.get('match');
let epoch = Number(params.get('epoch'));
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(channelName) : null;
const message = document.querySelector('#score-message');
const arena = document.querySelector('#score-arena');
const clock = document.querySelector('#match-timer');
const podium = createPodium();
const courseScore = setupCourseScore(audience, podium, workflow);
const kataScore = setupKataScore(audience, podium, channel, syncAndRefresh);
const matchView = document.querySelector('#match-view');
matchView.dataset.scoring = isKataCategory(categoryId) ? 'kata' : 'points';
const showPodium = document.querySelector('#show-podium');
const reviewResults = document.querySelector('#review-match-results');
if (!audience) setupDiplomaControls();
let match;
let available = false;
let saving = false;
let finalizing = false;
const pendingActions = [];
let display;
let renderedStorage;
let pendingPresentation;
const shortcuts = new Map();
const penaltyKeys = { blue: ['qwe', 'asd'], red: ['iop', 'jkl'] };

function bindShortcut(key, button, label = key.toUpperCase()) {
  shortcuts.set(key === 'Space' ? ' ' : key.toLowerCase(), button);
  button.setAttribute('aria-keyshortcuts', key.length === 1 ? key.toUpperCase() : key);
  button.title = `Scurtătură · ${label}`;
}

function text(id, value) {
  const element = document.getElementById(id);
  if (element.textContent !== value) element.textContent = value;
}

function refreshPodium(draw, categoryName) {
  const places = draw && match?.winner && match.roundName === 'Finală' ? podiumPlaces(draw.state, draw.bronzeLimit) : [];
  const complete = places.length > 0 && places[0].entrant.id === match[match.winner]?.id;
  const review = categoryStorage(categoryId).resultReview;
  reviewResults.hidden = audience || !complete || review !== 'pending';
  if (!reviewResults.hidden) reviewResults.href = operatorCategoryUrl(categoryId, tatami, true);
  const released = complete && podiumReleased(review, audience, display?.selection?.podium);
  showPodium.hidden = !released;
  if (!released) {
    podium.clear();
    return;
  }

  const key = JSON.stringify([draw.drawId, places.map(({ entrant }) => entrant.id)]);
  if (podium.render(places, { categoryName, key }) && audience && !podium.open) podium.show();
}

showPodium.addEventListener('click', async () => {
  if (saving) return;
  refresh();
  if (!podium.key || matchView.hidden) return;
  podium.show();
  if (!audience) {
    const popup = openDisplayWindow();
    try {
      await selectDisplay(tatami, { ...matchSelection(match), podium: true });
      notifyMatch(channel);
      if (!popup) message.textContent = 'Permite ferestrele pop-up pentru a deschide ecranul public pe acest dispozitiv.';
    } catch (error) { message.textContent = error.message; }
  }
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
  if (!match || !available || isKataCategory(match.categoryId)) return;
  const time = remainingTime(match, serverNow());
  text('match-timer', formatTime(time));
  clock.classList.toggle('is-urgent', time <= 30000);
  text('timer-state', match.winner ? 'Meci încheiat' : time === 0 ? 'Timp expirat' : match.running ? 'În desfășurare' : 'Oprit');
}

function render() {
  if (!match || !available) return;
  arena.classList.remove('is-unavailable');
  const name = getCategoryFullName(match.categoryId) ?? match.categoryName;
  const categoryName = audience ? withoutGroupSuffix(name) : name;
  text('score-category', categoryName);
  text('score-round', `${match.roundName} · Meciul ${match.index + 1}`);
  document.title = `${audience ? 'Public' : 'Operator'} · ${athleteDisplayName(match.red.name)} / ${athleteDisplayName(match.blue.name)}`;
  for (const side of SIDES) {
    text(`name-${side}`, athleteDisplayName(match[side].name));
    text(`club-${side}`, match[side].members.length ? '' : match[side].club || '');
    text(`members-${side}`, match[side].members.map(athleteDisplayName).join(' · '));
    document.querySelector(`#fighter-${side}`).classList.toggle('is-winner', match.winner === side);
  }
  renderControls();
  const draw = readDraw(categoryId, categoryStorage(categoryId));
  const next = upcomingMatch(draw, matchId);
  const grades = draw.openKata && !next && kataStage(draw, 'quarters');
  refreshPodium(draw, categoryName);
  document.querySelector('#next-pair').hidden = !next;
  document.querySelector('#next-message').hidden = Boolean(next);
  document.querySelector('#start-next').disabled = saving || (!next && !grades) || !match.winner;
  text('start-next', grades ? 'Deschide sferturile' : 'Start meciul următor');
  document.querySelector('#start-next').hidden = !showPodium.hidden || !reviewResults.hidden
    || (workflow && match.roundName === 'Finală');
  if (next) {
    text('next-round', `${next.roundName} · Meciul ${next.index + 1}`);
    for (const side of SIDES) {
      text(`next-${side}`, athleteDisplayName(next[side].name));
      text(`next-${side}-club`, next[side].members.length ? next[side].members.map(athleteDisplayName).join(' · ') : next[side].club);
    }
  } else {
    text('next-round', grades ? openKataLabels.quarters : 'În aceeași categorie');
    const final = match.roundName === 'Finală';
    text('next-message', grades ? 'Cei opt calificați vor primi câte trei note.' : final ? (match.winner ? 'Categoria este încheiată.' : 'Ultimul meci al categoriei.') : 'Se stabilesc participanții următorului meci.');
  }
}

function renderControls() {
  const controlsDisabled = finalizing || Boolean(match.winner);
  const kata = isKataCategory(match.categoryId);
  const flagWinner = kata ? kataFlagWinner(match) : null;
  matchView.dataset.scoring = kata ? 'kata' : 'points';
  for (const side of SIDES) {
    text(`points-${side}`, String(!kata || match.winner || flagWinner ? match.scores[side] : 0));
    if (kata) continue;
    for (const [index, active] of match.penalties[side].entries()) {
      const pip = document.querySelector(`[data-side="${side}"][data-penalty="${index}"]`);
      pip.classList.toggle('is-active', active);
      if (audience) pip.setAttribute('aria-label', `${['K', 'HK', 'H'][Math.floor(index / 2)]}, rândul ${index % 2 + 1}, ${active ? 'activ' : 'inactiv'}`);
      else { pip.setAttribute('aria-pressed', String(active)); pip.disabled = controlsDisabled; }
    }
  }
  if (!audience) {
    if (kata) {
      document.querySelectorAll('[data-flags]').forEach(button => {
        button.disabled = controlsDisabled;
        button.setAttribute('aria-pressed', String(Boolean(flagWinner) && match.scores[button.dataset.side] === Number(button.dataset.flags)));
      });
    } else {
      const duration = document.querySelector('#duration');
      duration.value = String(match.durationMs / 1000);
      duration.disabled = controlsDisabled || match.running;
      const toggle = document.querySelector('#toggle-clock');
      toggle.textContent = match.running ? 'Stop cronometru' : 'Start cronometru';
      toggle.disabled = controlsDisabled || remainingTime(match, serverNow()) <= 0;
      document.querySelectorAll('[data-score], #minus-time, #plus-time').forEach(button => { button.disabled = controlsDisabled; });
    }
    document.querySelectorAll('[data-finish]').forEach(button => {
      button.disabled = finalizing || (kata && (Boolean(match.winner) || flagWinner !== button.dataset.finish));
    });
    document.querySelectorAll('[data-match-reset]').forEach(button => { button.disabled = finalizing; });
  }
  text('score-message', saving ? 'Se salvează modificările…'
    : match.winner ? `Câștigător: ${athleteDisplayName(match[match.winner].name)} · Rezultat confirmat`
    : audience ? 'Meciul curent'
      : kata ? 'Alege stegulețele pentru una dintre culori, apoi confirmă câștigătorul.'
        : 'Notează scorul și penalizările. La final, confirmă câștigătorul pentru avansarea în bracket.');
  paintClock();
}

function refresh() {
  try {
    const active = audience ? display?.selection : null;
    const selected = audience ? active : { category: categoryId, draw: drawId, match: matchId };
    if (selected && Object.hasOwn(openKataLabels, selected.match)) {
      courseScore.hide();
      matchView.hidden = true;
      available = false;
      kataScore.load(selected);
      return;
    }
    kataScore.hide();
    const athlete = audience ? active?.athlete : params.get('athlete');
    if (athlete) {
      if (!matchView.hidden) podium.clear();
      matchView.hidden = true;
      available = false;
      courseScore.load(active?.category ?? params.get('category'), athlete, active?.podium);
      return;
    }
    courseScore.hide();
    matchView.hidden = false;
    if (audience) {
      if (!active) throw new Error(`Tatami ${tatami} · Așteptăm următorul meci sau sportiv.`);
      categoryId = active.category;
      drawId = active.draw;
      matchId = active.match;
      epoch = active.epoch;
    }
    const latest = currentScore(categoryId, drawId, matchId, categoryStorage(categoryId));
    if (latest.epoch !== epoch) throw new Error('Meciul a fost modificat în bracket. Deschide din nou meciul curent.');
    match = latest;
    available = true;
    render();
  } catch (error) {
    available = false;
    refreshPodium(null);
    message.textContent = error.message;
    arena.classList.add('is-unavailable');
    document.querySelectorAll('#score-arena button, #duration, #start-next, [data-match-reset]').forEach(button => { button.disabled = true; });
    document.querySelector('#next-pair').hidden = true;
    document.querySelector('#next-message').hidden = false;
    text('next-message', 'Selectează meciul curent din bracket.');
  } finally { arena.setAttribute('aria-busy', 'false'); }
}

let syncing;
async function syncAndRefresh(force = false) {
  if (saving) return;
  if (syncing) {
    if (force) await syncing;
    return;
  }
  syncing = (async () => {
    try {
      let changed = false;
      if (audience) {
        const latest = await readDisplayView(tatami);
        if (!display || latest.revision > display.revision) {
          display = latest;
          pendingPresentation = latest.selection?.podium ? latest.revision : undefined;
          changed = true;
        }
      }
      const category = audience ? display?.selection?.category : params.get('category');
      if (!audience) await syncCategory(category);
      if (saving) return;
      const storage = category ? categoryStorage(category) : null;
      if (force || changed || storage !== renderedStorage) {
        refresh();
        renderedStorage = storage;
      }
      if (pendingPresentation && podium.key) {
        podium.show();
        pendingPresentation = undefined;
      }
    } catch (error) {
      if (saving) return;
      renderedStorage = undefined;
      const status = visibleMessage();
      status.textContent = error.message;
    }
  })().finally(() => { syncing = null; });
  return syncing;
}

function act(action) {
  if (audience || !available || finalizing) return;
  const command = action.type === 'toggle-clock' ? { type: match.running ? 'pause' : 'start' } : action;
  const time = serverNow();
  const revision = match.revision;
  try {
    finalizing = command.type === 'finish' || command.type === 'reset';
    if (!finalizing) {
      const preview = changeScore(match, command, time);
      if (preview === match) return;
      match = preview;
    }
    pendingActions.push({ command, time, revision });
    if (!saving) saveActions();
    renderControls();
  } catch (error) { message.textContent = error.message; }
}

async function saveActions() {
  saving = true;
  let failure;
  try {
    while (pendingActions.length) {
      const batch = pendingActions.splice(0);
      await changeCategory(categoryId, storage => {
        const latest = currentScore(categoryId, drawId, matchId, storage);
        if (latest.epoch !== epoch) throw new Error('Meciul a fost modificat. Revino la bracket.');
        if (latest.revision !== batch[0].revision) throw new Error('Scorul a fost modificat de alt operator.');
        for (const { command, time } of batch) {
          updateMatch(categoryId, drawId, matchId, command, storage, time);
        }
      }, { requireReview: workflow });
      notifyMatch(channel);
    }
  } catch (error) {
    pendingActions.length = 0;
    finalizing = true;
    refresh();
    await syncCategory(categoryId).catch(() => {});
    failure = error;
  } finally {
    saving = false;
    finalizing = false;
    refresh();
    renderedStorage = categoryStorage(categoryId);
    if (failure) message.textContent = `Salvarea nu a fost confirmată. ${failure.message}`;
  }
}

document.querySelector('#back-bracket').href = workflowUrl(`./bracket.html?category=${encodeURIComponent(categoryId ?? '')}`);
document.querySelector('#open-public').addEventListener('click', async () => {
  if (!match || !available) return;
  const popup = openDisplayWindow(true);
  try {
    await selectDisplay(tatami, matchSelection(match));
    notifyMatch(channel);
    if (!popup) message.textContent = 'Permite ferestrele pop-up pentru acest site, apoi apasă din nou „Deschide ecranul public”.';
  } catch (error) { message.textContent = error.message; }
});

if (!audience) {
  document.querySelector('#start-next').addEventListener('click', async () => {
    if (!available || saving || !match?.winner) return;
    const draw = readDraw(categoryId, categoryStorage(categoryId));
    if (draw?.openKata && !upcomingMatch(draw, matchId) && kataStage(draw, 'quarters')) {
      try { await startKataStage(draw, 'quarters'); } catch (error) { message.textContent = error.message; }
      return;
    }
    const popup = openDisplayWindow();
    try {
      const next = await changeCategory(categoryId, storage => {
        const current = currentScore(categoryId, drawId, matchId, storage);
        if (!current.winner || current.epoch !== epoch) return null;
        const draw = readDraw(categoryId, storage);
        const context = upcomingMatch(draw, matchId);
        return context ? prepareMatch(draw, context.matchId, storage) : null;
      }, { presentation: { tatami, selection: matchSelection } });
      if (!next) { refresh(); return; }
      notifyMatch(channel);
      const url = workflowUrl('./score.html');
      for (const [key, value] of Object.entries(matchSelection(next))) url.searchParams.set(key, value);
      if (!popup) url.searchParams.set('popup', 'blocked');
      location.assign(url.href);
    } catch (error) { message.textContent = error.message; }
  });
  document.querySelectorAll('[data-score]').forEach(button => button.addEventListener('click', () => act({ type: 'score', side: button.dataset.side, amount: Number(button.dataset.score) })));
  document.querySelectorAll('[data-flags]').forEach(button => button.addEventListener('click', () => act({ type: 'flags', side: button.dataset.side, amount: Number(button.dataset.flags) })));
  document.querySelectorAll('[data-finish]').forEach(button => button.addEventListener('click', () => act({ type: 'finish', side: button.dataset.finish })));
  document.querySelector('#duration').addEventListener('change', event => act({ type: 'duration', seconds: Number(event.target.value) }));
  document.querySelector('#toggle-clock').addEventListener('click', () => act({ type: 'toggle-clock' }));
  document.querySelector('#minus-time').addEventListener('click', () => act({ type: 'adjust', seconds: -1 }));
  document.querySelector('#plus-time').addEventListener('click', () => act({ type: 'adjust', seconds: 1 }));
  document.querySelectorAll('[data-match-reset]').forEach(button => button.addEventListener('click', () => act({ type: 'reset' })));

  bindShortcut('Space', document.querySelector('#toggle-clock'), 'Space');
  bindShortcut('ArrowLeft', document.querySelector('#minus-time'), '←');
  bindShortcut('ArrowRight', document.querySelector('#plus-time'), '→');
  bindShortcut('z', document.querySelector('[data-side="blue"][data-score="1"]'));
  bindShortcut('x', document.querySelector('[data-side="blue"][data-score="-1"]'));
  bindShortcut(',', document.querySelector('[data-side="red"][data-score="1"]'));
  bindShortcut('.', document.querySelector('[data-side="red"][data-score="-1"]'));

  document.addEventListener('keydown', event => {
    if (!available || isKataCategory(match.categoryId) || podium.open) return;
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    const button = shortcuts.get(event.key.toLowerCase());
    if (!button) return;
    event.preventDefault();
    if (!event.repeat && !button.disabled) button.click();
  });
}

function visibleMessage() {
  if (!document.querySelector('#kata-view').hidden) return document.querySelector('#kata-message');
  return matchView.hidden ? document.querySelector('#course-message') : message;
}

const fullscreen = document.querySelectorAll('#score-fullscreen, #course-fullscreen, #kata-fullscreen');
for (const button of fullscreen) {
  button.hidden = !document.fullscreenEnabled;
  button.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      const notice = visibleMessage();
      notice.textContent = 'Ecranul complet nu este disponibil în această fereastră.';
    }
  });
}
document.addEventListener('fullscreenchange', () => {
  for (const button of fullscreen) button.textContent = document.fullscreenElement ? 'Ieși din ecran complet' : 'Ecran complet';
});
channel?.addEventListener('message', () => syncAndRefresh(true));
setInterval(syncAndRefresh, 800);
setInterval(() => {
  paintClock();
  if (!audience && !saving && available && match?.running && !isKataCategory(match.categoryId)
      && remainingTime(match, serverNow()) <= 0) act({ type: 'expire' });
}, 200);
if (audience) trackDisplayWindow();
for (const link of document.querySelectorAll('[data-display-link]')) link.href = displayUrl();
window.addEventListener('pageshow', event => { if (event.persisted) syncAndRefresh(true); });
await syncAndRefresh(true);
if (params.get('popup') === 'blocked') {
  const status = visibleMessage();
  status.textContent = 'Permite ferestrele pop-up sau deschide linkul public pe ecranul spectatorilor.';
}
