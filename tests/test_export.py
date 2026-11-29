"""Verify category-only exports with synthetic records, without a database."""

from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from export_data import athlete_id, export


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


if __name__ == '__main__':
    unittest.main()
