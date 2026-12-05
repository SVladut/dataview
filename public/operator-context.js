import { tatami, tatamiUrl } from './display.js?v=1';
import { isCourseCategory } from './operator-model.js?v=1';

export const operatorMode = () => {
  const params = new URLSearchParams(location.search);
  return params.get('operator') === '1' && params.get('view') !== 'public' && /^[123]$/.test(tatami);
};

export function workflowUrl(path) {
  const url = tatamiUrl(path);
  if (operatorMode()) url.searchParams.set('operator', '1');
  return url;
}

export function operatorCategoryUrl(id, tatami, review = false) {
  const url = new URL(isCourseCategory(id) ? './traseu.html' : './bracket.html', location.href);
  url.search = new URLSearchParams({ category: id, tatami, operator: '1' });
  if (review) url.searchParams.set('review', '1');
  return url;
}

export function operatorQueueUrl(tatami, advance = false) {
  const url = new URL('./operator.html', location.href);
  url.searchParams.set('tatami', tatami);
  if (advance) url.searchParams.set('continue', '1');
  return url;
}
