import './theme.js?v=8';
import { athleteDisplayName, buildCompetition } from './model.js?v=16';
import { bracketEntrants, bracketRounds, roundLabel } from './bracket-model.js?v=20';
import { getCategoryFullName } from './category-names.js?v=10';
import { newDraw, saveDraw, readDraw, scoreKey, bracketMatchScores, prepareMatch, channelName, notifyMatch } from './score-session.js?v=21';
import { SIDES } from './score-model.js?v=15';
import { categoryStorage, changeCategory, readCatalog, redrawCategory, syncCategory } from './competition-api.js?v=4';
import { matchSelection, openDisplayWindow, tatami, tatamiUrl } from './display.js?v=1';

const board = document.querySelector('#bracket-board');
const status = document.querySelector('#bracket-status');
const publish = document.querySelector('#publish-draw');
const redraw = document.querySelector('#redraw');
const reset = document.querySelector('#reset-results');
const fullscreen = document.querySelector('#fullscreen');
const startMatch = document.querySelector('#start-match');
const params = new URLSearchParams(location.search);
const id = params.get('category');
const publicView = params.get('view') === 'public';
startMatch.hidden = reset.hidden = publicView;
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(channelName) : null;
let entrants = [];
let state;
let draw;
let category;
let renderedStorage;
let selectedMatch = null;
let refreshing = false;
let redrawing = false;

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
      const scores = bracketMatchScores(draw, match, categoryStorage(category.id));
      match.sides.forEach((side, sideIndex) => {
        const participant = side.entrant;
        const selected = Boolean(participant && match.winner?.id === participant.id);
        const button = node(publicView ? 'div' : 'button', `bracket-slot ${sideIndex === 0 ? 'aka' : 'ao'}${selected ? ' is-winner' : ''}`);
        button.id = `match-${match.id}-${sideIndex}`;
        if (!publicView) {
          button.type = 'button';
          button.disabled = !match.ready || match.automatic || !participant;
          button.setAttribute('aria-pressed', String(selected));
        }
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
          button.setAttribute('aria-label', (publicView ? description : [...description, 'selectează meciul']).join(', '));
        }
        if (selected || points !== undefined) {
          const result = node('span', 'slot-result');
          result.setAttribute('aria-hidden', 'true');
          if (selected) result.append(node('span', 'slot-check', '✓'));
          if (points !== undefined) result.append(node('span', 'slot-score', String(points)));
          button.append(result);
        }
        if (!publicView) button.addEventListener('click', () => {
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
  startMatch.disabled = redrawing || !selected;
  startMatch.textContent = selected?.winner ? 'Deschide meciul' : 'Start meci';
  status.textContent = selected ? `Meci selectat: ${athleteDisplayName(selected.sides[0].entrant.name)} / ${athleteDisplayName(selected.sides[1].entrant.name)}` : champion
    ? `${state.slots.filter(Boolean).length === 1 ? 'Un singur participant' : 'Câștigătorul categoriei'}: ${athleteDisplayName(champion.name)}${champion.club && !champion.members.length ? ` · ${champion.club}` : ''}`
    : publicView ? 'Tragere oficială' : 'Selectează un meci, apoi apasă „Start meci”. Tururile libere se completează automat.';
  status.classList.toggle('has-champion', Boolean(champion));
  reset.disabled = redrawing || !Object.keys(state.winners).length;
  redraw.disabled = redrawing;
  if (focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
}

function showMessage(message) {
  board.replaceChildren(node('p', 'empty-message', message));
}

async function load() {
  board.setAttribute('aria-busy', 'true');
  try {
    if (!id) {
      document.querySelector('#bracket-category').textContent = 'Categorie inexistentă';
      showMessage('Categoria nu a fost găsită. Alege o categorie din pagina de înscrieri.');
      return;
    }
    if (/^[MF]T\d+$/.test(id)) {
      if (publicView) showMessage('La Traseu, clasamentul se stabilește după timpi.');
      else location.replace(tatamiUrl(`./traseu.html?category=${encodeURIComponent(id)}`));
      return;
    }
    await syncCategory(id);
    draw = readDraw(id, categoryStorage(id));
    if (publicView || draw) {
      category = { id, name: id, fullName: draw?.categoryName ?? getCategoryFullName(id) ?? id,
        facets: { format: /^[MF]KTEAM/.test(id) || draw?.state.slots.some(entrant => entrant?.members?.length) ? 'team' : 'individual' } };
    } else {
      const competition = buildCompetition(await readCatalog());
      category = competition.categories.find(row => row.id === id);
      if (!category) throw new Error('Categoria nu a fost găsită.');
      entrants = bracketEntrants(category);
    }
    document.title = `Bracket ${category.name} · VictoryCup`;
    document.querySelector('#bracket-category').textContent = `${category.name} · ${category.fullName}`;
    const back = document.querySelector('#back-category');
    back.href = tatamiUrl(publicView ? './brackets.html' : `./?q=${encodeURIComponent(category.name)}&scope=category#categories`);
    back.textContent = publicView ? 'Înapoi la Brackets' : `Înapoi la ${category.name}`;
    if (!draw && publicView) {
      showMessage('Tragerea la sorți este în așteptare.');
      return;
    }
    if (!draw && !entrants.length) {
      showMessage(category.detailsPublished === false ? 'Lista nominală nu este publicată. Bracketul va fi disponibil când sunt publicate numele.'
        : category.participants.length ? 'Gruparea pe echipe nu este disponibilă pentru această categorie.'
          : 'Nu există sportivi înscriși în această categorie.');
      return;
    }
    if (!draw) {
      publish.hidden = false;
      showMessage('Tragerea la sorți este în așteptare.');
      status.textContent = 'Tragerea apare în Brackets imediat după salvare.';
      return;
    }
    updateDrawDetails();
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

function updateDrawDetails() {
  state = draw.state;
  publish.hidden = true;
  redraw.hidden = publicView;
  renderedStorage = categoryStorage(category.id);
  const drawn = state.slots.filter(Boolean);
  const byes = drawn.length === 1 ? 0 : state.slots.length - drawn.length;
  const team = category.facets.format === 'team';
  const unit = team ? (drawn.length === 1 ? 'echipă' : 'echipe') : (drawn.length === 1 ? 'sportiv' : 'sportivi');
  document.querySelector('#bracket-count').textContent = `${drawn.length} ${unit} · ${byes} ${byes === 1 ? 'tur liber' : 'tururi libere'}`;
  if (team) {
    document.querySelector('#show-teams').hidden = false;
    document.querySelector('#team-members').replaceChildren(...drawn.map(entrant => {
      const group = node('p');
      group.append(node('strong', '', entrant.name), node('span', '', entrant.members.map(athleteDisplayName).join(' · ')));
      return group;
    }));
  }
}

async function persist(createNext) {
  const expectedDraw = draw.drawId;
  try {
    draw = await changeCategory(category.id, storage => {
      const latest = readDraw(category.id, storage);
      if (latest?.drawId !== expectedDraw) throw new Error('Tragerea s-a schimbat. Verifică bracketul și încearcă din nou.');
      return saveDraw(createNext(latest, storage), storage);
    });
    updateDrawDetails();
    selectedMatch = null;
    notifyMatch(channel);
    render();
  } catch (error) { status.textContent = error.message; }
}

async function newCategoryDraw() {
  const catalog = buildCompetition(await readCatalog());
  const latest = catalog.categories.find(row => row.id === id);
  if (!latest) throw new Error('Categoria nu mai există în lista de înscrieri.');
  const participants = bracketEntrants(latest);
  if (!participants.length) throw new Error('Nu sunt participanți pentru tragerea la sorți.');
  return newDraw(latest, participants);
}

publish.addEventListener('click', async () => {
  if (publicView || draw) return;
  publish.disabled = true;
  try {
    const proposed = await newCategoryDraw();
    draw = await changeCategory(id, storage => readDraw(id, storage) ?? saveDraw(proposed, storage), { initialize: true });
    updateDrawDetails();
    notifyMatch(channel);
    render();
  } catch (error) { status.textContent = error.message; }
  finally { publish.disabled = false; }
});

redraw.addEventListener('click', async () => {
  if (publicView || !draw || redrawing) return;
  const expectedStorage = renderedStorage;
  if (!window.confirm('Refaci tragerea? Noua variantă se publică imediat. Scorurile și rezultatele se resetează, iar diplomele în așteptare ies din coadă.')) return;
  redrawing = true;
  redraw.disabled = reset.disabled = startMatch.disabled = true;
  let notice;
  try {
    const proposed = await newCategoryDraw();
    await redrawCategory(id, proposed, expectedStorage);
    draw = readDraw(id, categoryStorage(id));
    updateDrawDetails();
    selectedMatch = null;
    notifyMatch(channel);
    notice = 'Noua tragere a fost publicată.';
  } catch (error) {
    await refreshDraw();
    notice = error.message;
  } finally {
    redrawing = false;
    render();
    status.textContent = notice;
  }
});
reset.addEventListener('click', () => persist((latest, storage) => {
  const epochs = { ...latest.epochs };
  for (const match of bracketRounds(latest.state).flat()) {
    epochs[match.id] = (epochs[match.id] ?? 0) + 1;
    storage.removeItem(scoreKey(latest.drawId, match.id));
  }
  return { ...latest, state: { ...latest.state, winners: {} }, results: {}, epochs };
}));
startMatch.addEventListener('click', async () => {
  const chosen = selectedMatch;
  if (!chosen) return;
  startMatch.disabled = true;
  const popup = openDisplayWindow();
  try {
    const expected = draw;
    const score = await changeCategory(category.id, storage => prepareMatch(expected, chosen, storage),
      { presentation: { tatami, selection: matchSelection } });
    const url = tatamiUrl('./score.html');
    for (const [key, value] of Object.entries(matchSelection(score))) url.searchParams.set(key, value);
    if (!popup) url.searchParams.set('popup', 'blocked');
    notifyMatch(channel);
    location.assign(url.href);
  } catch (error) {
    startMatch.disabled = selectedMatch !== chosen;
    status.textContent = error.message;
  }
});

async function refreshDraw() {
  if (!category || refreshing || document.hidden) return;
  refreshing = true;
  try {
    await syncCategory(category.id);
    const storage = categoryStorage(category.id);
    if (storage === renderedStorage) return;
    const latest = readDraw(category.id, storage);
    if (!latest) return;
    if (latest.drawId !== draw?.drawId) selectedMatch = null;
    draw = latest;
    updateDrawDetails();
    render(board.contains(document.activeElement) ? document.activeElement.id : undefined);
  } catch (error) { renderedStorage = null; status.textContent = error.message; }
  finally { refreshing = false; }
}
window.addEventListener('pageshow', event => { if (event.persisted) refreshDraw(); });
channel?.addEventListener('message', refreshDraw);
document.addEventListener('visibilitychange', refreshDraw);
setInterval(refreshDraw, publicView ? 3000 : 1200);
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
