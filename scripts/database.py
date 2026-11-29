"""MySQL settings and a read-only TLS connection for the local export tools."""

import getpass
import json
import os
from pathlib import Path
import ssl
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / '.tools' / 'python'))


def connect(hidden_json=False):
    import pymysql

    if hidden_json:
        settings = json.loads(getpass.getpass('Connection JSON (hidden): '))
    else:
        settings = {
            'host': os.environ['DB_HOST'],
            'port': int(os.environ.get('DB_PORT', '3306')),
            'user': os.environ['DB_USER'],
            'password': os.environ.get('DB_PASSWORD') or getpass.getpass('Parola MySQL: '),
            'database': os.environ.get('DB_NAME', 'v_iarna'),
            'ssl_ca': os.environ.get('DB_SSL_CA', str(ROOT / 'ca.pem')),
        }
    ca_file = settings.pop('ssl_ca', None)
    context = ssl.create_default_context(cafile=ca_file)
    if ca_file:
        # CloudClusters' MySQL certificate has no public endpoint hostname.
        # VERIFY_CA still requires the certificate to chain to the supplied CA.
        context.check_hostname = False
    connection = pymysql.connect(
        **settings, charset='utf8mb4', connect_timeout=15, read_timeout=60,
        write_timeout=15, ssl=context, cursorclass=pymysql.cursors.DictCursor,
    )
    with connection.cursor() as cursor:
        cursor.execute('SET TRANSACTION READ ONLY')
        cursor.execute('START TRANSACTION WITH CONSISTENT SNAPSHOT')
    return connection
