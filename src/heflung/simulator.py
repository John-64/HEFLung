"""Simulazione autoregressiva multi-scenario.

A ogni passo le transizioni di tutti gli scenari formano un unico batch: in modalità cifrata occupano
slot diversi degli stessi cifrati, quindi più strategie costano quanto una.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field

import numpy as np

from .features import MAX_GAP_H, MIN_GAP_H, FeatureSpace, Row


@dataclass
class Scenario:
    """Sequenza di impostazioni {peep, vt, rr_set, gap_h} applicate a partire dallo stesso paziente."""

    name: str
    actions: list[dict[str, float]]


@dataclass
class Batch:
    """Transizioni di un passo, una per scenario attivo."""

    step: int
    scenarios: list[str]
    rows: list[Row]


@dataclass
class Simulation:
    space: FeatureSpace
    start: Row
    scenarios: list[Scenario]
    current: dict[str, Row] = field(init=False)
    hours: dict[str, float] = field(init=False)
    records: list[dict] = field(init=False)
    warnings: list[dict] = field(init=False)

    def __post_init__(self) -> None:
        names = [s.name for s in self.scenarios]
        if not names:
            raise ValueError("Definire almeno uno scenario")
        if len(set(names)) != len(names):
            raise ValueError("I nomi degli scenari devono essere distinti")
        sp = self.space
        self.current = {s.name: dict(self.start) for s in self.scenarios}
        self.hours = {s.name: 0.0 for s in self.scenarios}
        self.warnings = []
        for s in self.scenarios:
            if not s.actions:
                raise ValueError(f"Lo scenario '{s.name}' non contiene passi")
            for k, action in enumerate(s.actions, start=1):
                for key in (*sp.actions, "gap_h"):
                    if key not in action:
                        raise ValueError(f"Scenario '{s.name}', passo {k}: valore mancante per {key}")
                if not MIN_GAP_H <= float(action["gap_h"]) <= MAX_GAP_H:
                    raise ValueError(f"Scenario '{s.name}', passo {k}: Δt fuori dall'intervallo "
                                     f"[{MIN_GAP_H}; {MAX_GAP_H}] h")
                for w in sp.check_action(action, self.start["pbw_kg"], f"{s.name}, intervallo {k}"):
                    self.warnings.append({**w, "scenario": s.name, "step": k})
        # Record iniziale: stato corrente e impostazioni in vigore al controllo k.
        self.records = [self._record(s.name, 0, self.start, {a: self.start[f"{a}_prev"] for a in sp.actions})
                        for s in self.scenarios]

    @property
    def n_steps(self) -> int:
        return max(len(s.actions) for s in self.scenarios)

    def _record(self, name: str, step: int, row: Mapping[str, float], settings: Mapping[str, float]) -> dict:
        rec = {"scenario": name, "step": step, "hours": self.hours[name]}
        rec.update({v: float(row[v]) for v in self.space.state})
        rec.update({"cdyn": float(row["cdyn"]), "rr_eff": float(row["rr_eff"])})
        rec.update({a: float(settings[a]) for a in self.space.actions})
        return rec

    def batch(self, step: int) -> Batch:
        """Prepara le transizioni del passo: impostazioni e intervallo dell'azione sulla riga corrente."""
        active, rows = [], []
        for s in self.scenarios:
            if step >= len(s.actions):
                continue
            action = s.actions[step]
            row = dict(self.current[s.name])
            for a in self.space.actions:
                row[a] = float(action[a])
            row["gap_h"] = float(action["gap_h"])
            active.append(s.name)
            rows.append(row)
        return Batch(step=step, scenarios=active, rows=rows)

    def advance(self, batch: Batch, next_states: np.ndarray) -> list[dict]:
        """Costruisce le transizioni successive: lo stato corrente diventa precedente, quello predetto corrente."""
        sp = self.space
        new_records = []
        for name, row, s_next in zip(batch.scenarios, batch.rows, next_states):
            new = dict(row)
            new["hours_from_icu_admission"] = row["hours_from_icu_admission"] + row["gap_h"]
            new["lag_gap_h"], new["has_lag"] = row["gap_h"], 1.0
            for j, v in enumerate(sp.state):
                new[f"{v}_lag"], new[v] = row[v], float(s_next[j])
            for a in sp.actions:
                new[f"{a}_prev"] = row[a]
            sp.update_derived(new)
            self.current[name] = new
            self.hours[name] += row["gap_h"]
            rec = self._record(name, batch.step + 1, new, {a: row[a] for a in sp.actions})
            self.records.append(rec)
            new_records.append(rec)
            # Segnala gli stati previsti esterni all'intervallo osservato: indicano deriva o estrapolazione.
            for v in sp.state:
                w = sp.range_warning(v, new[v], f"{name}, fine dell'intervallo {batch.step + 1} (stato previsto)")
                if w:
                    self.warnings.append({**w, "scenario": name, "step": batch.step + 1, "predicted": True})
        return new_records
