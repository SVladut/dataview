const zone = 'Europe/Bucharest';
const localTime = new Intl.DateTimeFormat('ro-RO', {
  timeZone: zone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const localDay = new Intl.DateTimeFormat('ro-RO', { timeZone: zone, dateStyle: 'short' });

export const clockTime = instant => localTime.format(instant);
const seconds = label => {
  const [hours, minutes, secs = 0] = label.split(':').map(Number);
  return hours * 3600 + minutes * 60 + secs;
};
export function timeLabel(value) {
  if (value == null) return '—';
  const minutes = Math.floor(value / 60);
  const days = Math.floor(minutes / 1440);
  return [Math.floor(minutes / 60) % 24, minutes % 60].map(n => String(n).padStart(2, '0')).join(':')
    + (days ? ' (+' + days + ' zi)' : '');
}

function durationLabel(minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours && hours + ' h', (rest || !hours) && rest + ' min'].filter(Boolean).join(' ');
}

function paceLabel(eta, planned) {
  const minutes = Math.round(Math.abs(eta - planned) / 60);
  return minutes ? durationLabel(minutes) + (eta > planned ? ' întârziere' : ' avans') : 'La timp';
}

function workTime(time, lunch, resume) {
  return time - Math.max(0, Math.min(time, resume) - lunch);
}

export function liveMats(schedule, results, now) {
  const completed = new Map(results.map(row => [row.categoryId, row.completedAt]));
  const today = localDay.format(now);
  const activeToday = schedule.categories.some(c => completed.has(c.categoryId) && localDay.format(completed.get(c.categoryId)) === today);
  const lunch = seconds(schedule.lunchStart);
  const resume = seconds(schedule.lunchEnd);
  // Compare scheduled work on a clock that stops during lunch.
  const work = time => workTime(time, lunch, resume);
  const current = seconds(clockTime(now));

  return ['A', 'B', 'C'].map((letter, index) => {
    const categories = schedule.categories.filter(c => c.tatami === letter)
      .map(c => ({ ...c, completedAt: completed.get(c.categoryId) }));
    const done = categories.filter(c => c.completedAt != null);
    const total = categories.length;
    const planned = total ? seconds(categories.at(-1).end) : null;
    const latest = done.length ? Math.max(...done.map(c => c.completedAt)) : null;
    const finished = total > 0 && done.length === total;
    let eta = planned;
    let status = total ? 'În așteptarea rezultatelor' : 'Fără program';
    let pace = '';
    if (finished) {
      eta = seconds(clockTime(latest));
      status = 'Finalizat';
    } else if (activeToday && total) {
      let credited = 0;
      let nextSlot = null;
      const start = work(seconds(categories[0].start));
      let previous = start;
      for (const c of categories) {
        const end = work(seconds(c.end));
        const slot = end - previous;
        if (c.completedAt != null) credited += slot;
        else if (nextSlot === null) nextSlot = slot;
        previous = end;
      }
      // Credit whole completed slots even when results arrive out of schedule order.
      // While waiting for the next result, allow its planned duration before adding delay.
      const lastResult = latest != null && localDay.format(latest) === today ? work(seconds(clockTime(latest))) : start;
      const offset = Math.max(lastResult - start - credited, work(current) - start - credited - nextSlot);
      const projected = Math.max(work(current), work(planned) + offset);
      eta = projected > lunch || (projected === lunch && current >= lunch) ? projected + resume - lunch : projected;
      eta = Math.max(eta, current);
      status = current < seconds(categories[0].start) && !done.length ? 'În program'
        : current >= lunch && current < resume ? 'Pauză de masă' : 'În desfășurare';
    }
    if (finished || (activeToday && total)) pace = paceLabel(eta, planned);
    return { number: index + 1, categories, total, done: done.length, percent: total ? Math.floor(done.length * 100 / total) : 0,
      planned, eta, finished, status, pace };
  });
}

function redistributionFinish(mats, earliest, lunch, resume) {
  const work = time => workTime(time, lunch, resume);
  const lanes = mats.map(mat => {
    let previousEnd = null;
    const remaining = [];
    for (const category of mat.categories) {
      const start = seconds(category.start);
      const end = seconds(category.end);
      const gap = previousEnd == null ? 0 : Math.max(0, work(start) - work(previousEnd));
      if (category.completedAt == null) remaining.push({ duration: end - start, gap });
      previousEnd = end;
    }
    return { finish: mat.eta, remaining, received: false };
  });

  for (;;) {
    const latest = Math.max(...lanes.map(lane => lane.finish));
    let best;
    for (const source of lanes) {
      // Keep the first unfinished category on its surface. Take later categories from the end of the queue.
      if (source.finish !== latest || source.received || source.remaining.length < 2) continue;
      const { duration, gap } = source.remaining.at(-1);
      const shorter = work(source.finish) - duration - gap;
      const sourceEnd = Math.max(earliest, shorter > lunch ? shorter + resume - lunch : shorter);
      if (sourceEnd >= latest) continue;
      for (const target of lanes) {
        if (target === source) continue;
        const available = Math.max(earliest, target.finish + gap);
        const start = available < resume && (available >= lunch || available + duration > lunch) ? resume : available;
        const targetEnd = start + duration;
        if (targetEnd >= latest) continue;
        const pairEnd = Math.max(sourceEnd, targetEnd);
        if (!best || pairEnd < best.pairEnd || (pairEnd === best.pairEnd && targetEnd < best.targetEnd)) {
          best = { source, target, sourceEnd, targetEnd, pairEnd };
        }
      }
    }
    if (!best) return latest;
    best.source.remaining.pop();
    best.source.finish = best.sourceEnd;
    best.target.finish = best.targetEnd;
    best.target.received = true;
  }
}

export function liveOverview(schedule, views, now) {
  const mats = views.filter(mat => mat.total);
  if (!mats.length) return null;
  const planned = Math.max(...mats.map(mat => mat.planned));
  const eta = Math.max(...mats.map(mat => mat.eta));
  const finished = mats.every(mat => mat.finished);
  const today = localDay.format(now);
  const activeToday = mats.some(mat => mat.categories.some(category =>
    category.completedAt != null && localDay.format(category.completedAt) === today));
  const earliest = activeToday ? seconds(clockTime(now)) : Math.min(...schedule.categories.map(category => seconds(category.start)));
  const redistributed = finished || mats.length < 2 ? eta
    : redistributionFinish(mats, earliest, seconds(schedule.lunchStart), seconds(schedule.lunchEnd));
  const savedMinutes = Math.round((eta - redistributed) / 60);
  const measured = finished || activeToday;
  const pace = measured ? paceLabel(eta, planned) : 'Estimare după program';

  return { planned, eta, finished, pace, paceTone: measured ? (eta - planned >= 30 ? 'late' : 'ok') : '',
    redistributed: savedMinutes ? redistributed : null,
    saving: savedMinutes ? durationLabel(savedMinutes) + ' mai devreme' : '' };
}
