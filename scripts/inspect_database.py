"""Read MySQL metadata. Connection settings arrive through stdin, never argv."""

import argparse
import json
from database import connect

parser = argparse.ArgumentParser()
parser.add_argument('--hidden-json', action='store_true')
args = parser.parse_args()
connection = connect(args.hidden_json)
try:
    with connection.cursor() as cursor:
        cursor.execute('''SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE FROM information_schema.COLUMNS
                          WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME, ORDINAL_POSITION''')
        schemas = {}
        for row in cursor.fetchall():
            schemas.setdefault(row['TABLE_NAME'], []).append((row['COLUMN_NAME'], row['DATA_TYPE']))
        groups = {}
        for table, columns in schemas.items():
            groups.setdefault(tuple(columns), []).append(table)
        for columns, tables in groups.items():
            print(json.dumps({'tables': tables, 'columns': columns}), flush=True)
finally:
    connection.rollback()
    connection.close()
