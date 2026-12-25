import json
import os

from .config import HOST_ENV, LAYOUT, WEB_DIR


def info() -> dict:
    try:
        built = json.loads((WEB_DIR / "build-info.json").read_text())
    except (OSError, ValueError):
        built = {"version": "0.0.0", "revision": "unbuilt", "dirty": False, "builtAt": None}
    return {
        **built,
        "revision": os.environ.get("GIT_SHA") or os.environ.get("RENDER_GIT_COMMIT") or built["revision"],
        "environment": HOST_ENV or "local",
        "deploymentId": os.environ.get("DEPLOYMENT_ID"),
        "protocol": LAYOUT["protocol"],
    }


def label() -> str:
    i = info()
    return f"{i['version']}+{i['revision'][:9]}{'*' if i.get('dirty') else ''}"
