"""Export only VictoryCup category entries. Never changes the source database."""

import argparse
from datetime import datetime, timezone
from decimal import Decimal
import hashlib
import json
import os
import re
import unicodedata

from database import ROOT, connect

CATEGORY = re.compile(r'^[MF](?:KAT(?:OPEN)?|KU(?:OPEN)?|MM|T|KTEAM)\d+$')


def text(value):
    return ' '.join(str(value or '').split())


def normalized(value):
    return ''.join(char for char in unicodedata.normalize('NFD', text(value).casefold())
                   if unicodedata.category(char) != 'Mn')


def athlete_id(row):
    # Table-local IDs cannot identify an athlete across multiple categories.
    identity = [normalized(row[key]) for key in ('nume', 'club_sportiv', 'varsta', 'sex')]
    return hashlib.sha256(json.dumps(identity, ensure_ascii=False).encode('utf-8')).hexdigest()[:24]


def export(connection):
    with connection.cursor() as cursor:
        cursor.execute('''SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS
                          WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME, ORDINAL_POSITION''')
        schemas = {}
        for row in cursor.fetchall():
            schemas.setdefault(row['TABLE_NAME'], set()).add(row['COLUMN_NAME'])
        tables = sorted(table for table in schemas if CATEGORY.fullmatch(table))
        if not tables:
            raise ValueError('Nu au fost găsite tabelele categoriilor. Exportul anterior a fost păstrat.')

        categories = []
        selects, parameters = [], []
        for table in tables:
            team = 'KTEAM' in table
            expected = ({'id', 'club_sportiv', 'sex'} |
                        ({f'{field}{index}' for field in ('nume', 'varsta', 'kyu') for index in (1, 2, 3)}
                         if team else {'nume', 'varsta', 'kg', 'kyu'}))
            if not expected.issubset(schemas[table]):
                raise ValueError(f'Schemă neașteptată pentru {table}. Exportul anterior a fost păstrat.')
            category = {'id': table, 'name': table, 'kind': 'team' if team else 'individual'}
            if 'KAT' in table or team:
                category['discipline'] = 'Kata pe echipe' if team else 'Kata'
            elif 'KU' in table:
                category['discipline'] = 'Kumite'
            categories.append(category)
            # Identifiers are restricted by CATEGORY. Values remain parameters.
            if team:
                for index in (1, 2, 3):
                    selects.append(f'''SELECT %s AS category, id AS source_id, club_sportiv,
                        nume{index} AS nume, varsta{index} AS varsta, NULL AS kg,
                        kyu{index} AS kyu, sex, {index} AS team_member FROM `{table}`''')
                    parameters.append(table)
            else:
                selects.append(f'''SELECT %s AS category, id AS source_id, club_sportiv,
                    nume, varsta, kg, kyu, sex, 0 AS team_member FROM `{table}`''')
                parameters.append(table)
        cursor.execute(' UNION ALL '.join(selects), parameters)
        rows = cursor.fetchall()

    athletes, registrations, seen, team_ids = {}, [], set(), {}
    empty_team_members = 0
    for row in rows:
        if not text(row['nume']):
            if row['team_member']:
                empty_team_members += 1
                continue
            raise ValueError(f"Sportiv fără nume în {row['category']}. Exportul anterior a fost păstrat.")
        identity = athlete_id(row)
        athletes.setdefault(identity, {'id': identity, 'name': text(row['nume']), 'club': text(row['club_sportiv'])})
        team_id = f"{row['category']}:{row['source_id']}" if row['team_member'] else None
        entry_key = (identity, row['category'], team_id)
        if entry_key in seen:
            continue
        seen.add(entry_key)
        entry = {
            'athleteId': identity, 'categoryId': row['category'],
            'age': row['varsta'], 'weight': row['kg'], 'rank': text(row['kyu']), 'gender': text(row['sex']),
        }
        if team_id:
            category_teams = team_ids.setdefault(row['category'], {})
            category_teams.setdefault(team_id, len(category_teams) + 1)
            entry['team'] = category_teams[team_id]
        registrations.append(entry)

    return {
        'competition': 'VictoryCup — Ediția de iarnă',
        'updatedAt': datetime.now(timezone.utc).isoformat(timespec='seconds'),
        'detailsPublished': True,
        'athletes': list(athletes.values()), 'categories': categories, 'registrations': registrations,
    }, empty_team_members


def summary_data(data):
    """Keep only counts and category codes; never publish participant identities."""
    categories = []
    for category in data['categories']:
        entries = [entry for entry in data['registrations'] if entry['categoryId'] == category['id']]
        categories.append({
            **category,
            'athleteCount': len({entry['athleteId'] for entry in entries}),
            'registrationCount': len(entries),
            'teamCount': len({entry['team'] for entry in entries if 'team' in entry}),
        })
    return {
        'competition': data['competition'], 'updatedAt': data['updatedAt'],
        'detailsPublished': False,
        'totals': {'athleteCount': len(data['athletes']), 'registrationCount': len(data['registrations'])},
        'athletes': [], 'registrations': [], 'categories': categories,
    }


def athlete_names_data(data, include_clubs=False, include_teams=False):
    """Publish only athlete names and their categories, with fresh local IDs."""
    public_ids = {athlete['id']: f'sportiv-{index}' for index, athlete in enumerate(data['athletes'], 1)}
    entries = {(entry['athleteId'], entry['categoryId'], entry.get('team') if include_teams else None) for entry in data['registrations']}
    return {
        'competition': data['competition'], 'updatedAt': data['updatedAt'],
        'detailsPublished': True,
        'athletes': [{'id': public_ids[athlete['id']], 'name': athlete['name'],
                      **({'club': athlete.get('club', '')} if include_clubs else {})} for athlete in data['athletes']],
        'categories': data['categories'],
        'registrations': [{'athleteId': public_ids[athlete_id], 'categoryId': category_id,
                           **({'team': team} if team is not None else {})}
                          for athlete_id, category_id, team in sorted(entries, key=lambda entry: (entry[0], entry[1], entry[2] or 0))],
    }


def club_payments(connection, currency='RON'):
    """Read only club totals; never export individual fees or payment statuses."""
    with connection.cursor() as cursor:
        cursor.execute('''SELECT nume_club, SUM(suma) AS amount, COUNT(*) AS entries, 'individual' AS kind
                          FROM plati GROUP BY nume_club
                          UNION ALL
                          SELECT nume_club, SUM(suma) AS amount, COUNT(*) AS entries, 'team' AS kind
                          FROM plati_echipe GROUP BY nume_club''')
        rows = cursor.fetchall()
    clubs = {}
    for row in rows:
        name = text(row['nume_club'])
        key = normalized(name)
        minor = Decimal(str(row['amount'] or 0)) * 100
        if not minor.is_finite() or minor != minor.to_integral_value():
            raise ValueError('Sumă invalidă în plățile cluburilor.')
        club = clubs.setdefault(key, {'name': name, 'individualMinor': 0, 'teamMinor': 0})
        club['individualMinor' if row['kind'] == 'individual' else 'teamMinor'] += int(minor)
    for club in clubs.values():
        club['totalMinor'] = club['individualMinor'] + club['teamMinor']
    return {'source': 'database', 'currency': currency,
            'clubs': sorted(clubs.values(), key=lambda club: normalized(club['name']))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--hidden-json', action='store_true', help=argparse.SUPPRESS)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--summary-only', action='store_true', help='Exportă exclusiv totaluri și numere pe categorii, fără date personale.')
    mode.add_argument('--athlete-names-only', action='store_true', help='Publică doar numele sportivilor și categoriile lor, fără alte date personale.')
    parser.add_argument('--club-statistics', action='store_true', help='Include cluburile și totalurile de plată agregate pe club.')
    args = parser.parse_args()
    if args.club_statistics and not args.athlete_names_only:
        parser.error('--club-statistics se folosește cu --athlete-names-only.')
    connection = connect(args.hidden_json)
    try:
        data, skipped = export(connection)
        billing = club_payments(connection, os.environ.get('BILLING_CURRENCY', 'RON')) if args.club_statistics else None
    finally:
        connection.rollback()
        connection.close()
    athlete_count = len(data['athletes'])
    registration_count = len(data['registrations'])
    populated = len({entry['categoryId'] for entry in data['registrations']})
    if args.summary_only:
        data = summary_data(data)
    elif args.athlete_names_only:
        data = athlete_names_data(data, include_clubs=args.club_statistics, include_teams=args.club_statistics)
    if billing is not None:
        data['billing'] = billing
    output = ROOT / 'tests' / 'fixtures' / 'registrations.json'
    temporary = output.with_suffix('.tmp')
    temporary.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    temporary.replace(output)
    print(f"Export: {athlete_count} sportivi, {len(data['categories'])} categorii, "
          f"{populated} categorii cu sportivi, {registration_count} participări.")
    if args.summary_only:
        print('Fișierul public conține doar statistici, fără date personale sau identificatori de sportivi.')
    elif args.club_statistics:
        print('Export public: nume, cluburi, categorii și totaluri agregate de plată pe club.')
    elif args.athlete_names_only:
        print('Fișierul public conține doar numele sportivilor și categoriile, fără cluburi, vârste, greutăți, grade, sex sau gruparea pe echipe.')
    if skipped:
        print(f'{skipped} poziții goale din echipe au fost omise.')


if __name__ == '__main__':
    main()
