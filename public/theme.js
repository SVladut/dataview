export function setupThemeToggle(toggle) {
  function updateButton() {
    const dark = document.documentElement.dataset.theme !== 'light';
    const label = dark ? 'Activează tema deschisă' : 'Activează tema întunecată';
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
    toggle.querySelector('#theme-label').textContent = dark ? 'Temă deschisă' : 'Temă întunecată';
    document.querySelector('meta[name=theme-color]').content = dark ? '#0b0e14' : '#f6f7f9';
  }
  toggle.addEventListener('click', () => {
    const theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('victorycup-theme', theme); } catch {}
    updateButton();
  });
  updateButton();
}

const toggle = document.querySelector('#theme-toggle');
if (toggle) setupThemeToggle(toggle);
