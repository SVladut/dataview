import { athleteDisplayName } from './model.js?v=16';

const medalNames = { 1: 'Aur', 2: 'Argint', 3: 'Bronz' };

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

  return {
    get key() { return key; },
    get open() { return dialog.open; },
    show() {
      if (!key) return;
      if (!dialog.open) dialog.showModal();
      else for (const animation of dialog.getAnimations({ subtree: true })) animation.currentTime = 0;
    },
    clear() {
      key = null;
      dialog.close();
    },
    render(places, { categoryName, key: nextKey }) {
      if (nextKey === key) return false;
      key = nextKey;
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
      return true;
    },
  };
}
