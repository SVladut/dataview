import { athleteDisplayName } from './model.js?v=16';
import { archivePodium } from './diploma-archive.js?v=1';

const medalNames = { 1: 'Aur', 2: 'Argint', 3: 'Bronz' };
export const presentPodiumKey = 'victorycup-present-podium';

function element(tag, className, content) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = content;
  return node;
}

export function createPodium() {
  const dialog = document.querySelector('#podium');
  const list = document.querySelector('#podium-places');
  const title = document.querySelector('#podium-category');
  const template = document.querySelector('#podium-medal');
  let key = null;
  let result;

  function exportDiplomas() {
    archivePodium(result).catch(error => console.warn('Salvarea automată a diplomelor a eșuat.', error));
  }

  return {
    get key() { return key; },
    get open() { return dialog.open; },
    show() {
      if (!key) return;
      if (!dialog.open) dialog.showModal();
      else for (const animation of dialog.getAnimations({ subtree: true })) animation.currentTime = 0;
      exportDiplomas();
    },
    clear() {
      key = null;
      result = undefined;
      dialog.close();
    },
    render(places, { categoryName, categoryId, finishedAt, key: nextKey }) {
      if (nextKey === key) return false;
      key = nextKey;
      result = { categoryName, categoryId, finishedAt, key, places };
      title.textContent = categoryName;
      list.replaceChildren(...places.map(({ place, entrant, detail }) => {
        const item = document.createElement('li');
        item.className = 'podium-place';
        item.dataset.place = place;
        const card = document.createElement('div');
        card.className = 'podium-card';
        const medal = template.content.cloneNode(true);
        medal.querySelector('text').textContent = place;
        card.append(medal, element('strong', 'podium-name', athleteDisplayName(entrant.name)));
        if (entrant.club && !entrant.members?.length) card.append(element('p', 'podium-club', entrant.club));
        if (entrant.members?.length) card.append(element('p', 'podium-members', entrant.members.map(athleteDisplayName).join(' · ')));
        if (detail) card.append(element('p', 'podium-time', detail));
        item.append(card, element('div', 'podium-step', medalNames[place]));
        return item;
      }));
      if (dialog.open) exportDiplomas();
      return true;
    },
  };
}

export function sendPodium(key) {
  localStorage.setItem(presentPodiumKey, key);
  localStorage.removeItem(presentPodiumKey);
}
