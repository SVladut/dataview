import { operatorRequest } from './competition-api.js?v=10';
import { openDisplayWindow, tatami } from './display.js?v=1';
import { operatorMode, operatorQueueUrl } from './operator-context.js?v=1';
import { athleteDisplayName } from './model.js?v=16';

export function setupOperatorReview(id) {
  if (!id || !operatorMode() || new URLSearchParams(location.search).get('review') !== '1') return;
  const panel = document.querySelector('#operator-review');
  panel.hidden = false;
  panel.parentElement.classList.add('is-reviewing');
  document.body.classList.add('operator-review-page');
  panel.innerHTML = `
    <h2>Verifică rezultate</h2>
    <table hidden><thead><tr><th scope="col">Loc</th><th scope="col">Sportiv / Echipă</th></tr></thead><tbody></tbody></table>
    <div class="operator-review-actions">
      <p role="status">Se încarcă rezultatele…</p>
      <button class="operator-button" type="button" hidden>Trimite la printat</button>
      <button class="quiet-button" type="button" hidden>Reîncarcă rezultatele</button>
      <a class="operator-button" hidden>Continuă cu următoarea categorie</a>
    </div>`;
  const table = panel.querySelector('table');
  const rows = table.tBodies[0];
  const status = panel.querySelector('[role=status]');
  const [send, retry] = panel.querySelectorAll('button');
  const next = panel.querySelector('a');
  const endpoint = `operator/categories/${encodeURIComponent(id)}/results`;
  let review;

  function render() {
    rows.replaceChildren();
    for (const { entrant, place } of review.placements) {
      const row = rows.insertRow();
      const position = row.insertCell();
      position.className = 'operator-medal';
      position.dataset.place = place;
      position.textContent = place;
      const person = row.insertCell();
      const name = document.createElement('strong');
      name.textContent = athleteDisplayName(entrant.name);
      person.append(name);
      const members = entrant.members?.map(athleteDisplayName).join(' · ');
      if (members || entrant.club) {
        const detail = document.createElement('small');
        detail.textContent = members || entrant.club;
        person.append(detail);
      }
    }
    table.hidden = false;
    send.hidden = review.confirmed;
    next.hidden = !review.confirmed;
    next.href = operatorQueueUrl(tatami, true);
    status.textContent = review.confirmed ? 'Diplomele au fost trimise la printat.' : '';
  }

  async function load() {
    retry.hidden = true;
    send.hidden = next.hidden = true;
    table.hidden = true;
    status.textContent = 'Se încarcă rezultatele…';
    try {
      review = await (await operatorRequest(endpoint)).json();
      render();
    } catch (error) {
      status.textContent = error.message;
      retry.hidden = false;
    }
  }

  retry.addEventListener('click', load);
  send.addEventListener('click', async () => {
    send.disabled = true;
    openDisplayWindow();
    status.textContent = 'Se pregătesc diplomele…';
    try {
      await operatorRequest(endpoint, { method: 'POST', body: JSON.stringify({ revision: review.revision, tatami }) });
      location.replace(operatorQueueUrl(tatami, true));
    } catch (error) {
      if (error.status === 409) {
        await load();
        if (!review?.confirmed && !send.hidden) status.textContent = 'Rezultatele s-au actualizat. Verifică din nou clasamentul.';
      } else {
        status.textContent = error.message;
      }
    } finally {
      send.disabled = false;
    }
  });
  window.addEventListener('pageshow', event => { if (event.persisted) load(); });
  load();
}
