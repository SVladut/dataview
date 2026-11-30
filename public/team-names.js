import { searchKey } from './model.js?v=16';

const compareTeamId = new Intl.Collator('ro', { numeric: true }).compare;

export function nameTeams(teams) {
  const clubs = new Map();
  const named = new Map();
  for (const team of [...teams].sort((a, b) => compareTeamId(a.id, b.id))) {
    const labels = new Map();
    for (const label of team.club.split(' · ')) {
      const normalized = searchKey(label).replace(/\s+/g, ' ');
      if (normalized && !labels.has(normalized)) labels.set(normalized, label.trim());
    }
    const key = JSON.stringify([...labels.keys()].sort());
    if (!clubs.has(key)) clubs.set(key, { label: [...labels.values()].join(' · ') || 'Club neprecizat', count: 0 });
    const club = clubs.get(key);
    club.count += 1;
    named.set(team.id, `${club.label} ${club.count}`);
  }
  return named;
}

export function groupTeams(participants) {
  const groups = new Map();
  for (const athlete of participants) {
    const id = athlete.team == null ? null : String(athlete.team);
    if (!groups.has(id)) groups.set(id, new Map());
    groups.get(id).set(athlete.id, athlete);
  }
  const teams = [...groups].filter(([id]) => id !== null).map(([id, roster]) => {
    const members = [...roster.values()];
    const club = [...new Set(members.map(member => member.club).filter(Boolean))].join(' · ');
    return { id, club, members };
  });
  const names = nameTeams(teams);
  const result = teams.map(team => ({ ...team, name: names.get(team.id) }));
  if (groups.has(null)) {
    result.push({ id: null, name: 'Echipă neprecizată', members: [...groups.get(null).values()] });
  }
  return result;
}
