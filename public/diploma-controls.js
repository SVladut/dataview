import { operatorRequest } from './competition-api.js?v=2';
import { createDiplomaWorkspace, diplomaActions } from './diploma-workspace.js?v=1';

const printLabels = { pending: 'În așteptare', claimed: 'Rezervat', printing: 'Trimitere la imprimantă',
  printed: 'Trimis la imprimantă', review: 'De verificat', superseded: 'Înlocuit' };

export function setupDiplomaControls() {
  const dialog = document.querySelector('#diploma-settings');
  const status = document.querySelector('#diploma-status');
  const list = document.querySelector('#diploma-files');
  let loaded = false;
  let busy = false;
  let previous;
  const diplomas = createDiplomaWorkspace({
    request: async (file, action, { body, ...options } = {}) => (await operatorRequest(`operator/diplomas/${encodeURIComponent(file.id)}/${action}`, {
      ...options, ...(body && { body: JSON.stringify(body) }),
    })).json(),
    onSave: render,
  });

  async function render() {
    if (busy) return;
    busy = true;
    try {
      const files = await (await operatorRequest('operator/diplomas')).json();
      loaded = true;
      status.textContent = files.length ? 'Diplome generate și starea imprimării.' : 'Diplomele apar după încheierea primei categorii.';
      const fingerprint = JSON.stringify(files);
      if (fingerprint === previous) return;
      previous = fingerprint;
      list.replaceChildren(...files.map(file => {
        const row = document.createElement('li');
        const text = document.createElement('span');
        text.textContent = `${file.categoryName} · ${printLabels[file.status]}`;
        row.append(text, diplomaActions(file, diplomas, new URL(`./api/operator/diplomas/${encodeURIComponent(file.id)}/pdf`, location.href)));
        if (file.printError) {
          const note = document.createElement('p');
          note.textContent = file.printError;
          row.append(note);
          for (const printed of [true, false]) {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = printed ? 'Confirmă imprimarea' : 'Pune din nou în coadă';
            button.addEventListener('click', async () => {
              if (!confirm(printed ? 'Confirmi că diploma a fost imprimată?' : 'Confirmi că diploma nu a fost imprimată?')) return;
              try {
                await operatorRequest(`operator/diplomas/${file.id}/resolve`, {
                  method: 'POST', body: JSON.stringify({ printed }),
                });
                render();
              } catch (error) { status.textContent = error.message; }
            });
            row.append(button);
          }
        }
        return row;
      }));
    } catch (error) { loaded = false; status.textContent = error.message; }
    finally { busy = false; }
  }
  for (const button of document.querySelectorAll('[data-diploma-settings]')) {
    button.addEventListener('click', () => { dialog.showModal(); render(); });
  }
  dialog.addEventListener('close', () => { loaded = false; });
  setInterval(() => { if (dialog.open && loaded) render(); }, 4000);
}
