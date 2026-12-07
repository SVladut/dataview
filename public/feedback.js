const form = document.querySelector('#feedback');
const submit = document.querySelector('#feedback-submit');
const status = document.querySelector('#feedback-status');
const thanks = document.querySelector('#feedback-thanks');
let pendingSubmission;

submit.disabled = false;

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (submit.disabled) return;

  const answers = Object.fromEntries(new FormData(form));
  answers.rating = Number(answers.rating);
  const signature = JSON.stringify(answers);
  submit.disabled = true;
  status.removeAttribute('data-error');
  status.textContent = 'Se trimite feedbackul…';

  try {
    if (pendingSubmission?.signature !== signature) {
      pendingSubmission = { signature, requestId: crypto.randomUUID() };
    }
    const response = await fetch(form.action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...answers, requestId: pendingSubmission.requestId }),
    });
    if (!response.ok) throw new Error('Feedback submission failed');

    pendingSubmission = undefined;
    status.textContent = '';
    form.hidden = true;
    thanks.hidden = false;
    thanks.querySelector('h2').focus();
  } catch {
    status.setAttribute('data-error', '');
    status.textContent = 'Feedbackul nu a putut fi trimis. Încearcă din nou.';
  } finally {
    submit.disabled = false;
  }
});

document.querySelector('#feedback-again').addEventListener('click', () => {
  form.reset();
  thanks.hidden = true;
  form.hidden = false;
  form.elements.rol.focus();
});
