import { athleteDisplayName } from './model.js?v=16';
import { formatKataMark, kataStage, openKataLabels, openKataScore } from './open-kata-model.js?v=1';

function element(tag, value) {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = value;
  return node;
}

export function kataStageTable(stage, result, highlight = () => false) {
  const section = element('section');
  section.className = 'kata-tables';
  for (const [pass, { performing, marks }] of result.history.entries()) {
    const table = element('table');
    const label = openKataLabels[stage] + (pass ? ' · Departajare ' + pass : '');
    table.createCaption().textContent = label;
    const header = table.createTHead().insertRow();
    for (const label of ['Poziție', 'Sportiv', 'Nota 1', 'Nota 2', 'Nota 3', 'Sumă', 'Statut']) {
      const th = element('th', label);
      th.scope = 'col';
      header.append(th);
    }
    const body = table.createTBody();
    for (const { entrant, place, tied } of result.rows) {
      if (!performing.includes(entrant)) continue;
      const row = body.insertRow();
      row.classList.toggle('is-highlighted', highlight(entrant));
      row.insertCell().textContent = place ?? '—';
      const person = row.insertCell();
      person.append(element('strong', athleteDisplayName(entrant.name)));
      if (entrant.club) person.append(element('small', entrant.club));
      const values = Object.hasOwn(marks, entrant.id) ? marks[entrant.id] : null;
      for (const value of values ? [...values, openKataScore(values).sum] : [null, null, null, null]) {
        row.insertCell().textContent = value === null ? '—' : formatKataMark(value);
      }
      const qualified = result.complete && stage === 'quarters' && place <= 4;
      row.classList.toggle('kata-qualified', qualified);
      row.insertCell().textContent = qualified ? 'Calificat' : tied && result.pass > 0 ? 'Departajare' : '';
    }
    if (pass > 0 && pass === result.pass && !result.complete) section.prepend(table);
    else section.append(table);
  }
  return section;
}

export function kataTables(draw, highlight) {
  const section = element('div');
  for (const stage of Object.keys(openKataLabels)) {
    const result = kataStage(draw, stage);
    if (result) section.append(kataStageTable(stage, result, highlight));
  }
  return section;
}
