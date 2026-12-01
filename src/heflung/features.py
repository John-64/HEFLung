"""Standardizzazione, de-standardizzazione e indici derivati, come nel notebook di inferenza."""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence

import numpy as np

from .artifacts import Artifacts

Row = dict[str, float]
Evaluator = Callable[[np.ndarray], np.ndarray]

# Intervallo ammesso tra due controlli, come nel dataset (ore).
MIN_GAP_H, MAX_GAP_H = 0.5, 6.0


class FeatureSpace:
    """Raccoglie le trasformazioni tra unità fisiche e unità standardizzate del modello."""

    def __init__(self, artifacts: Artifacts):
        self.features = artifacts.features
        self.targets = artifacts.targets
        self.state = artifacts.state
        self.state_idx = artifacts.state_idx
        self.actions = artifacts.actions
        norm = artifacts.schema["normalization"]
        self.stats = norm["columns"]
        self.binary = set(norm["unchanged"])
        self.clip_z = float(norm["clip_z"])
        self.ranges = artifacts.feature_ranges
        self.target_mean = np.array([self.stats[t]["mean"] for t in self.targets], dtype=np.float64)
        self.target_std = np.array([self.stats[t]["std"] for t in self.targets], dtype=np.float64)

    def standardize(self, rows: Sequence[Mapping[str, float]]) -> np.ndarray:
        """Standardizza le righe in unità fisiche con lo stesso clipping della pipeline ETL."""
        X = np.empty((len(rows), len(self.features)), dtype=np.float32)
        for j, col in enumerate(self.features):
            values = np.array([float(r[col]) for r in rows], dtype=np.float64)
            if col not in self.binary:
                values = np.clip((values - self.stats[col]["mean"]) / self.stats[col]["std"],
                                 -self.clip_z, self.clip_z)
            X[:, j] = values
        return X

    def to_physical(self, column: str, z: np.ndarray | float) -> np.ndarray | float:
        """Riporta in unità fisiche un valore standardizzato di una colonna."""
        if column in self.binary:
            return z
        return z * self.stats[column]["std"] + self.stats[column]["mean"]

    def next_state(self, X: np.ndarray, f: np.ndarray) -> np.ndarray:
        """Completa la previsione con la connessione residua e la riporta in unità fisiche."""
        return (X[:, self.state_idx] + f) * self.target_std + self.target_mean

    def predict(self, rows: Sequence[Mapping[str, float]], evaluate: Evaluator
                ) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """Restituisce ingressi standardizzati, uscite di f_theta e stato successivo in unità fisiche."""
        X = self.standardize(rows)
        f = np.asarray(evaluate(X), dtype=np.float64)
        return X, f, self.next_state(X, f)

    @staticmethod
    def update_derived(row: Row) -> None:
        """Ricalcola compliance dinamica e frequenza respiratoria efficace con le formule dello schema."""
        row["cdyn"] = float(np.clip(row["vt_obs"] / max(row["pip"] - row["peep_prev"], 2.0), 5.0, 150.0))
        row["rr_eff"] = float(np.clip(row["minute_volume"] * 1000.0 / max(row["vt_obs"], 1.0), 4.0, 50.0))

    def with_action(self, row: Mapping[str, float], action: Mapping[str, float]) -> Row:
        """Riga di transizione: stato corrente con le impostazioni da applicare e l'intervallo fino al controllo."""
        out: Row = dict(row)
        for a in self.actions:
            out[a] = float(action[a])
        out["gap_h"] = float(action["gap_h"])
        return out

    def successor(self, row: Mapping[str, float], next_state: Sequence[float]) -> Row:
        """Transizione successiva: lo stato corrente diventa precedente, quello dato (previsto o misurato) corrente."""
        new: Row = dict(row)
        new["hours_from_icu_admission"] = row["hours_from_icu_admission"] + row["gap_h"]
        new["lag_gap_h"], new["has_lag"] = row["gap_h"], 1.0
        for j, v in enumerate(self.state):
            new[f"{v}_lag"], new[v] = row[v], float(next_state[j])
        for a in self.actions:
            new[f"{a}_prev"] = row[a]
        self.update_derived(new)
        return new

    def prepare_start(self, values: Mapping[str, float]) -> Row:
        """Costruisce la transizione iniziale a partire dai valori inseriti per il paziente.

        In assenza di stato precedente (``has_lag = 0``) lo stato precedente coincide con quello
        corrente, come nel primo controllo di una sequenza del dataset; le impostazioni da applicare
        coincidono con quelle in vigore e gli indici derivati vengono ricalcolati.
        """
        missing = [c for c in self.features if c not in values]
        if missing:
            raise ValueError(f"Valori mancanti per: {', '.join(missing)}")
        row: Row = {c: float(values[c]) for c in self.features}
        row["is_male"] = 1.0 if row["is_male"] >= 0.5 else 0.0
        row["has_lag"] = 1.0 if row["has_lag"] >= 0.5 else 0.0
        if row["has_lag"] == 0.0:
            row["lag_gap_h"] = 0.0
            for v in self.state:
                row[f"{v}_lag"] = row[v]
        for a in self.actions:
            row[a] = row[f"{a}_prev"]
        self.update_derived(row)
        return row

    # Controllo degli intervalli osservati

    def range_warning(self, column: str, value: float, context: str) -> dict | None:
        """Segnala un valore esterno all'intervallo tra i percentili 1 e 99 del training set."""
        bounds = self.ranges.get(column)
        if bounds is None or column in self.binary:
            return None
        low, high = bounds["p01"], bounds["p99"]
        if low <= value <= high:
            return None
        return {"column": column, "value": float(value), "p01": low, "p50": bounds.get("p50"),
                "p99": high, "direction": "sotto" if value < low else "sopra", "context": context}

    def check_start(self, row: Mapping[str, float]) -> list[dict]:
        """Confronta ogni valore iniziale con gli intervalli osservati, incluso il Vt per kg di peso ideale."""
        warnings = [w for c in self.features if (w := self.range_warning(c, row[c], "stato iniziale"))]
        w = self.range_warning("vt_per_pbw", row["vt_prev"] / row["pbw_kg"], "stato iniziale")
        return warnings + ([w] if w else [])

    def check_action(self, action: Mapping[str, float], pbw_kg: float, context: str) -> list[dict]:
        """Confronta le impostazioni di un passo con gli intervalli osservati."""
        cols = [*self.actions, "gap_h"]
        warnings = [w for c in cols if (w := self.range_warning(c, action[c], context))]
        w = self.range_warning("vt_per_pbw", action["vt"] / pbw_kg, context)
        return warnings + ([w] if w else [])
