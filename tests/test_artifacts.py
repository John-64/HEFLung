"""Completezza e coerenza degli artefatti."""

import json
import shutil

import pytest

from heflung.artifacts import ArtifactError, load_artifacts


def test_dimensioni_coerenti(artifacts):
    cfg = artifacts.model_config
    assert artifacts.weights[0].shape[1] == len(cfg["features"])
    assert [W.shape[0] for W in artifacts.weights[:-1]] == cfg["hidden"]
    assert artifacts.weights[-1].shape[0] == len(cfg["targets"])


def test_state_idx(artifacts):
    assert artifacts.state_idx == [artifacts.features.index(v) for v in artifacts.state]


def test_file_mancante(artifacts, tmp_path):
    copy = tmp_path / "a"
    shutil.copytree(artifacts.root, copy)
    (copy / "schema.json").unlink()
    with pytest.raises(ArtifactError, match="schema.json"):
        load_artifacts(copy)


def test_state_idx_errato(artifacts, tmp_path):
    copy = tmp_path / "a"
    shutil.copytree(artifacts.root, copy)
    cfg = json.loads((copy / "model_config.json").read_text())
    cfg["state_idx"] = list(reversed(cfg["state_idx"]))
    (copy / "model_config.json").write_text(json.dumps(cfg))
    with pytest.raises(ArtifactError, match="state_idx"):
        load_artifacts(copy)
