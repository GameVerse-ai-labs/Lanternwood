"""Runtime settings, read once from the environment."""
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WEB_DIR = Path(os.environ.get("WEB_DIR", ROOT / "client" / "dist"))
LAYOUT = json.loads((ROOT / "shared" / "layout.json").read_text())

HOST_ENV = os.environ.get("APP_ENV", "")  # preview / production on a host; empty locally
HOSTED = bool(HOST_ENV)
LOCAL_DEV = os.environ.get("LOCAL_DEV") == "1" and not HOSTED
REVIEW_TOKEN = os.environ.get("FEEDBACK_REVIEW_TOKEN", "")
READ_TOKEN = os.environ.get("FEEDBACK_READ_TOKEN", "")
if REVIEW_TOKEN and REVIEW_TOKEN == READ_TOKEN:
    REVIEW_TOKEN = READ_TOKEN = ""  # sharing one value would grant writes to readers
# A header the host itself sets with the visitor's address. Leave empty unless a trusted proxy always overwrites it.
CLIENT_IP_HEADER = os.environ.get("CLIENT_IP_HEADER", "").lower()
SESSION_DAYS = 90
RETENTION_DAYS = int(os.environ.get("FEEDBACK_RETENTION_DAYS", "90"))
