const form = document.querySelector('#feedback-login');
const password = document.querySelector('#feedback-password');
const submit = form.querySelector('button');
const viewer = document.querySelector('#feedback-responses');
const list = document.querySelector('#feedback-list');
const template = document.querySelector('#feedback-response');
const status = document.querySelector('#feedback-view-status');
const refresh = document.querySelector('#feedback-refresh');
const logout = document.querySelector('#feedback-logout');
const more = document.querySelector('#feedback-more');
const retry = document.querySelector('#feedback-view-retry');
const api = new URL('./api/feedback/', import.meta.url);
const dateFormat = new Intl.DateTimeFormat('ro-RO', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Bucharest',
});
let nextBefore = null;

function showStatus(message, error = false) {
  status.textContent = message;
  status.toggleAttribute('data-error', error);
}

function post(path, body) {
  return fetch(new URL(path, api), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
}

function showLogin(message = '') {
  viewer.hidden = true;
  list.replaceChildren();
  nextBefore = null;
  retry.hidden = true;
  form.hidden = false;
  showStatus(message);
}

function renderAnswer(answer) {
  const fragment = template.content.cloneNode(true);
  for (const element of fragment.querySelectorAll('[data-answer]')) {
    element.textContent = answer[element.dataset.answer] ?? '';
  }
  const time = fragment.querySelector('time');
  time.dateTime = answer.createdAt;
  time.textContent = dateFormat.format(new Date(answer.createdAt));
  fragment.querySelector('[data-answer=rating]').textContent = `${answer.rating} / 5`;
  const comments = fragment.querySelector('.view-feedback-comments');
  for (const comment of comments.children) comment.hidden = !comment.querySelector('dd').textContent;
  comments.hidden = Array.from(comments.children).every(comment => comment.hidden);
  return fragment;
}

async function loadResponses(append = false) {
  const url = new URL('responses', api);
  if (append) url.searchParams.set('before', nextBefore);
  refresh.disabled = more.disabled = logout.disabled = true;
  retry.hidden = true;
  showStatus('Se încarcă răspunsurile…');
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (response.status === 401) {
      showLogin(viewer.hidden ? '' : 'Sesiunea a expirat. Introdu parola din nou.');
      return;
    }
    if (!response.ok) throw new Error('Could not load feedback');
    const page = await response.json();
    const entries = page.answers.map(renderAnswer);
    if (append) list.append(...entries);
    else list.replaceChildren(...entries);
    nextBefore = page.nextBefore;
    more.hidden = nextBefore === null;
    list.hidden = !list.childElementCount;
    form.hidden = true;
    viewer.hidden = false;
    showStatus(list.hidden ? 'Încă nu sunt răspunsuri.' : '');
  } catch {
    showStatus('Răspunsurile nu s-au putut încărca.', true);
    retry.hidden = false;
  } finally {
    refresh.disabled = more.disabled = logout.disabled = false;
  }
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  submit.disabled = true;
  showStatus('Se verifică parola…');
  try {
    const response = await post('login', { password: password.value });
    if (response.ok) {
      form.reset();
      form.hidden = true;
      await loadResponses();
      if (!viewer.hidden) refresh.focus();
    } else {
      const problem = await response.json().catch(() => ({}));
      showStatus(problem.detail || 'Autentificarea nu a reușit.', true);
      password.select();
    }
  } catch {
    showStatus('Conexiunea cu serverul nu este disponibilă.', true);
  } finally {
    submit.disabled = false;
  }
});

logout.addEventListener('click', async () => {
  refresh.disabled = more.disabled = logout.disabled = true;
  try {
    const response = await post('logout', {});
    if (!response.ok) throw new Error('Could not log out');
    showLogin('Te-ai deconectat.');
    password.focus();
  } catch {
    showStatus('Deconectarea nu a reușit. Încearcă din nou.', true);
  } finally {
    refresh.disabled = more.disabled = logout.disabled = false;
  }
});

refresh.addEventListener('click', () => loadResponses());
retry.addEventListener('click', () => loadResponses());
more.addEventListener('click', () => loadResponses(true));
window.addEventListener('pagehide', event => {
  if (event.persisted) {
    viewer.hidden = true;
    list.replaceChildren();
  }
});
window.addEventListener('pageshow', event => {
  if (event.persisted) loadResponses();
});
loadResponses();
