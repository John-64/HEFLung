"""Lato fornitore: valuta f_theta sui cifrati con pesi anch'essi cifrati e il solo contesto pubblico.

Il server conosce l'architettura ma non i valori dei pesi: li riceve cifrati dall'ospedale, una volta sola, e li
conserva su disco, un file per unità. Strato lineare: Enc(h_j) = sum_i Enc(W[j,i]) * Enc(x_i) + Enc(b_j);
attivazione: ``.square()``. I prodotti tra cifrati sono seguiti da rilinearizzazione.
"""

from __future__ import annotations

import os
import re
import shutil
from collections.abc import Callable, Sequence
from pathlib import Path

import tenseal as ts

from .wire import unpack_blobs

Progress = Callable[[int, int, str], None]
Unit = tuple[int, int]  # (strato a partire da 1, unità a partire da 0)

_CONTEXT_ID = re.compile(r"[0-9a-f]{16}")
_UNIT_FILE = re.compile(r"L(\d+)_u(\d+)\.bin")


class PrivateContextError(ValueError):
    """Il contesto ricevuto contiene la chiave segreta e viene rifiutato."""


class ModelIncompleteError(RuntimeError):
    """Mancano unità del modello cifrato per il contesto indicato."""


def load_public_context(data: bytes) -> ts.Context:
    """Carica il contesto pubblico e verifica che non contenga la chiave segreta."""
    context = ts.context_from(data)
    if context.is_private():
        raise PrivateContextError("Il contesto contiene la chiave segreta: il server lo rifiuta")
    return context


class ModelStore:
    """Cifrati del modello su disco: ``<radice>/<context_id>/L<strato>_u<unità>.bin``, uno per unità."""

    def __init__(self, root: Path | str):
        self.root = Path(root)

    def _dir(self, context_id: str) -> Path:
        if not _CONTEXT_ID.fullmatch(context_id):
            raise ValueError("Identificativo del contesto non valido")
        return self.root / context_id

    def put(self, context_id: str, layer: int, unit: int, data: bytes) -> None:
        folder = self._dir(context_id)
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f"L{layer}_u{unit}.bin"
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(data)
        os.replace(tmp, path)

    def get(self, context_id: str, layer: int, unit: int) -> bytes:
        return (self._dir(context_id) / f"L{layer}_u{unit}.bin").read_bytes()

    def present(self, context_id: str) -> set[Unit]:
        folder = self._dir(context_id)
        if not folder.is_dir():
            return set()
        found = (_UNIT_FILE.fullmatch(p.name) for p in folder.iterdir())
        return {(int(m.group(1)), int(m.group(2))) for m in found if m}

    def drop(self, context_id: str) -> None:
        shutil.rmtree(self._dir(context_id), ignore_errors=True)


class EncryptedModel:
    """Valuta f_theta su cifrati CKKS impacchettati per colonne, con i pesi letti dal disco un'unità alla volta."""

    # Peso di un quadrato cifrato rispetto a un prodotto tra cifrati, per stimare l'avanzamento.
    SQUARE_COST = 4

    def __init__(self, widths: Sequence[int], store: ModelStore):
        self.widths = tuple(int(w) for w in widths)
        self.store = store

    @property
    def n_inputs(self) -> int:
        return self.widths[0]

    @property
    def n_layers(self) -> int:
        return len(self.widths) - 1

    @property
    def units(self) -> list[Unit]:
        return [(layer, j) for layer in range(1, self.n_layers + 1) for j in range(self.widths[layer])]

    @property
    def n_ciphertexts(self) -> int:
        """Cifrati del modello: un cifrato per peso e per bias."""
        return sum((self.widths[i] + 1) * self.widths[i + 1] for i in range(self.n_layers))

    @property
    def total_units(self) -> int:
        """Unità da calcolare: neuroni di ogni strato lineare più le attivazioni quadratiche."""
        return sum(self.widths[1:]) + sum(self.widths[1:-1])

    @property
    def total_cost(self) -> int:
        """Costo stimato della valutazione: prodotti tra cifrati più quadrati pesati."""
        linear = sum(self.widths[i] * self.widths[i + 1] for i in range(self.n_layers))
        return linear + self.SQUARE_COST * sum(self.widths[1:-1])

    def ciphertexts_per_unit(self, layer: int) -> int:
        """Cifrati di un'unità: un peso per ogni ingresso dello strato più il bias."""
        return self.widths[layer - 1] + 1

    def missing(self, context_id: str) -> list[Unit]:
        have = self.store.present(context_id)
        return [u for u in self.units if u not in have]

    def evaluate(self, context: ts.Context, context_id: str, encrypted: list[bytes],
                 progress: Progress | None = None) -> list[bytes]:
        if context.is_private():
            raise PrivateContextError("Il server accetta solo contesti pubblici")
        if len(encrypted) != self.n_inputs:
            raise ValueError(f"Attesi {self.n_inputs} cifrati in ingresso, ricevuti {len(encrypted)}")
        if self.missing(context_id):
            raise ModelIncompleteError("Modello cifrato non caricato per questo contesto")
        total, done = self.total_cost, 0
        h = [ts.ckks_vector_from(context, c) for c in encrypted]
        for layer in range(1, self.n_layers + 1):
            n_units = self.widths[layer]
            out = []
            for j in range(n_units):
                cts = unpack_blobs(self.store.get(context_id, layer, j))
                if len(cts) != len(h) + 1:
                    raise ValueError(f"Strato {layer}, unità {j}: attesi {len(h) + 1} cifrati, trovati {len(cts)}")
                acc = h[0] * ts.ckks_vector_from(context, cts[0])
                for x_i, c in zip(h[1:], cts[1:-1]):
                    acc += x_i * ts.ckks_vector_from(context, c)
                out.append(acc + ts.ckks_vector_from(context, cts[-1]))
                done += len(h)
                if progress:
                    progress(done, total, f"strato lineare {layer}, unità {j + 1}/{n_units}")
            h = out
            if layer < self.n_layers:
                squared = []
                for j, v in enumerate(h):
                    squared.append(v.square())
                    done += self.SQUARE_COST
                    if progress:
                        progress(done, total, f"attivazione quadratica {layer}, unità {j + 1}/{len(h)}")
                h = squared
        return [v.serialize() for v in h]
