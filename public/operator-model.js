import { isOpenKataCategory } from './open-kata-model.js?v=1';

const finished = new Set(['awaiting-print', 'printed']);

export const isCourseCategory = id => /^[MF]T\d+[A-Z]*$/.test(id);

export function operatorQueue(categories, progress, tatami) {
  const mat = { '1': 'A', '2': 'B', '3': 'C' }[tatami];
  const statuses = new Map(progress.map(({ categoryId, status }) => [categoryId, status]));
  return categories.filter(category => category.tatami === mat).map(category => {
    const status = statuses.get(category.categoryId) ??
      (category.participantCount === 1 && !isCourseCategory(category.categoryId) && !isOpenKataCategory(category.categoryId) ? 'no-matches' : 'scheduled');
    return { ...category, status, actionable: !finished.has(status) && status !== 'no-matches' };
  });
}

export function podiumReleased(review, audience, presentation) {
  return !review || (review === 'confirmed' && (!audience || presentation));
}
