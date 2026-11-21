"""Caricamento e validazione degli artefatti esportati dai notebook e dei risultati sperimentali."""

from __future__ import annotations

import csv
import json
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from .config import REPO_ROOT, get_path

# File obbligatori del modello.
REQUIRED_FILES = (
    "weights.npz",
    "model_config.json",
    "schema.json",
    "inference_config.json",
    "feature_ranges.json",
    "demo_patients.json",
    "reference_outputs.npz",
    "manifest.json",
)

# File facoltativi della pagina dei risultati.
RESULT_FILES = (
    "test_results.csv",
    "ckks_costs.csv",
    "histories.json",
    "config.json",
    "inference_accuracy.csv",
    "inference_summary.csv",
    "inference_batches.csv",
)


class ArtifactError(RuntimeError):
    """Segnala artefatti mancanti o incoerenti con la configurazione del modello."""


PROCESSED_DIR = REPO_ROOT / "processed"


def default_artifacts_dir() -> Path:
    """Artefatti del notebook 03: ``HEFLUNG_MODEL_DIR``, altrimenti ``processed/03_encrypted_inference/app_artifacts``."""
    return get_path("HEFLUNG_MODEL_DIR", PROCESSED_DIR / "03_encrypted_inference" / "app_artifacts")


def default_results_dir() -> Path:
    """Radice dei risultati dei notebook 02 e 03: ``HEFLUNG_RESULTS_DIR``, altrimenti ``processed/``."""
    return get_path("HEFLUNG_RESULTS_DIR", PROCESSED_DIR)


@dataclass(frozen=True)
class Artifacts:
    """Raccoglie gli artefatti validati necessari a client e server."""

    root: Path
    weights: tuple[np.ndarray, ...]
    biases: tuple[np.ndarray, ...]
    model_config: dict
    schema: dict
    inference_config: dict
    feature_ranges: dict
    demo_patients: dict
    reference_X: np.ndarray
    reference_f: np.ndarray
    manifest: dict
    checks: list[dict] = field(default_factory=list)

    @property
    def features(self) -> list[str]:
        return list(self.model_config["features"])

    @property
    def targets(self) -> list[str]:
        return list(self.model_config["targets"])

    @property
    def state(self) -> list[str]:
        return list(self.model_config["state"])

    @property
    def state_idx(self) -> list[int]:
        return list(self.model_config["state_idx"])

    @property
    def actions(self) -> list[str]:
        return list(self.schema["actions"])

    @property
    def ckks(self) -> dict:
        return dict(self.inference_config["ckks"])

    @property
    def n_params(self) -> int:
        return int(sum(W.size for W in self.weights) + sum(b.size for b in self.biases))


def _read_json(path: Path) -> dict:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise ArtifactError(f"{path.name} non è un JSON valido: {exc}") from exc


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise ArtifactError(message)


def _check_ckks(inference_config: dict, n_layers: int) -> tuple[dict, int]:
    """Verifica i parametri CKKS e che la profondità basti: un prodotto per strato lineare e uno per attivazione."""
    ckks = inference_config.get("ckks", {})
    for key in ("poly_modulus_degree", "coeff_mod_bit_sizes", "global_scale_bits"):
        _require(key in ckks, f"inference_config.json: ckks.{key} mancante")
    depth = len(ckks["coeff_mod_bit_sizes"]) - 2
    required_depth = 2 * n_layers - 1
    _require(depth >= required_depth,
             f"Profondità moltiplicativa {depth} insufficiente per {required_depth} moltiplicazioni")
    return ckks, depth


@dataclass(frozen=True)
class Architecture:
    """Ciò che conosce il fornitore del modello: architettura e parametri CKKS, mai i valori dei pesi."""

    root: Path
    widths: tuple[int, ...]
    model_config: dict
    inference_config: dict

    @property
    def ckks(self) -> dict:
        return dict(self.inference_config["ckks"])

    @property
    def n_params(self) -> int:
        """Parametri, uno per cifrato: pesi e bias di ogni strato lineare."""
        return int(sum((n_in + 1) * n_out for n_in, n_out in zip(self.widths[:-1], self.widths[1:])))


def load_architecture(root: Path | str | None = None) -> Architecture:
    """Legge solo ``model_config.json`` e ``inference_config.json``: il server non apre ``weights.npz``."""
    root = Path(root).expanduser().resolve() if root else default_artifacts_dir()
    _require(root.is_dir(), f"Directory degli artefatti non trovata: {root}")
    for name in ("model_config.json", "inference_config.json"):
        _require((root / name).is_file(), f"Artefatti mancanti in {root}: {name}")
    model_config = _read_json(root / "model_config.json")
    inference_config = _read_json(root / "inference_config.json")
    for key in ("features", "targets", "hidden", "activation"):
        _require(key in model_config, f"model_config.json: chiave mancante '{key}'")
    _require(model_config["activation"] == "square",
             f"Attivazione non supportata in CKKS: {model_config['activation']!r} (attesa 'square')")
    widths = (len(model_config["features"]), *model_config["hidden"], len(model_config["targets"]))
    _check_ckks(inference_config, len(widths) - 1)
    return Architecture(root=root, widths=widths, model_config=model_config, inference_config=inference_config)


def load_artifacts(root: Path | str | None = None) -> Artifacts:
    """Carica gli artefatti e ne verifica la coerenza; solleva ``ArtifactError`` alla prima incoerenza."""
    root = Path(root).expanduser().resolve() if root else default_artifacts_dir()
    _require(root.is_dir(), f"Directory degli artefatti non trovata: {root}")

    missing = [name for name in REQUIRED_FILES if not (root / name).is_file()]
    _require(not missing, f"Artefatti mancanti in {root}: {', '.join(missing)}")
    checks: list[dict] = [{"verifica": "file obbligatori presenti", "esito": True,
                           "dettaglio": f"{len(REQUIRED_FILES)} file"}]

    model_config = _read_json(root / "model_config.json")
    schema = _read_json(root / "schema.json")
    inference_config = _read_json(root / "inference_config.json")
    feature_ranges = _read_json(root / "feature_ranges.json")
    demo_patients = _read_json(root / "demo_patients.json")
    manifest = _read_json(root / "manifest.json")

    # Chiavi attese nella configurazione del modello.
    for key in ("features", "targets", "state", "state_idx", "hidden", "activation"):
        _require(key in model_config, f"model_config.json: chiave mancante '{key}'")
    features, targets, state = model_config["features"], model_config["targets"], model_config["state"]
    _require(model_config["activation"] == "square",
             f"Attivazione non supportata in CKKS: {model_config['activation']!r} (attesa 'square')")

    # Pesi: W1..Wn e b1..bn, con dimensioni coerenti con features, hidden e targets.
    with np.load(root / "weights.npz") as npz:
        n_layers = len(model_config["hidden"]) + 1
        expected = {f"W{i}" for i in range(1, n_layers + 1)} | {f"b{i}" for i in range(1, n_layers + 1)}
        _require(set(npz.files) == expected,
                 f"weights.npz: chiavi {sorted(npz.files)}, attese {sorted(expected)}")
        weights = tuple(np.asarray(npz[f"W{i}"], dtype=np.float64) for i in range(1, n_layers + 1))
        biases = tuple(np.asarray(npz[f"b{i}"], dtype=np.float64) for i in range(1, n_layers + 1))
    widths = [len(features), *model_config["hidden"], len(targets)]
    for i, (W, b) in enumerate(zip(weights, biases), start=1):
        _require(W.shape == (widths[i], widths[i - 1]),
                 f"W{i}: dimensioni {W.shape}, attese {(widths[i], widths[i - 1])}")
        _require(b.shape == (widths[i],), f"b{i}: dimensioni {b.shape}, attese {(widths[i],)}")
    checks.append({"verifica": "dimensioni dei pesi", "esito": True,
                   "dettaglio": " -> ".join(str(w) for w in widths)})

    # Posizione dello stato corrente tra gli ingressi e corrispondenza stato/target.
    _require(model_config["state_idx"] == [features.index(v) for v in state],
             "state_idx non coerente con features e state")
    _require(targets == [f"next_{v}" for v in state], "targets non coerenti con state (attesi next_<var>)")
    _require(features == schema.get("features", features), "features diverse tra model_config e schema")
    checks.append({"verifica": "state_idx coerente", "esito": True,
                   "dettaglio": f"{len(state)} variabili di stato"})

    # Statistiche di normalizzazione per ingressi non binari e per i target.
    norm = schema.get("normalization", {})
    for key in ("columns", "unchanged", "clip_z"):
        _require(key in norm, f"schema.json: normalization.{key} mancante")
    unchanged = set(norm["unchanged"])
    needed = [c for c in features if c not in unchanged] + targets
    lacking = [c for c in needed if c not in norm["columns"]]
    _require(not lacking, f"Statistiche di normalizzazione mancanti: {', '.join(lacking)}")
    _require(all(norm["columns"][c]["std"] > 0 for c in needed), "Deviazione standard nulla o negativa")
    _require("actions" in schema, "schema.json: chiave 'actions' mancante")
    checks.append({"verifica": "statistiche di normalizzazione", "esito": True,
                   "dettaglio": f"clip |z| <= {norm['clip_z']}"})

    # Parametri CKKS.
    _, depth = _check_ckks(inference_config, len(weights))
    checks.append({"verifica": "profondità moltiplicativa CKKS", "esito": True,
                   "dettaglio": f"{depth} livelli per {2 * len(weights) - 1} moltiplicazioni"})

    # Uscite di riferimento.
    with np.load(root / "reference_outputs.npz") as ref:
        _require({"X", "f"} <= set(ref.files), "reference_outputs.npz: chiavi X e f attese")
        reference_X = np.asarray(ref["X"], dtype=np.float32)
        reference_f = np.asarray(ref["f"], dtype=np.float64)
    _require(reference_X.shape[1] == len(features) and reference_f.shape[1] == len(targets),
             "reference_outputs.npz: dimensioni incoerenti con il modello")

    # Pazienti di esempio: tutte le feature presenti.
    for name, patient in demo_patients.items():
        lacking = [c for c in features if c not in patient]
        _require(not lacking, f"Paziente '{name}': feature mancanti {', '.join(lacking)}")
    checks.append({"verifica": "pazienti di esempio", "esito": True,
                   "dettaglio": f"{len(demo_patients)} profili"})

    # Manifest: i file elencati devono esistere (lista di nomi, di oggetti o dizionario).
    listed = manifest.get("files", [])
    if isinstance(listed, dict):
        names = list(listed)
    else:
        names = [f.get("name", f.get("file", "")) if isinstance(f, dict) else str(f) for f in listed]
    absent = [n for n in names if not (root / n).is_file() and n != "manifest.json"]
    _require(not absent, f"File elencati nel manifest ma assenti: {', '.join(absent)}")
    checks.append({"verifica": "manifest", "esito": True, "dettaglio": f"{len(names)} file elencati"})

    return Artifacts(
        root=root, weights=weights, biases=biases, model_config=model_config, schema=schema,
        inference_config=inference_config, feature_ranges=feature_ranges, demo_patients=demo_patients,
        reference_X=reference_X, reference_f=reference_f, manifest=manifest, checks=checks,
    )


def _locate(folder: Path, name: str) -> Path | None:
    """Cerca il file nella cartella o nelle sue sottocartelle dirette (``02_secure_aggregation``, ``03_...``)."""
    direct = folder / name
    if direct.is_file():
        return direct
    return next((p for p in sorted(folder.glob(f"*/{name}")) if p.is_file()), None)


def load_results(folder: Path | str | None = None) -> dict:
    """Legge i file facoltativi dei risultati sperimentali presenti nella radice dei risultati."""
    folder = Path(folder) if folder else default_results_dir()
    out: dict = {"available": [], "missing": [], "folder": str(folder)}
    for name in RESULT_FILES:
        path = _locate(folder, name)
        if path is None:
            out["missing"].append(name)
            continue
        out["available"].append(name)
        key = name.rsplit(".", 1)[0]
        if name.endswith(".json"):
            out[key] = _read_json(path)
        else:
            with path.open(encoding="utf-8", newline="") as fh:
                rows = list(csv.reader(fh))
            out[key] = {"columns": rows[0] if rows else [], "rows": rows[1:]}
    # Da client_partition.csv escono solo i conteggi per client, mai i subject_id.
    partition = _locate(folder, "client_partition.csv")
    if partition is not None:
        with partition.open(encoding="utf-8", newline="") as fh:
            counts = Counter(row.get("client", "") for row in csv.DictReader(fh))
        out["partition_patients"] = {k: counts[k] for k in sorted(counts, key=lambda c: (len(c), c)) if k != ""}
    return out
