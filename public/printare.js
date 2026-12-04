import { createDiplomaWorkspace, diplomaActions } from './diploma-workspace.js?v=2';
import { diplomaCanvas } from './diploma-pdf.js?v=5';

const $ = id => document.getElementById(id);
const printStation = new URLSearchParams(location.search).get('mod') === 'automat'
  && matchMedia('(display-mode: standalone)').matches;
$('open-silent-print').hidden = printStation;
if (printStation) {
  document.querySelector('nav [aria-current="page"]').href = location.href;
  $('printer-mode').textContent = 'Diplomele se trimit către imprimanta configurată în acest profil Edge.';
  $('pickup-mode').textContent = 'Ține fereastra deschisă cât timp vrei să preiei diplomele noi.';
  $('test').hidden = false;
  $('toggle').hidden = false;
}
let authenticated = false;
let automatic = false;
let refreshing = false;
let printing = false;
let lastList;
let listUnavailable = false;
const diplomas = createDiplomaWorkspace({
  request: (file, action, options) => request('files/' + encodeURIComponent(file.id) + '/' + action, options),
  onSave: refresh,
  onEdit: () => {
    if (!automatic) return;
    setAutomatic(false);
    $('status').textContent = 'Preluarea automată a fost oprită pentru editarea diplomelor. O poți reporni după salvare.';
  },
});

function setAutomatic(on) {
  automatic = on;
  $('toggle').setAttribute('aria-pressed', String(on));
  $('toggle').textContent = on ? 'Oprește preluarea' : 'Pornește preluarea';
}

function lockDesk() {
  diplomas.close(true);
  authenticated = false;
  setAutomatic(false);
  lastList = undefined;
  $('files').replaceChildren();
  $('desk').hidden = true;
  $('login').hidden = false;
}

async function request(path, { method = 'GET', body, token, signal } = {}) {
  const headers = { 'X-Print-Desk': '1' };
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers['X-Print-Claim'] = token;
  const response = await fetch('./api/print-desk/' + path, {
    method, headers, body: body && JSON.stringify(body), cache: 'no-store', signal,
  });
  if (response.status === 401) {
    lockDesk();
    throw new Error(path === 'login' ? 'Cod de acces incorect.' : 'Introdu codul de acces pentru printare.');
  }
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.detail || error.message || (response.status === 409
      ? 'Starea diplomei s-a schimbat. Verifică lista actualizată.'
      : 'Cererea nu a reușit. Verifică legătura cu serverul.'));
  }
  return response.status === 204 ? null : response.json();
}

const labels = { pending: 'În așteptare', claimed: 'Rezervat', printing: 'Imprimare în curs',
  printed: 'Imprimat', review: 'De confirmat', superseded: 'Înlocuit · neimprimat' };

function render(files) {
  const key = JSON.stringify(files);
  if (key === lastList) return;
  lastList = key;
  $('empty').hidden = files.length > 0;
  $('files').replaceChildren(...files.map(file => {
    const row = document.createElement('li');
    row.dataset.printed = String(file.printed);
    const name = document.createElement('strong');
    name.textContent = file.categoryName;
    const state = document.createElement('small');
    state.textContent = [labels[file.status], !file.active && file.status !== 'superseded' ? 'versiune anterioară' : ''].filter(Boolean).join(' · ');
    row.append(name, state, diplomaActions(file, diplomas, './api/print-desk/files/' + encodeURIComponent(file.id) + '/pdf'));
    if (file.printError) {
      state.title = file.printError;
      for (const printed of [true, false]) {
        const button = document.createElement('button');
        button.textContent = printed ? 'Confirmă imprimarea' : file.active ? 'Repune în coadă' : 'Confirmă neimprimarea';
        button.addEventListener('click', async () => {
          if (!window.confirm(printed ? 'Exemplarul a fost imprimat?' : 'Confirmi că exemplarul nu a fost imprimat?')) return;
          try {
            await request('files/' + file.id + '/resolve', { method: 'POST', body: { printed } });
            await refresh();
          } catch (error) { $('status').textContent = error.message; }
        });
        row.append(button);
      }
    }
    return row;
  }));
}

// afterprint signals the end of preview, including cancellation. Only an operator confirms the paper copy.
async function printPages(title) {
  const previousTitle = document.title;
  document.title = title;
  try {
    await printDocument();
  } finally { document.title = previousTitle; }
}

function printDocument() {
  return new Promise((resolve, reject) => {
    function finish() { clean(); resolve(); }
    function clean() {
      window.removeEventListener('afterprint', finish);
      clearTimeout(timeout);
    }
    const timeout = setTimeout(() => {
      clean();
      reject(new Error('Browserul nu a confirmat închiderea dialogului. Verifică imprimanta înainte de a continua.'));
    }, 120_000);
    window.addEventListener('afterprint', finish, { once: true });
    try { window.print(); } catch (error) { clean(); reject(error); }
  });
}

async function nextFile() {
  const job = await request('claim', { method: 'POST' });
  if (!job) return;
  const post = action => request(job.id + '/' + action, { method: 'POST', token: job.token });
  let began = false;
  try {
    const pages = await request(job.id + '/pages', { token: job.token });
    const images = await Promise.all(pages.map(async data => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      return image;
    }));
    if (!automatic) return;
    $('paper').replaceChildren(...images);
    await post('begin');
    began = true;
    $('status').textContent = 'Se trimite la imprimare categoria ' + job.categoryId + '…';
    try { await printPages('VictoryCup - ' + job.categoryId); }
    finally { await post('submitted'); }
    $('status').textContent = 'Verifică exemplarul pentru ' + job.categoryId + ' și confirmă imprimarea în listă.';
  } finally {
    $('paper').replaceChildren();
    if (!began) await post('release');
  }
}

async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    render(await request('files'));
    if (!authenticated || listUnavailable) $('status').textContent = automatic ? 'Preluare activă pe acest calculator.' : '';
    listUnavailable = false;
    authenticated = true;
    $('login').hidden = true;
    $('desk').hidden = false;
    if (automatic && !printing) {
      printing = true;
      try { await nextFile(); }
      catch (error) {
        setAutomatic(false);
        $('status').textContent = 'Preluarea s-a oprit. ' + error.message;
      } finally { printing = false; }
    }
  } catch (error) {
    listUnavailable = true;
    $('files').replaceChildren();
    lastList = undefined;
    $('empty').hidden = true;
    if (!authenticated) $('login').hidden = false;
    $('status').textContent = error.message;
  } finally { refreshing = false; }
}

$('login').addEventListener('submit', async event => {
  event.preventDefault();
  try {
    await request('login', { method: 'POST', body: { key: $('code').value } });
    $('code').value = '';
    await refresh();
  } catch (error) { $('status').textContent = error.message; }
});
$('toggle').addEventListener('click', () => {
  if (!printStation) return;
  setAutomatic(!automatic);
  $('status').textContent = automatic ? 'Preluare activă pe acest calculator.' : 'Preluarea este oprită.';
  if (automatic) refresh();
});
$('test').addEventListener('click', async () => {
  if (!printStation || printing) return;
  printing = true;
  try {
    const canvas = await diplomaCanvas({ place: 1, name: 'NUME SPORTIV' }, 'Kata Masculin 9–10 ani 10–9 KYU');
    const sample = new Image();
    sample.src = canvas.toDataURL('image/png');
    await sample.decode();
    $('paper').replaceChildren(sample);
    await printPages('VictoryCup - Proba');
    $('status').textContent = 'Verifică pagina de probă la imprimantă.';
  } catch (error) { $('status').textContent = error.message; }
  finally { $('paper').replaceChildren(); printing = false; }
});
refresh();
setInterval(() => { if (authenticated) refresh(); }, 3000);
window.addEventListener('online', refresh);
