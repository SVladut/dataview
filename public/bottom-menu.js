import { tatamiUrl } from './display.js?v=1';
import { setupThemeToggle } from './theme.js?v=9';

const icons = {
  registrations: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
  statistics: '<path d="M4 20h16M7 16v-4m5 4V8m5 8V4"/>',
  print: '<path d="M7 8V4h10v4M7 16H5a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-2"/><path d="M7 14h10v6H7zM17 12h1"/>',
  live: '<circle cx="12" cy="12" r="1.5"/><path d="M8.5 8.5a5 5 0 0 0 0 7m7-7a5 5 0 0 1 0 7M5.5 5.5a9.2 9.2 0 0 0 0 13m13-13a9.2 9.2 0 0 1 0 13"/>',
  settings: '<path d="M5 5v14m7-14v14m7-14v14"/><circle cx="5" cy="9" r="2"/><circle cx="12" cy="15" r="2"/><circle cx="19" cy="10" r="2"/>',
};

function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
}

class CompetitionMenu extends HTMLElement {
  connectedCallback() {
    if (this.firstElementChild) return;
    const page = this.getAttribute('page') ?? 'registrations';
    const current = name => page === name ? ' aria-current="page"' : '';
    const settings = ['brackets', 'awards', 'rankings', 'operator'].includes(page) ? current(page) : '';
    const liveTarget = page === 'live' ? '' : ' target="_blank" rel="noopener"';
    this.innerHTML = `
      <nav class="bottom-menu" aria-label="Navigare principală">
        <a class="bottom-menu-item" data-registrations${current('registrations')}>
          ${icon('registrations')}<span>Înscrieri</span>
        </a>
        <a class="bottom-menu-item" data-statistics${current('statistics')}>
          ${icon('statistics')}<span>Statistici</span>
        </a>
        <a class="bottom-menu-item bottom-menu-print" href="victorycup-print:open">
          ${icon('print')}<span>Printare diplome</span>
        </a>
        <a class="bottom-menu-item bottom-menu-live" data-live${current('live')}${liveTarget}>
          ${icon('live')}<span>Live</span>
        </a>
        <button type="button" class="bottom-menu-item" popovertarget="menu-settings"${settings}>
          ${icon('settings')}<span>Setări</span>
        </button>
      </nav>
      <section id="menu-settings" class="bottom-settings" popover aria-labelledby="menu-settings-title">
        <h2 id="menu-settings-title">Setări</h2>
        <a data-brackets class="theme-toggle"${current('brackets')}>Brackets</a>
        <a data-operator-page class="theme-toggle"${current('operator')}>Operator</a>
        <a data-rankings class="theme-toggle"${current('rankings')}>Clasament</a>
        <a data-awards class="theme-toggle"${current('awards')}>Necesar</a>
        <a data-merge-categories class="theme-toggle">Comasează categorii</a>
        <button id="theme-toggle" class="theme-toggle" type="button" autofocus>
          <span id="theme-label"></span>
        </button>
      </section>
    `;
    this.querySelector('[data-registrations]').href = page === 'registrations' ? '#categories' : tatamiUrl('./#categories');
    this.querySelector('[data-statistics]').href = tatamiUrl('./statistici.html');
    this.querySelector('[data-live]').href = tatamiUrl('./live.html');
    this.querySelector('[data-brackets]').href = tatamiUrl('./brackets.html');
    this.querySelector('[data-operator-page]').href = tatamiUrl('./operator.html');
    this.querySelector('[data-rankings]').href = tatamiUrl('./clasament.html');
    this.querySelector('[data-awards]').href = tatamiUrl('./necesar.html');
    this.querySelector('[data-merge-categories]').href = tatamiUrl('./?manage=merges#categories');
    setupThemeToggle(this.querySelector('#theme-toggle'));
  }
}

customElements.define('competition-menu', CompetitionMenu);
