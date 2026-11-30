import './theme.js?v=8';
import { athleteDisplayName, buildCompetition } from './model.js?v=16';
import { bracketEntrants, bracketRounds, roundLabel } from './bracket-model.js?v=20';
import { restoreDraw, newDraw, saveDraw, readDraw, drawKey, scoreKey, bracketMatchScores, prepareMatch, channelName, notifyMatch, openAudience } from './score-session.js?v=20';
import { SIDES } from './score-model.js?v=15';

const board = document.querySelector('#bracket-board');
const status = document.querySelector('#bracket-status');
const redraw = document.querySelector('#redraw');
const reset = document.querySelector('#reset-results');
const fullscreen = document.querySelector('#fullscreen');
const startMatch = document.querySelector('#start-match');
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(channelName) : null;
let entrants = [];
let state;
let draw;
let category;
let selectedMatch = null;

function node(tag, className, text) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (text !== undefined) result.textContent = text;
  return result;
}

function render(focusId) {
  const rounds = bracketRounds(state);
  const style = getComputedStyle(board);
  const width = Math.max(1, board.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
  const totalHeight = Math.max(1, board.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom));
  const headingHeight = Math.min(36, totalHeight * 0.1);
  const height = totalHeight - headingHeight;
  const pitch = height / rounds[0].length;
  const columnGap = Math.min(52, width / (rounds.length * 8));
  const columnWidth = (width - (rounds.length - 1) * columnGap) / rounds.length;
  const canvas = node('div', 'bracket-canvas');
  canvas.style.width = `${width}px`;
  canvas.style.height = `${totalHeight}px`;
  canvas.style.setProperty('--slot-padding', `${Math.min(12, columnWidth * 0.04)}px`);
  canvas.style.setProperty('--heading-size', `${Math.min(16, columnWidth * 0.12, headingHeight * 0.6)}px`);
  const connections = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  connections.classList.add('bracket-connections');
  connections.setAttribute('width', String(width));
  connections.setAttribute('height', String(height + headingHeight));
  connections.setAttribute('aria-hidden', 'true');
  canvas.append(connections);
  rounds.forEach((round, roundIndex) => {
    const column = node('section', 'bracket-round');
    const cardHeight = Math.min(132, pitch * 2 ** roundIndex * 0.88);
    const slotHeight = Math.max(1, (cardHeight - 2) / 2);
    column.style.setProperty('--card-height', `${cardHeight}px`);
    column.style.setProperty('--slot-height', `${slotHeight}px`);
    column.style.setProperty('--name-size', `${Math.min(14, slotHeight * 0.8, columnWidth * 0.11)}px`);
    column.classList.toggle('is-compact', slotHeight < 40 || columnWidth < 150);
    column.style.left = `${roundIndex * (columnWidth + columnGap)}px`;
    column.style.width = `${columnWidth}px`;
    const label = roundLabel(state.slots.length / 2 ** roundIndex);
    column.setAttribute('aria-label', label);
    column.append(node('h2', '', label));
    round.forEach((match, index) => {
      const center = (index + 0.5) * 2 ** roundIndex * pitch + headingHeight;
      const card = node('article', `bracket-match${match.winner ? ' is-decided' : ''}${selectedMatch === match.id ? ' is-selected' : ''}`);
      card.style.top = `${center - cardHeight / 2}px`;
      card.dataset.match = match.id;
      card.setAttribute('aria-label', `${label}, meciul ${index + 1}${match.automatic ? ', avansare automată' : ''}`);
      const scores = bracketMatchScores(draw, match);
      match.sides.forEach((side, sideIndex) => {
        const participant = side.entrant;
        const selected = Boolean(participant && match.winner?.id === participant.id);
        const button = node('button', `bracket-slot ${sideIndex === 0 ? 'aka' : 'ao'}${selected ? ' is-winner' : ''}`);
        button.type = 'button';
        button.disabled = !match.ready || match.automatic || !participant;
        button.id = `match-${match.id}-${sideIndex}`;
        button.setAttribute('aria-pressed', String(selected));
        const name = participant ? athleteDisplayName(participant.name) : (side.resolved ? 'Tur liber' : 'În așteptare');
        const entrant = node('span', 'slot-entrant');
        entrant.append(node('span', 'slot-name', name));
        const detail = participant ? (participant.members.length ? participant.members.map(athleteDisplayName).join(', ') : participant.club)
          : side.resolved ? 'Avansare automată' : 'Câștigătorul meciului anterior';
        entrant.append(node('span', 'slot-detail', detail));
        button.append(entrant);
        const points = scores?.[SIDES[sideIndex]];
        const scoreLabel = points === undefined ? '' : `${match.winner ? 'Scor final' : 'Scor în lucru'}: ${points}`;
        const description = [name, detail, scoreLabel, selected ? 'Câștigător' : ''].filter(Boolean);
        button.title = description.join(' · ');
        if (participant) {
          button.setAttribute('aria-label', [...description, 'selectează meciul'].join(', '));
        }
        if (selected || points !== undefined) {
          const result = node('span', 'slot-result');
          result.setAttribute('aria-hidden', 'true');
          if (selected) result.append(node('span', 'slot-check', '✓'));
          if (points !== undefined) result.append(node('span', 'slot-score', String(points)));
          button.append(result);
        }
        button.addEventListener('click', () => {
          selectedMatch = match.id;
          render(button.id);
        });
        card.append(button);
      });
      column.append(card);
      if (roundIndex < rounds.length - 1) {
        const x = roundIndex * (columnWidth + columnGap) + columnWidth;
        const destination = (Math.floor(index / 2) + 0.5) * 2 ** (roundIndex + 1) * pitch + headingHeight;
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', `M ${x} ${center} H ${x + columnGap / 2} V ${destination} H ${x + columnGap}`);
        connections.append(path);
      }
    });
    canvas.append(column);
  });
  board.replaceChildren(canvas);
  const champion = rounds.at(-1)[0].winner;
  const selected = rounds.flat().find(match => match.id === selectedMatch && match.ready && !match.automatic);
  if (!selected) selectedMatch = null;
  startMatch.disabled = !selected;
  startMatch.textContent = selected?.winner ? 'Deschide meciul' : 'Start meci';
  status.textContent = selected ? `Meci selectat: ${athleteDisplayName(selected.sides[0].entrant.name)} / ${athleteDisplayName(selected.sides[1].entrant.name)}` : champion
    ? `${entrants.length === 1 ? 'Un singur participant' : 'Câștigătorul categoriei'}: ${athleteDisplayName(champion.name)}${champion.club && !champion.members.length ? ` · ${champion.club}` : ''}`
    : 'Selectează un meci, apoi apasă „Start meci”. Tururile libere se completează automat.';
  status.classList.toggle('has-champion', Boolean(champion));
  reset.disabled = !Object.keys(state.winners).length;
  redraw.disabled = entrants.length < 2;
  if (focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
}

function showMessage(message) {
  board.replaceChildren(node('p', 'empty-message', message));
}

async function load() {
  board.setAttribute('aria-busy', 'true');
  try {
    const response = await fetch(new URL('./data/registrations.json', import.meta.url), { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const competition = buildCompetition(await response.json());
    const id = new URL(location.href).searchParams.get('category');
    category = competition.categories.find(row => row.id === id);
    if (!category) {
      document.querySelector('#bracket-category').textContent = 'Categorie inexistentă';
      showMessage('Categoria nu a fost găsită. Alege o categorie din pagina de înscrieri.');
      return;
    }
    if (category.facets.family === 't') {
      location.replace(`./traseu.html?category=${encodeURIComponent(category.id)}`);
      return;
    }
    document.title = `Bracket ${category.name} · VictoryCup`;
    document.querySelector('#bracket-category').textContent = `${category.name} · ${category.fullName}`;
    const back = document.querySelector('#back-category');
    back.href = `./?q=${encodeURIComponent(category.name)}&scope=category#categories`;
    back.textContent = `Înapoi la ${category.name}`;
    entrants = bracketEntrants(category);
    if (!entrants.length) {
      showMessage(category.detailsPublished === false ? 'Lista nominală nu este publicată. Bracketul va fi disponibil când sunt publicate numele.'
        : category.participants.length ? 'Gruparea pe echipe nu este disponibilă pentru această categorie.'
          : 'Nu există sportivi înscriși în această categorie.');
      return;
    }
    draw = restoreDraw(category, entrants);
    state = draw.state;
    const byes = entrants.length === 1 ? 0 : state.slots.length - entrants.length;
    const unit = category.facets.format === 'team' ? (entrants.length === 1 ? 'echipă' : 'echipe')
      : (entrants.length === 1 ? 'sportiv' : 'sportivi');
    document.querySelector('#bracket-count').textContent = `${entrants.length} ${unit} · ${byes} ${byes === 1 ? 'tur liber' : 'tururi libere'}`;
    if (category.facets.format === 'team') {
      document.querySelector('#show-teams').hidden = false;
      document.querySelector('#team-members').replaceChildren(...entrants.map(team => {
        const group = node('p');
        group.append(node('strong', '', team.name), node('span', '', team.members.map(athleteDisplayName).join(' · ')));
        return group;
      }));
    }
    render();
  } catch (error) {
    document.querySelector('#bracket-category').textContent = 'Încărcarea datelor a eșuat';
    showMessage('Bracketul nu a putut fi încărcat.');
    const retry = node('button', 'quiet-button', 'Reîncearcă');
    retry.type = 'button';
    retry.addEventListener('click', load);
    board.append(retry);
    console.error('Încărcarea bracketului a eșuat:', error);
  } finally {
    board.setAttribute('aria-busy', 'false');
  }
}

function persist(next) {
  try {
    saveDraw(next);
    draw = next;
    state = draw.state;
    selectedMatch = null;
    notifyMatch(channel);
    render();
  } catch { status.textContent = 'Salvarea locală nu este disponibilă. Permite stocarea în browser.'; }
}

redraw.addEventListener('click', () => persist(newDraw(category, entrants)));
reset.addEventListener('click', () => persist({ ...draw, drawId: crypto.randomUUID(), state: { ...state, winners: {} }, results: {}, epochs: {} }));
startMatch.addEventListener('click', () => {
  try {
    const score = prepareMatch(draw, selectedMatch);
    const url = new URL('./score.html', location.href);
    for (const [key, value] of Object.entries({ category: category.id, draw: draw.drawId, match: selectedMatch, epoch: score.epoch })) url.searchParams.set(key, value);
    openAudience(score);
    notifyMatch(channel);
    location.assign(url.href);
  } catch (error) { status.textContent = error.message; }
});

function refreshDraw() {
  if (!draw) return;
  const latest = readDraw(draw.categoryId);
  if (!latest) return;
  draw = latest;
  state = draw.state;
  render(board.contains(document.activeElement) ? document.activeElement.id : undefined);
}
window.addEventListener('storage', event => {
  if (draw && (event.key === drawKey(draw.categoryId) || event.key?.startsWith(scoreKey(draw.drawId, '')))) refreshDraw();
});
window.addEventListener('pageshow', event => { if (event.persisted) refreshDraw(); });
channel?.addEventListener('message', refreshDraw);
document.querySelector('#show-teams').addEventListener('click', () => document.querySelector('#team-roster').showModal());
document.querySelector('#close-teams').addEventListener('click', () => document.querySelector('#team-roster').close());
fullscreen.hidden = !document.fullscreenEnabled;
fullscreen.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    status.textContent = 'Ecranul complet nu este disponibil. Bracketul este adaptat la fereastra curentă.';
  }
});
document.addEventListener('fullscreenchange', () => {
  fullscreen.textContent = document.fullscreenElement ? 'Ieși din ecran complet' : 'Ecran complet';
});
let resizeFrame;
new ResizeObserver(() => {
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => {
    if (state) render(board.contains(document.activeElement) ? document.activeElement.id : undefined);
  });
}).observe(board);
load();
