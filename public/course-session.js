import { changeCourseRun, courseRun } from './course-model.js?v=2';

export const courseKey = categoryId => `victorycup-course:${categoryId}`;

export function readCourse(categoryId, storage) {
  const value = JSON.parse(storage.getItem(courseKey(categoryId)));
  return value?.version === 1 && value.categoryId === categoryId ? value : null;
}

function saveCourse(course, storage) {
  storage.setItem(courseKey(course.categoryId), JSON.stringify(course));
  return course;
}

export function newCourse(category) {
  const athletes = [...new Map(category.participants.map(({ id, name, club }) => [id, { id, name, club }])).values()];
  return { version: 1, categoryId: category.id, categoryName: category.fullName, athletes, runs: {} };
}

export function restoreCourse(category, storage) {
  const course = newCourse(category);
  const previous = readCourse(category.id, storage);
  course.runs = Object.fromEntries(course.athletes.filter(({ id }) => previous && Object.hasOwn(previous.runs, id))
    .map(({ id }) => [id, previous.runs[id]]));
  return JSON.stringify(course) === JSON.stringify(previous) ? previous : saveCourse(course, storage);
}

export function updateCourse(categoryId, athleteId, action, storage, now = Date.now()) {
  const course = readCourse(categoryId, storage);
  if (!course?.athletes.some(athlete => athlete.id === athleteId)) throw new Error('Sportivul nu mai apare în lista de start.');
  const run = changeCourseRun(courseRun(course, athleteId), action, now);
  return saveCourse({ ...course, runs: { ...course.runs, [athleteId]: run } }, storage);
}
