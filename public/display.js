const params = new URLSearchParams(location.search);
export const tatami = /^[a-z0-9-]{1,32}$/.test(params.get('tatami') ?? '') ? params.get('tatami') : '1';
const presenceKey = `victorycup-display-window:${tatami}`;

export const matchSelection = score => ({
  category: score.categoryId, draw: score.drawId, match: score.matchId, epoch: score.epoch,
});
export const courseSelection = (category, athlete) => ({ category, athlete });

export function tatamiUrl(path) {
  const url = new URL(path, location.href);
  if (tatami !== '1') url.searchParams.set('tatami', tatami);
  return url;
}

export function displayUrl() {
  const url = tatamiUrl('./score.html');
  url.searchParams.set('view', 'public');
  return url;
}

export function trackDisplayWindow() {
  const id = crypto.randomUUID();
  const mark = () => {
    try { localStorage.setItem(presenceKey, JSON.stringify({ id, lastSeen: Date.now() })); } catch {}
  };
  mark();
  setInterval(mark, 2000);
  window.addEventListener('pagehide', () => {
    try {
      if (JSON.parse(localStorage.getItem(presenceKey))?.id === id) localStorage.removeItem(presenceKey);
    } catch {}
  });
}

export function openDisplayWindow(force = false) {
  if (!force) {
    try {
      const presence = JSON.parse(localStorage.getItem(presenceKey));
      // Calling window.open again can take an existing HDMI window out of fullscreen.
      if (presence && Date.now() - presence.lastSeen < 10000) return true;
    } catch {}
  }
  const url = displayUrl();
  const popup = window.open('', `victorycup-public-${tatami}`, 'popup,width=1280,height=720');
  if (!popup) return false;
  try { if (popup.location.href !== url.href) popup.location.replace(url.href); }
  catch { popup.location = url.href; }
  return true;
}
