"""Verify category-only exports with synthetic records, without a database."""

from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from export_data import athlete_id, athlete_names_data, club_payments, export, summary_data


class Cursor:
    def __init__(self, tables, rows):
        self.tables, self.rows, self.queries = tables, rows, []

    def __enter__(self):
        return self

    def __exit__(self, *args):
        pass

    def execute(self, sql, parameters=None):
        self.queries.append(sql)

    def fetchall(self):
        if len(self.queries) == 1:
            return [{'TABLE_NAME': table, 'COLUMN_NAME': column}
                    for table, columns in self.tables.items() for column in columns]
        return self.rows


class Connection:
    def __init__(self, cursor):
        self.result = cursor

    def cursor(self):
        return self.result


INDIVIDUAL = ['id', 'club_sportiv', 'nume', 'varsta', 'kg', 'kyu', 'sex']
TEAM = ['id', 'club_sportiv', 'sex'] + [f'{field}{index}' for field in ('nume', 'varsta', 'kyu') for index in (1, 2, 3)]


def row(category='MKAT1', name='Ștefan Test', team_member=0):
    return dict(category=category, source_id=1, club_sportiv='Club Test', nume=name,
                varsta=10, kg=30, kyu='8 kyu', sex='M', team_member=team_member)


class ExportTests(unittest.TestCase):
    def test_unique_athlete_across_categories_and_team_with_empty_category(self):
        cursor = Cursor({'MKAT1': INDIVIDUAL, 'MKAT2': INDIVIDUAL, 'MKTEAM1': TEAM},
                        [row(), row(), row('MKTEAM1', 'STEFAN   Test', 1), row('MKTEAM1', '', 2)])
        data, skipped = export(Connection(cursor))
        self.assertEqual(len(data['athletes']), 1)
        self.assertEqual(len(data['categories']), 3)
        self.assertEqual(len(data['registrations']), 2)
        self.assertEqual(data['registrations'][1]['team'], 1)
        self.assertEqual(skipped, 1)

    def test_ignores_payment_and_contact_tables(self):
        cursor = Cursor({'FKAT1': INDIVIDUAL, 'plati': ['nume_sportiv', 'suma'],
                         'organizator_cluburi_invitate': ['email', 'telefon']}, [row('FKAT1')])
        data, _ = export(Connection(cursor))
        self.assertEqual([category['id'] for category in data['categories']], ['FKAT1'])
        self.assertNotIn('plati', cursor.queries[1])
        self.assertNotIn('organizator_cluburi_invitate', cursor.queries[1])

    def test_unknown_schema_fails_before_reading_participants(self):
        cursor = Cursor({'MKAT1': ['id', 'nume']}, [])
        with self.assertRaisesRegex(ValueError, 'Schemă'):
            export(Connection(cursor))
        self.assertEqual(len(cursor.queries), 1)

    def test_weight_does_not_change_identity_but_club_does(self):
        first, second = row(), row()
        second['kg'] = 31
        self.assertEqual(athlete_id(first), athlete_id(second))
        second['club_sportiv'] = 'Alt club'
        self.assertNotEqual(athlete_id(first), athlete_id(second))

    def test_public_summary_has_real_counts_and_no_personal_data(self):
        cursor = Cursor({'MKAT1': INDIVIDUAL, 'MKAT2': INDIVIDUAL, 'MKTEAM1': TEAM},
                        [row(), row('MKTEAM1', team_member=1)])
        data, _ = export(Connection(cursor))
        summary = summary_data(data)
        self.assertFalse(summary['detailsPublished'])
        self.assertEqual(summary['totals'], {'athleteCount': 1, 'registrationCount': 2})
        self.assertEqual(summary['athletes'], [])
        self.assertEqual(summary['registrations'], [])
        self.assertEqual([category['athleteCount'] for category in summary['categories']], [1, 0, 1])
        self.assertEqual(summary['categories'][2]['teamCount'], 1)
        import json
        payload = json.dumps(summary)
        for private_value in ('Club Test', 'Stefan', '8 kyu', 'athleteId', data['athletes'][0]['id']):
            self.assertNotIn(private_value, payload)

    def test_name_list_exposes_only_names_and_category_membership(self):
        cursor = Cursor({'MKAT1': INDIVIDUAL, 'MKTEAM1': TEAM}, [row(), row('MKTEAM1', team_member=1)])
        data, _ = export(Connection(cursor))
        public = athlete_names_data(data)
        self.assertTrue(public['detailsPublished'])
        self.assertEqual(len(public['athletes']), 1)
        self.assertEqual(public['athletes'][0]['name'], 'Ștefan Test')
        self.assertEqual(set(public['athletes'][0]), {'id', 'name'})
        self.assertEqual(len(public['registrations']), 2)
        for entry in public['registrations']:
            self.assertEqual(set(entry), {'athleteId', 'categoryId'})
            self.assertEqual(entry['athleteId'], public['athletes'][0]['id'])
        self.assertNotEqual(public['athletes'][0]['id'], data['athletes'][0]['id'])

    def test_club_statistics_exports_clubs_and_preserves_team_membership_without_demographics(self):
        cursor = Cursor({'MKAT1': INDIVIDUAL, 'MKTEAM1': TEAM}, [row(), row('MKTEAM1', team_member=1)])
        data, _ = export(Connection(cursor))
        public = athlete_names_data(data, include_clubs=True, include_teams=True)
        self.assertEqual(set(public['athletes'][0]), {'id', 'name', 'club'})
        team_entry = next(entry for entry in public['registrations'] if entry['categoryId'] == 'MKTEAM1')
        self.assertEqual(set(team_entry), {'athleteId', 'categoryId', 'team'})
        self.assertEqual(team_entry['team'], 1)
        self.assertEqual(public['athletes'][0]['club'], 'Club Test')

    def test_payment_aggregation_uses_minor_units_and_merges_club_spelling_variants(self):
        class PaymentCursor(Cursor):
            def fetchall(self):
                return self.rows
        cursor = PaymentCursor({}, [dict(nume_club='Club Brașov', amount='100.25', entries=1, kind='individual'),
                                    dict(nume_club='CLUB BRASOV', amount='50', entries=1, kind='team')])
        billing = club_payments(Connection(cursor))
        self.assertEqual(billing['currency'], 'RON')
        self.assertEqual(len(billing['clubs']), 1)
        self.assertEqual(billing['clubs'][0]['totalMinor'], 15025)
        self.assertEqual(set(billing['clubs'][0]), {'name', 'individualMinor', 'teamMinor', 'totalMinor'})


if __name__ == '__main__':
    unittest.main()
