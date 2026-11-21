"""Completezza e coerenza degli artefatti."""

import json
import shutil

import pytest

from heflung.artifacts import ArtifactError, load_architecture, load_artifacts, load_results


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


def test_architettura_senza_pesi(artifacts, tmp_path):
    """Il server legge solo i due JSON di configurazione: weights.npz non serve."""
    for name in ("model_config.json", "inference_config.json"):
        shutil.copy(artifacts.root / name, tmp_path / name)
    arch = load_architecture(tmp_path)
    assert list(arch.widths) == [len(artifacts.features), *artifacts.model_config["hidden"], len(artifacts.targets)]
    assert arch.n_params == artifacts.n_params


def test_risultati_nelle_sottocartelle(tmp_path):
    (tmp_path / "02_secure_aggregation").mkdir()
    (tmp_path / "03_encrypted_inference").mkdir()
    (tmp_path / "02_secure_aggregation" / "test_results.csv").write_text(",rmse\npersistenza,1.0\n")
    (tmp_path / "02_secure_aggregation" / "client_partition.csv").write_text("subject_id,client\n1,0\n2,0\n3,1\n")
    (tmp_path / "03_encrypted_inference" / "inference_summary.csv").write_text(",valore\ntransizioni,50\n")
    res = load_results(tmp_path)
    assert {"test_results.csv", "inference_summary.csv"} <= set(res["available"])
    assert "ckks_costs.csv" in res["missing"]
    assert res["partition_patients"] == {"0": 2, "1": 1}
