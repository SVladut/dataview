import { categoryStorage, changeCategory, selectDisplay, syncCategory } from './competition-api.js?v=10';
import { openDisplayWindow, tatami } from './display.js?v=1';
import { operatorCategoryUrl, operatorMode, workflowUrl } from './operator-context.js?v=1';
import { podiumReleased } from './operator-model.js?v=2';
import { athleteDisplayName } from './model.js?v=16';
import { withoutGroupSuffix } from './category-names.js?v=11';
import { readDraw, saveDraw, notifyMatch } from './score-session.js?v=24';
import { kataPodium, kataStage, openKataLabels, recordKataMarks } from './open-kata-model.js?v=1';
import { kataStageTable } from './open-kata-view.js?v=1';

const selection = (draw, stage) => ({ category: draw.categoryId, draw: draw.drawId, match: stage });

export async function startKataStage(draw, stage) {
  const popup = openDisplayWindow();
  const selected = await changeCategory(draw.categoryId, storage => {
    const latest = readDraw(draw.categoryId, storage);
    if (latest?.drawId !== draw.drawId || !kataStage(latest, stage)) throw new Error('Etapa nu este disponibilă.');
    saveDraw(latest, storage);
    return selection(latest, stage);
  }, { requireReview: operatorMode(), presentation: { tatami, selection: result => result } });
  const url = workflowUrl('./score.html');
  for (const [key, value] of Object.entries(selected)) url.searchParams.set(key, value);
  if (!popup) url.searchParams.set('popup', 'blocked');
  location.assign(url.href);
}

export function setupKataScore(audience, podium, channel, refresh) {
  const view = document.querySelector('#kata-view');
  const form = view.querySelector('form');
  const inputs = [...form.querySelectorAll('input')];
  const status = view.querySelector('[role=status]');
  const next = view.querySelector('#kata-next');
  const review = view.querySelector('#kata-review');
  const show = view.querySelector('#kata-podium');
  let draw, stage, result, entryKey, saving = false;

  function load(active) {
    view.hidden = false;
    const storage = categoryStorage(active.category);
    draw = readDraw(active.category, storage);
    stage = active.match;
    result = draw?.drawId === active.draw && kataStage(draw, stage);
    const title = draw?.categoryName ?? active.category;
    const categoryName = audience ? withoutGroupSuffix(title) : title;
    view.querySelector('#kata-category').textContent = categoryName;
    view.querySelector('#kata-stage').textContent = openKataLabels[stage];
    document.title = categoryName + ' · ' + openKataLabels[stage];
    view.querySelector('#kata-back').href = workflowUrl('./bracket.html?category=' + encodeURIComponent(active.category));
    const target = result?.next;
    const key = JSON.stringify([active.draw, stage, result?.pass, target?.id]);
    if (entryKey !== key) {
      form.reset();
      entryKey = key;
      status.textContent = '';
    }
    form.hidden = audience || !target;
    form.querySelector('button').disabled = saving;
    view.querySelector('#kata-athlete').textContent = target ? athleteDisplayName(target.name) :
      result?.complete ? 'Clasamentul etapei' : 'Etapa nu este disponibilă';
    view.querySelector('#kata-current').textContent = target
      ? [result.pass ? 'Departajare ' + result.pass : 'În concurs', target.club].filter(Boolean).join(' · ') : '';
    const board = view.querySelector('#kata-ranking');
    board.replaceChildren();
    if (result) board.append(kataStageTable(stage, result));
    next.hidden = audience || stage !== 'quarters' || !result?.complete;
    const final = stage === 'semis' && result?.complete;
    review.hidden = audience || !final || storage.resultReview !== 'pending';
    if (!review.hidden) review.href = operatorCategoryUrl(active.category, tatami, true);
    show.hidden = !final || !podiumReleased(storage.resultReview, audience, active.podium);
    if (show.hidden) podium.clear();
    else if (podium.render(kataPodium(draw), { categoryName, key: draw.drawId + ':' + draw.openKata.updatedAt }) && audience) podium.show();
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (audience || saving || !result?.next) return;
    const expected = draw, phase = stage, pass = result.pass, id = result.next.id;
    const marks = inputs.map(input => Number(input.value));
    saving = true;
    form.querySelector('button').disabled = true;
    try {
      await changeCategory(expected.categoryId, (storage, now) => {
        const latest = readDraw(expected.categoryId, storage);
        if (latest?.drawId !== expected.drawId || JSON.stringify(latest.openKata) !== JSON.stringify(expected.openKata)) {
          throw new Error('Notele au fost actualizate. Verifică sportivul curent.');
        }
        saveDraw(recordKataMarks(latest, phase, pass, id, marks, now), storage);
      }, { requireReview: operatorMode() });
      notifyMatch(channel);
      await refresh(true);
      if (!form.hidden) inputs[0].focus();
    } catch (error) {
      await syncCategory(expected.categoryId).catch(() => {});
      await refresh(true);
      status.textContent = error.message;
    } finally { saving = false; form.querySelector('button').disabled = false; }
  });
  next.addEventListener('click', () => startKataStage(draw, 'semis').catch(error => { status.textContent = error.message; }));
  view.querySelector('#kata-public').addEventListener('click', async () => {
    openDisplayWindow(true);
    try { await selectDisplay(tatami, selection(draw, stage)); }
    catch (error) { status.textContent = error.message; }
  });
  show.addEventListener('click', async () => {
    podium.show();
    if (!audience) {
      openDisplayWindow();
      try { await selectDisplay(tatami, { ...selection(draw, stage), podium: true }); }
      catch (error) { status.textContent = error.message; }
    }
  });
  return { load, hide() { if (!view.hidden) { view.hidden = true; entryKey = null; podium.clear(); } } };
}
