"""Run verification only against the isolated demo started from this directory."""
import json, os, subprocess
from pathlib import Path
if not Path('.runtime/ts.ready').exists():
    raise SystemExit('请先在当前目录运行 npm run demo。')
secrets=json.loads(Path('.runtime/private.json').read_text())
env=dict(os.environ)
env.update(secrets, MYSQL_HOST='127.0.0.1', MYSQL_PORT='13316', IOTDB_USER='root',
           IOTDB_URL='http://127.0.0.1:18080', VERIFY_FRESH='yes', MYSQL_ONLY='')
subprocess.run(['npm','run','verify'],env=env,check=True)
