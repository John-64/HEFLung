"""Configurazione dei test: usa gli artefatti in ``processed/03_encrypted_inference/app_artifacts`` (o ``HEFLUNG_MODEL_DIR``) e li salta se mancano."""

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from heflung.artifacts import default_artifacts_dir, load_artifacts  # noqa: E402
from heflung.config import load_config  # noqa: E402
from heflung.features import FeatureSpace  # noqa: E402
from heflung.model import PlainModel  # noqa: E402


def _artifacts_dir() -> Path:
    load_config()
    path = default_artifacts_dir()
    if not (path / "manifest.json").is_file():
        pytest.skip(f"artefatti del modello non trovati in {path}")
    return path


def pytest_addoption(parser):
    parser.addoption("--slow", action="store_true", help="Esegue anche i test cifrati con il modello completo (~2 min)")


def pytest_collection_modifyitems(config, items):
    if config.getoption("--slow"):
        return
    skip = pytest.mark.skip(reason="test lento: usare --slow")
    for item in items:
        if "slow" in item.keywords:
            item.add_marker(skip)


@pytest.fixture(scope="session")
def artifacts():
    return load_artifacts(_artifacts_dir())


@pytest.fixture(scope="session")
def space(artifacts):
    return FeatureSpace(artifacts)


@pytest.fixture(scope="session")
def model(artifacts):
    return PlainModel(artifacts.weights, artifacts.biases)
