const trigger = document.querySelector('#open-game-stats');
const preview = trigger.querySelector('svg');
const dialog = document.querySelector('#game-stats');
const title = document.querySelector('#game-stats-title');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const tatami = preview.cloneNode(true);
tatami.classList.replace('tatami-art', 'game-stats-tatami');
// Ambele viewBox-uri au centrul (300, 190), punctul de ancorare al zoomului.
tatami.setAttribute('viewBox', '45 48 510 284');
for (const [classes, corners] of [
  ['game-stats-edge-aka', 'M300 58 60 178 300 298'],
  ['game-stats-edge-ao', 'M300 58 540 178 300 298'],
  ['game-stats-edge-orbit game-stats-edge-ao', 'M300 58 540 178 300 298 60 178 Z'],
  ['game-stats-edge-orbit game-stats-edge-aka', 'M300 298 60 178 300 58 540 178 Z'],
]) {
  const edge = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  edge.setAttribute('class', `game-stats-edge ${classes}`);
  edge.setAttribute('d', corners);
  edge.setAttribute('pathLength', '1');
  tatami.append(edge);
}
dialog.querySelector('.game-stats-stage').append(tatami);

function artPosition(svg) {
  const box = svg.getBoundingClientRect();
  const viewBox = svg.viewBox.baseVal;
  return {
    x: box.left + box.width / 2,
    y: box.top + box.height / 2,
    scale: Math.min(box.width / viewBox.width, box.height / viewBox.height),
  };
}

function openGameStats(intro = false) {
  if (dialog.open) return;
  const from = !intro && !motion.matches ? artPosition(preview) : null;
  dialog.classList.toggle('is-intro', intro);
  dialog.showModal();
  if (!from) return;

  const to = artPosition(tatami);
  tatami.animate([
    { transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.scale / to.scale})` },
    { transform: 'none' },
  ], { duration: 740, easing: 'cubic-bezier(.18,.77,.22,1)' });
  title.animate([
    { opacity: 0, transform: 'translateY(18px)' },
    { opacity: 1, transform: 'translateY(0)' },
  ], { delay: 380, duration: 360, easing: 'ease-out', fill: 'backwards' });
}

async function dismissGameStats() {
  if (!dialog.open || dialog.classList.contains('is-leaving')) return;
  if (!motion.matches) {
    dialog.classList.add('is-leaving');
    await dialog.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 240,
      easing: 'ease-out',
      fill: 'forwards',
    }).finished;
  }
  dialog.close();
}

trigger.addEventListener('click', () => openGameStats());
dialog.addEventListener('click', dismissGameStats);
dialog.addEventListener('keydown', event => {
  if (event.repeat || event.isComposing) return;
  event.preventDefault();
  event.stopPropagation();
  dismissGameStats();
});
dialog.addEventListener('cancel', event => {
  event.preventDefault();
  dismissGameStats();
});

dialog.addEventListener('close', () => {
  if (dialog.open) return;
  dialog.classList.remove('is-leaving');
  for (const animation of dialog.getAnimations({ subtree: true })) animation.cancel();
});

if (!location.search && !location.hash) openGameStats(true);
document.documentElement.classList.remove('game-stats-loading');
