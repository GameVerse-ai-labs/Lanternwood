"""Proves the test suite refuses any database that is not a disposable local one."""
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend.app.testdb import check  # noqa: E402

BAD = ["", "postgres://a:b@db.example.com/app_test", "postgres://a:b@127.0.0.1/lanternwood",
       "postgres://a:b@127.0.0.1/app_test?host=db.example.com", "postgres://a:b@localhost/app_test",
       "postgres://a:b@127.0.0.1,db.example.com/app_test", "mysql://a:b@127.0.0.1/app_test"]
for url in BAD:
    try:
        check(url)
    except ValueError:
        continue
    sys.exit(f"The guard accepted an unsafe URL: {url!r}")
check("postgres://a:b@127.0.0.1:5432/app_test")
run = subprocess.run([sys.executable, "-m", "pytest", "-q", "--co", "backend/tests"], cwd=ROOT, capture_output=True,
                     env={**os.environ, "TEST_DATABASE_URL": BAD[2]})
if run.returncode == 0:
    sys.exit("pytest started against the development database")
print("Database guard: unsafe targets are refused")
