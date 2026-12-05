import { drawKey, scoreKey } from './score-session.js?v=22';
import { courseKey } from './course-session.js?v=2';

const base = new URL('./api/', import.meta.url);
const snapshots = new Map();
const writes = new Map();
const catalogs = new Map();
let login;
let clock;

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(new URL(path, base), {
      cache: 'no-store',
      ...options,
      headers: { ...(options.body && { 'Content-Type': 'application/json' }), ...options.headers },
    });
  } catch { throw new ApiError(0, 'Conexiunea cu serverul nu este disponibilă.'); }
  if (!response.ok && response.status !== 304) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(response.status, data.detail || data.message || `Eroare de la server (HTTP ${response.status}).`);
  }
  return response;
}

function loginDialog() {
  if (login) return login;
  login = new Promise((resolve, reject) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'operator-login';
    dialog.setAttribute('aria-labelledby', 'operator-login-title');
    dialog.innerHTML = `
      <form>
        <h2 id="operator-login-title">Autentificare operator</h2>
        <label for="operator-key">Cod operator</label>
        <input id="operator-key" type="password" autocomplete="current-password" required>
        <p role="status"></p>
        <button type="submit">Autentifică-te</button>
        <button type="button">Anulează</button>
      </form>`;
    const form = dialog.querySelector('form');
    const input = dialog.querySelector('input');
    const submit = form.querySelector('[type=submit]');
    let accepted = false;
    form.addEventListener('submit', async event => {
      event.preventDefault();
      submit.disabled = true;
      try {
        await request('operator/login', { method: 'POST', body: JSON.stringify({ key: input.value }) });
        accepted = true;
        dialog.close();
      } catch (error) {
        form.querySelector('[role=status]').textContent = error.message;
        submit.disabled = false;
        input.select();
      }
    });
    form.querySelector('[type=button]').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
      input.value = '';
      dialog.remove();
      if (accepted) resolve();
      else reject(new ApiError(401, 'Autentificarea operatorului a fost anulată.'));
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
  }).finally(() => { login = null; });
  return login;
}

export async function operatorRequest(path, options, { reauthenticate = false } = {}) {
  if (reauthenticate) await loginDialog();
  try { return await request(path, options); }
  catch (error) {
    if (error.status !== 401) throw error;
    await loginDialog();
    return request(path, options);
  }
}

export async function readCatalog(resource = 'registrations', changesOnly = false) {
  const { data, changed } = await readCatalogWithVersion(resource);
  return changesOnly && !changed ? null : data;
}

export async function readCatalogWithVersion(resource = 'registrations') {
  const previous = catalogs.get(resource);
  const response = await request(resource, { headers: previous?.etag ? { 'If-None-Match': previous.etag } : {} });
  if (response.status === 304) return { ...previous, changed: false };
  const snapshot = { data: await response.json(), etag: response.headers.get('ETag'), changed: true };
  catalogs.set(resource, snapshot);
  return snapshot;
}

export function serverNow() {
  return clock ? Math.round(clock.time + performance.now() - clock.received) : Date.now();
}

function synchronizeClock(time, sent) {
  const received = performance.now();
  if (Number.isFinite(time) && (!clock || sent >= clock.sent)) {
    clock = { time: time + (received - sent) / 2, received, sent };
  }
}

function storageFrom(category, document, parentCategoryId) {
  const values = new Map();
  if (document.draw) values.set(drawKey(category), JSON.stringify(document.draw));
  if (document.course) values.set(courseKey(category), JSON.stringify(document.course));
  if (document.draw) {
    for (const [id, score] of Object.entries(document.scores ?? {})) {
      values.set(scoreKey(document.draw.drawId, id), JSON.stringify(score));
    }
  }
  return {
    changed: false,
    parentCategoryId,
    mergedInto: document.mergedInto,
    mergePending: document.mergePending === true,
    withdrawn: document.withdrawn === true,
    groups: document.groups ?? [],
    resultReview: document.resultReview,
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) {
      this.changed ||= values.get(key) !== value;
      values.set(key, value);
    },
    removeItem(key) {
      if (values.delete(key)) this.changed = true;
    },
    document() {
      const draw = JSON.parse(this.getItem(drawKey(category)));
      const course = JSON.parse(this.getItem(courseKey(category)));
      const prefix = draw ? scoreKey(draw.drawId, '') : null;
      const scores = prefix ? Object.fromEntries([...values].filter(([key]) => key.startsWith(prefix))
        .map(([key, value]) => [key.slice(prefix.length), JSON.parse(value)])) : {};
      return { draw, course, scores };
    },
  };
}

function categoryPath(category) {
  return `categories/${encodeURIComponent(category)}/state`;
}

function remember(category, snapshot) {
  const previous = snapshots.get(category);
  if (previous && previous.revision >= snapshot.revision) return false;
  snapshots.set(category, { ...snapshot, storage: storageFrom(category, snapshot.document, snapshot.parentCategoryId) });
  return true;
}

export function categoryStorage(category) {
  return snapshots.get(category)?.storage ?? storageFrom(category, {});
}

export async function syncCategory(category) {
  if (!category) return false;
  const sent = performance.now();
  const response = await request(categoryPath(category));
  const snapshot = await response.json();
  synchronizeClock(snapshot.serverTime, sent);
  return remember(category, snapshot);
}

export async function readCategoryState(category) {
  return (await request(categoryPath(category))).json();
}

export async function mergeCategories(transfer) {
  await operatorRequest('categories/merge', { method: 'POST', body: JSON.stringify(transfer) });
}

export async function adjustAthlete(change) {
  await operatorRequest('athletes/adjust', { method: 'POST', body: JSON.stringify(change) }, { reauthenticate: change.remove === true });
}

export async function readBrackets(withRosters = false) {
  return (await request(withRosters ? 'brackets?withRosters=true' : 'brackets')).json();
}

export async function redrawCategory(category, draw, expectedStorage) {
  await publishCategoryChange(category, 'redraw', { draw }, expectedStorage);
}

export async function splitCategory(category, draws, catalogTag, expectedStorage) {
  await publishCategoryChange(category, 'split', { draws, catalogTag }, expectedStorage);
}

export async function splitCourseCategory(category, courses, catalogTag, expectedStorage) {
  await publishCategoryChange(category, 'split', { courses, catalogTag }, expectedStorage);
}

export async function cancelCategorySplit(category, expectedStorage) {
  await publishCategoryChange(category, 'cancel-split', {}, expectedStorage);
}

async function publishCategoryChange(category, action, values, expectedStorage) {
  const previous = snapshots.get(category);
  if (!previous || previous.storage !== expectedStorage) {
    throw new ApiError(409, 'Categoria s-a actualizat. Verifică lista și confirmă din nou.');
  }
  const response = await operatorRequest(`categories/${encodeURIComponent(category)}/${action}`, {
    method: 'POST',
    body: JSON.stringify({ revision: previous.revision, ...values }),
  });
  remember(category, await response.json());
}

export function changeCategory(category, action, { initialize = false, presentation, requireReview = false } = {}) {
  const job = (writes.get(category) ?? Promise.resolve()).catch(() => {}).then(async () => {
    if (!snapshots.has(category) || initialize) await syncCategory(category);
    for (let attempt = 0; ; attempt++) {
      const display = presentation ? await readDisplay(presentation.tatami) : null;
      const previous = snapshots.get(category);
      const storage = storageFrom(category, previous.document, previous.parentCategoryId);
      const result = action(storage, serverNow());
      const selection = result && presentation?.selection(result);
      const update = selection ? { tatami: presentation.tatami, snapshot: { revision: display.revision, selection } } : undefined;
      try {
        if (storage.changed || (requireReview && !previous.document.resultReview)) {
          const response = await operatorRequest(categoryPath(category), {
            method: 'PUT',
            body: JSON.stringify({ revision: previous.revision, document: storage.document(), display: update,
              requireReview: requireReview || undefined }),
          });
          remember(category, await response.json());
        } else if (update) await writeDisplay(update.tatami, update.snapshot);
        return result;
      } catch (error) {
        if (error.status !== 409) throw error;
        await syncCategory(category);
        if (!initialize || attempt > 0) throw error;
      }
    }
  });
  writes.set(category, job);
  return job;
}

export async function readDisplay(tatami) {
  return (await request(`displays/${encodeURIComponent(tatami)}`)).json();
}

export async function readDisplayView(tatami) {
  const sent = performance.now();
  const { display, state } = await (await request(`displays/${encodeURIComponent(tatami)}/view`)).json();
  if (state) {
    synchronizeClock(state.serverTime, sent);
    remember(display.selection.category, state);
  }
  return display;
}

function writeDisplay(tatami, snapshot) {
  return operatorRequest(`displays/${encodeURIComponent(tatami)}`, {
    method: 'PUT', body: JSON.stringify(snapshot),
  });
}

export async function selectDisplay(tatami, selection) {
  const { revision } = await readDisplay(tatami);
  await writeDisplay(tatami, { revision, selection });
}
