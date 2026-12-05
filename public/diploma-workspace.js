const icons = {
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="m15 4 5 5M4 20l5-1L21 7a2 2 0 0 0-5-5L4 14v6Z"/></svg>',
};

export function diplomaActions(file, workspace, downloadUrl) {
  const actions = document.createElement('span');
  actions.className = 'diploma-file-actions';
  for (const [edit, text, icon] of [[false, 'Previzualizează', 'eye'], [true, 'Refă diploma', 'edit']]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = edit ? 'diploma-edit-action' : 'diploma-preview-action';
    button.innerHTML = icons[icon];
    button.append(document.createTextNode(text));
    button.setAttribute('aria-label', `${text}: ${file.categoryName}`);
    button.disabled = edit && !canEdit(file);
    if (button.disabled) button.title = file.active
      ? 'Confirmă mai întâi imprimarea exemplarului existent.' : 'Această versiune a fost înlocuită.';
    button.addEventListener('click', () => workspace.open(file, downloadUrl, edit));
    actions.append(button);
  }
  const download = document.createElement('a');
  download.href = downloadUrl;
  download.textContent = 'Descarcă PDF';
  actions.append(download);
  return actions;
}

function canEdit(file) {
  return file.active && !['printing', 'review'].includes(file.status);
}

/** Preview the saved PDF or edit a copy. Nothing is persisted until the explicit save action. */
export function createDiplomaWorkspace({ request, onSave = () => {}, onEdit = () => {} }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'diploma-workspace';
  dialog.id = 'diploma-workspace';
  dialog.setAttribute('aria-labelledby', 'diploma-workspace-title');
  dialog.innerHTML = `
    <header class="diploma-workspace-heading">
      <div><p class="diploma-workspace-kicker">DIPLOME VICTORYCUP</p><h2 id="diploma-workspace-title">Previzualizare diplome</h2><p id="diploma-workspace-category"></p></div>
      <button type="button" class="diploma-workspace-close" aria-label="Închide previzualizarea">×</button>
    </header>
    <div class="diploma-workspace-toolbar">
      <div class="diploma-page-navigation">
        <button type="button" data-page-step="-1" aria-label="Diploma anterioară">‹</button>
        <select id="diploma-page-select" aria-label="Alege diploma" disabled><option>Se încarcă…</option></select>
        <button type="button" data-page-step="1" aria-label="Diploma următoare">›</button>
      </div>
      <div class="diploma-view-actions">
        <button type="button" id="diploma-zoom" aria-pressed="false" disabled>Mărește</button>
        <button type="button" id="diploma-start-edit">Refă diploma</button>
        <a id="diploma-preview-download">Descarcă PDF</a>
      </div>
    </div>
    <div class="diploma-workspace-body">
      <form id="diploma-editor" class="diploma-editor" hidden>
        <fieldset id="diploma-editor-fields">
          <h3>Datele categoriei</h3>
          <label>Denumire categorie<input id="diploma-edit-category" maxlength="240" required autocomplete="off"></label>
          <label>Data diplomei<input id="diploma-edit-date" type="date" min="1900-01-01" max="2100-12-31" required></label>
          <div class="diploma-editor-divider"></div>
          <h3 id="diploma-editor-page-title">Datele sportivului</h3>
          <label><span id="diploma-edit-name-label">Nume sportiv</span><input id="diploma-edit-name" maxlength="240" required autocomplete="off"></label>
          <label id="diploma-edit-club-field">Club<input id="diploma-edit-club" maxlength="240" required autocomplete="off"></label>
          <label id="diploma-edit-place-field">Locul obținut<select id="diploma-edit-place"></select></label>
        </fieldset>
        <p class="diploma-editor-help">Folosește selectorul de sus pentru a corecta fiecare diplomă. Categoria și data se aplică tuturor paginilor.</p>
        <p class="diploma-editor-help" id="diploma-athlete-help">Pe diploma pretipărită se imprimă doar locul, categoria și numele sportivului, pe A4 orizontal, pe o singură față. Clubul și data rămân în evidență. Poți salva și fără corecții pentru a aplica formatul nou unui PDF vechi.</p>
        <p class="diploma-editor-help" id="diploma-club-help" hidden>Pe diploma pretipărită se imprimă locul, titlul și numele clubului, pe A4 orizontal, pe o singură față.</p>
        <p class="diploma-editor-help">La salvare, PDF-ul este refăcut și pus în coada de imprimare. Scorurile și clasamentul competiției rămân neschimbate.</p>
      </form>
      <section class="diploma-viewer" aria-label="Previzualizarea documentului">
        <div class="diploma-preview-caption"><span id="diploma-page-counter" role="status" aria-live="polite"></span><span id="diploma-preview-state">Versiunea salvată</span></div>
        <div class="diploma-preview-stage" aria-busy="false"></div>
      </section>
    </div>
    <footer id="diploma-editor-actions" class="diploma-workspace-footer" hidden>
      <button type="button" id="diploma-draft-preview" disabled>Previzualizează modificările</button>
      <button type="submit" form="diploma-editor" id="diploma-save" disabled>Salvează și pune în coadă</button>
    </footer>
    <p id="diploma-workspace-status" class="diploma-workspace-status" role="status" aria-live="polite"></p>`;
  document.body.append(dialog);
  const $ = id => dialog.querySelector(`#${id}`);
  const stage = dialog.querySelector('.diploma-preview-stage');
  const form = $('diploma-editor');
  const pageSelect = $('diploma-page-select');
  const status = $('diploma-workspace-status');
  const previous = dialog.querySelector('[data-page-step="-1"]');
  const next = dialog.querySelector('[data-page-step="1"]');
  let file, downloadUrl, controller, editData;
  let pages = [];
  let page = 0;
  let baseline = '';
  let previewed = '';
  let editing = false;
  let busy = false;
  let saving = false;
  let version = 0;
  let imageVersion = 0;

  const fingerprint = () => editData ? JSON.stringify(editData.document) : '';
  const dirty = () => Boolean(editData && fingerprint() !== baseline);
  const call = (action, options = {}) => request(file, action, { ...options, signal: controller.signal });
  const isClubRanking = () => file.categoryId === 'clasament-cluburi';
  const isAthleteAward = () => ['cel-mai-bun-sportiv', 'cea-mai-buna-sportiva'].includes(file.categoryId);

  function notice(text, error = false) {
    status.textContent = text;
    status.dataset.error = String(error);
  }

  function updateControls() {
    const length = pages.length;
    previous.disabled = busy || !length || page === 0;
    next.disabled = busy || !length || page >= length - 1;
    pageSelect.disabled = busy || !length;
    $('diploma-zoom').disabled = !pages.length;
    $('diploma-start-edit').hidden = editing || !canEdit(file);
    $('diploma-start-edit').disabled = busy || !pages.length;
    $('diploma-editor-fields').disabled = busy;
    $('diploma-draft-preview').disabled = busy || !editing || !editData;
    $('diploma-save').disabled = busy || !editing || !editData;
    dialog.querySelector('.diploma-workspace-close').disabled = saving;
    $('diploma-preview-state').textContent = editing && fingerprint() !== previewed
      ? 'Previzualizare neactualizată' : editing && dirty() ? 'Modificări previzualizate' : 'Versiunea salvată';
    $('diploma-preview-state').dataset.stale = String(editing && fingerprint() !== previewed);
  }

  function pageOptions() {
    pageSelect.replaceChildren(...pages.map((_, index) => {
      const person = editData?.document.pages[index];
      return new Option(person ? `${index + 1} · ${person.name}` : `Diploma ${index + 1}`, String(index));
    }));
    pageSelect.value = String(page);
  }

  function fields() {
    if (!editData) return;
    const draft = editData.document;
    $('diploma-edit-category').value = draft.categoryName;
    $('diploma-edit-date').value = draft.date;
    $('diploma-editor-page-title').textContent = `${isClubRanking() ? 'Club' : 'Sportiv'} · diploma ${page + 1} din ${draft.pages.length}`;
    for (const key of ['name', 'club', 'place']) $('diploma-edit-' + key).value = draft.pages[page][key];
  }

  async function showPage(index) {
    page = Math.max(0, Math.min(index, pages.length - 1));
    const current = ++imageVersion;
    pageSelect.value = String(page);
    $('diploma-page-counter').textContent = `Diploma ${page + 1} din ${pages.length}`;
    fields();
    updateControls();
    if (!pages.length) return;
    stage.setAttribute('aria-busy', 'true');
    const image = new Image();
    image.alt = `Diploma ${page + 1} din ${pages.length} · ${file.categoryName}`;
    image.src = 'data:image/png;base64,' + pages[page];
    try {
      await image.decode();
      if (current !== imageVersion || !dialog.open) return;
      stage.replaceChildren(image);
      stage.scrollTop = stage.scrollLeft = 0;
    } catch { if (current === imageVersion && dialog.open) notice('Pagina nu a putut fi afișată. Redeschide previzualizarea.', true); }
    finally { if (current === imageVersion) stage.setAttribute('aria-busy', 'false'); }
  }

  function acceptPages(data) {
    if (!Array.isArray(data) || !data.length || data.some(image => typeof image !== 'string' || !image)) {
      throw new Error('Documentul nu conține pagini pentru previzualizare.');
    }
    pages = data;
    pageOptions();
  }

  function editMode(on) {
    editing = on;
    form.hidden = !on;
    $('diploma-editor-actions').hidden = !on;
    dialog.classList.toggle('is-editing', on);
    $('diploma-workspace-title').textContent = on ? 'Refă diplomele' : 'Previzualizare diplome';
  }

  async function startEditing() {
    onEdit();
    const opened = version;
    busy = true;
    notice('Se încarcă datele inițiale…');
    updateControls();
    try {
      const data = await call('editor');
      if (opened !== version || !dialog.open) return;
      editData = data;
      baseline = previewed = fingerprint();
      const lastPlace = isClubRanking() ? data.document.pages.length : 3;
      $('diploma-edit-place').replaceChildren(...Array.from({ length: lastPlace }, (_, index) => {
        const place = index + 1;
        return new Option(`Locul ${place}`, String(place));
      }));
      editMode(true);
      fields();
      pageOptions();
      notice('Corectează datele, verifică previzualizarea, apoi salvează.');
    } catch (error) { if (opened === version && dialog.open) notice(error.message, true); }
    finally { if (opened === version) { busy = false; updateControls(); } }
  }

  async function open(selected, url, edit = false) {
    if (edit) onEdit();
    controller?.abort();
    controller = new AbortController();
    const opened = ++version;
    ++imageVersion;
    file = selected;
    const clubRanking = isClubRanking();
    $('diploma-edit-name-label').textContent = clubRanking ? 'Nume club' : 'Nume sportiv';
    $('diploma-edit-club-field').hidden = clubRanking;
    $('diploma-edit-club').disabled = clubRanking;
    $('diploma-edit-place-field').hidden = isAthleteAward();
    $('diploma-athlete-help').hidden = clubRanking || isAthleteAward();
    $('diploma-club-help').hidden = !clubRanking;
    downloadUrl = url;
    editData = undefined;
    pages = [];
    page = 0;
    busy = true;
    saving = false;
    baseline = previewed = '';
    editMode(false);
    stage.classList.remove('is-zoomed');
    $('diploma-zoom').textContent = 'Mărește';
    $('diploma-zoom').setAttribute('aria-pressed', 'false');
    $('diploma-workspace-category').textContent = `${file.categoryId} · ${file.categoryName}`;
    $('diploma-preview-download').href = url;
    $('diploma-page-counter').textContent = '';
    pageSelect.replaceChildren(new Option('Se încarcă…', ''));
    stage.textContent = 'Se încarcă diploma…';
    stage.setAttribute('aria-busy', 'true');
    notice('');
    updateControls();
    if (!dialog.open) dialog.showModal();
    try {
      const data = await call('preview');
      if (opened !== version || !dialog.open) return;
      acceptPages(data);
      await showPage(0);
      if (edit && canEdit(file)) await startEditing();
    } catch (error) {
      if (opened !== version || !dialog.open) return;
      stage.textContent = 'La previzualizare a apărut o problemă.';
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Reîncearcă';
      retry.addEventListener('click', () => open(file, downloadUrl, edit));
      stage.append(retry);
      notice(error.message, true);
    } finally {
      if (opened === version) { busy = false; stage.setAttribute('aria-busy', 'false'); updateControls(); }
    }
  }

  function validate() {
    const invalid = editData.document.pages.findIndex(person => !person.name.trim() || !person.club.trim());
    if (invalid >= 0) { showPage(invalid); notice(`Completează numele și clubul la diploma ${invalid + 1}.`, true); return false; }
    return form.reportValidity();
  }

  async function apply(save) {
    if (busy || !editData || !validate()) return;
    busy = true;
    saving = save;
    const opened = version;
    const submitted = fingerprint();
    notice(save ? 'Se refac diplomele…' : 'Se actualizează previzualizarea…');
    updateControls();
    try {
      const result = await call(save ? 'rebuild' : 'preview', { method: 'POST', body: editData });
      if (opened !== version || !dialog.open) return;
      if (save) {
        editData = result;
        baseline = previewed = fingerprint();
        file = { ...file, categoryName: isClubRanking() || isAthleteAward() ? file.categoryName : result.document.categoryName,
          revision: result.revision, status: 'pending', printed: false };
        $('diploma-workspace-category').textContent = `${file.categoryId} · ${file.categoryName}`;
        editMode(false);
        await onSave();
        notice('Diplomele au fost refăcute și puse în coada de imprimare.');
        // Saving already succeeded; a failed refresh must not suggest saving a duplicate.
        try { acceptPages(await call('preview')); }
        catch (error) {
          pages = [];
          stage.textContent = 'Redeschide previzualizarea pentru a vedea PDF-ul refăcut.';
          notice('Diplomele au fost salvate și puse în coadă, dar previzualizarea nu s-a încărcat. ' + error.message, true);
          return;
        }
      } else {
        acceptPages(result);
        previewed = submitted;
        notice('Previzualizarea include modificările tale. Salvează pentru a reface PDF-ul.');
      }
      if (opened === version && dialog.open) {
        await showPage(page);
        if (!save && matchMedia('(max-width: 780px)').matches) stage.scrollIntoView({ block: 'nearest' });
      }
    } catch (error) {
      if (opened === version && dialog.open) notice(error.message, true);
    } finally { if (opened === version) { busy = saving = false; updateControls(); } }
  }

  function close(force = false) {
    if (!force && (saving || (dirty() && !window.confirm('Ai modificări nesalvate. Închizi fără să le salvezi?')))) return;
    dialog.close();
    controller?.abort();
    ++version;
    ++imageVersion;
    editData = undefined;
    pages = [];
    stage.replaceChildren();
  }

  dialog.querySelector('.diploma-workspace-close').addEventListener('click', () => close());
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('keydown', event => {
    // Keep score/time shortcuts on the underlying operator page from receiving these keys.
    event.stopPropagation();
    if (['ArrowLeft', 'ArrowRight'].includes(event.key) && !event.target.closest('input, select, textarea') && !busy && pages.length) {
      event.preventDefault();
      showPage(page + (event.key === 'ArrowRight' ? 1 : -1));
    }
  });
  previous.addEventListener('click', () => showPage(page - 1));
  next.addEventListener('click', () => showPage(page + 1));
  pageSelect.addEventListener('change', () => showPage(Number(pageSelect.value)));
  $('diploma-start-edit').addEventListener('click', startEditing);
  $('diploma-zoom').addEventListener('click', () => {
    const zoomed = stage.classList.toggle('is-zoomed');
    $('diploma-zoom').textContent = zoomed ? 'Potrivește' : 'Mărește';
    $('diploma-zoom').setAttribute('aria-pressed', String(zoomed));
    if (matchMedia('(max-width: 780px)').matches) stage.scrollIntoView({ block: 'nearest' });
  });
  for (const key of ['category', 'date', 'name', 'club', 'place']) {
    $('diploma-edit-' + key).addEventListener('input', event => {
      if (!editData) return;
      const value = event.target.value;
      if (key === 'category' || key === 'date') editData.document[key === 'category' ? 'categoryName' : key] = value;
      else editData.document.pages[page][key] = key === 'place' ? Number(value) : value;
      if (key === 'name' && isClubRanking()) editData.document.pages[page].club = value;
      updateControls();
      notice('Modificări nesalvate. Actualizează previzualizarea pentru a le verifica.');
    });
  }
  $('diploma-draft-preview').addEventListener('click', () => apply(false));
  form.addEventListener('submit', event => { event.preventDefault(); apply(true); });
  return { open, close };
}
