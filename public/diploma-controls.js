import { archiveEvent, configureDiplomaFolder, diplomaArchive } from './diploma-archive.js?v=1';

export function setupDiplomaControls() {
  const dialog = document.querySelector('#diploma-settings');
  const choose = document.querySelector('#diploma-folder');
  const status = document.querySelector('#diploma-status');
  const list = document.querySelector('#diploma-files');
  const supported = typeof window.showDirectoryPicker === 'function';
  choose.hidden = !supported;

  async function render() {
    try {
      const { folder, files } = await diplomaArchive();
      if (folder) {
        status.textContent = files.some(file => !file.saved)
          ? 'Mai sunt PDF-uri de salvat. Alege din nou folderul sau descarcă fișierele.'
          : 'Salvarea automată în REZULTATE este activă.';
      } else {
        status.textContent = supported ? 'Alege folderul REZULTATE sau folderul în care vrei să îl creezi.'
          : 'Poți descărca diplomele din lista de mai jos.';
      }
      list.replaceChildren(...files.map(file => {
        const row = document.createElement('li');
        const link = document.createElement('button');
        link.type = 'button';
        link.textContent = `Descarcă ${file.filename}`;
        link.addEventListener('click', () => {
          const url = URL.createObjectURL(file.blob);
          const download = document.createElement('a');
          download.href = url;
          download.download = file.filename;
          download.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        });
        const details = document.createElement('span');
        details.textContent = `${file.categoryName} · ${file.saved ? 'Salvat în REZULTATE' : 'Pregătit pentru salvare'}`;
        row.append(details, link);
        return row;
      }));
    } catch {
      status.textContent = 'Arhiva de diplome nu a putut fi citită. Verifică stocarea browserului.';
    }
  }

  for (const button of document.querySelectorAll('[data-diploma-settings]')) {
    button.addEventListener('click', () => {
      dialog.showModal();
      render();
    });
  }
  choose.addEventListener('click', async () => {
    choose.disabled = true;
    try {
      const folder = await window.showDirectoryPicker({ id: 'victorycup-results', mode: 'readwrite' });
      await configureDiplomaFolder(folder);
      await render();
    } catch (error) {
      if (error.name !== 'AbortError') status.textContent = 'Salvarea în REZULTATE nu a reușit. Alege din nou folderul sau descarcă PDF-urile.';
    } finally {
      choose.disabled = false;
    }
  });
  window.addEventListener(archiveEvent, () => { if (dialog.open && !choose.disabled) render(); });
  window.addEventListener('storage', event => { if (event.key === archiveEvent && dialog.open && !choose.disabled) render(); });
}
