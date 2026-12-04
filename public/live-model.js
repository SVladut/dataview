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

export function liveMats(schedule, results, now) {
  const completed = new Map(results.map(row => [row.categoryId, row.completedAt]));
  const today = localDay.format(now);
  const activeToday = schedule.categories.some(c => completed.has(c.categoryId) && localDay.format(completed.get(c.categoryId)) === today);
  const lunch = seconds(schedule.lunchStart);
  const resume = seconds(schedule.lunchEnd);
  // Compare scheduled work on a clock that stops during lunch.
  const work = time => time - Math.max(0, Math.min(time, resume) - lunch);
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
    if (finished || (activeToday && total)) {
      const minutes = Math.round(Math.abs(eta - planned) / 60);
      pace = !minutes ? 'La timp' : minutes + (eta > planned ? ' min întârziere' : ' min avans');
    }
    return { number: index + 1, categories, total, done: done.length, percent: total ? Math.floor(done.length * 100 / total) : 0,
      planned, eta, finished, status, pace };
  });
}
