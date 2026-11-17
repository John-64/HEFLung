"""Legge ``config.env``. Le variabili d'ambiente hanno la precedenza; i percorsi relativi partono dalla radice."""

from __future__ import annotations

import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
CONFIG_FILE = REPO_ROOT / "config.env"


def load_config(path: Path = CONFIG_FILE) -> None:
    """Carica le righe ``CHIAVE=valore`` del file senza sovrascrivere le variabili già impostate."""
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.split("#", 1)[0].strip()
        if not line or "=" not in line:
            continue
        key, value = (part.strip() for part in line.split("=", 1))
        value = value.strip("'\"")
        if value:
            os.environ.setdefault(key, value)


def get(key: str, default: str) -> str:
    return os.environ.get(key) or default


def get_path(key: str, default: Path) -> Path:
    value = os.environ.get(key)
    if not value:
        return default
    path = Path(value).expanduser()
    return (path if path.is_absolute() else REPO_ROOT / path).resolve()


def server_port() -> int:
    return int(get("HEFLUNG_SERVER_PORT", "8009"))


def server_url() -> str:
    return get("HEFLUNG_SERVER_URL", f"http://127.0.0.1:{server_port()}").rstrip("/")


load_config()
