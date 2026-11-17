"""Lato fornitore: valuta f_theta sui cifrati con il solo contesto pubblico.

Strato lineare: Enc(h_j) = sum_i W[j,i] * Enc(x_i) + b_j; attivazione: ``.square()``.
"""

from __future__ import annotations

from collections.abc import Callable, Sequence

import numpy as np
import tenseal as ts

Progress = Callable[[int, int, str], None]


class PrivateContextError(ValueError):
    """Il contesto ricevuto contiene la chiave segreta e viene rifiutato."""


def load_public_context(data: bytes) -> ts.Context:
    """Carica il contesto pubblico e verifica che non contenga la chiave segreta."""
    context = ts.context_from(data)
    if context.is_private():
        raise PrivateContextError("Il contesto contiene la chiave segreta: il server lo rifiuta")
    return context


class HomomorphicModel:
    """Valuta f_theta su cifrati CKKS impacchettati per colonne."""

    def __init__(self, weights: Sequence[np.ndarray], biases: Sequence[np.ndarray]):
        self.weights = [np.asarray(W, dtype=np.float64) for W in weights]
        self.biases = [np.asarray(b, dtype=np.float64) for b in biases]

    @property
    def n_inputs(self) -> int:
        return self.weights[0].shape[1]

    # Peso di un quadrato cifrato rispetto a un prodotto per scalare, per stimare l'avanzamento.
    SQUARE_COST = 4

    @property
    def total_units(self) -> int:
        """Unità da calcolare: neuroni di ogni strato lineare più le attivazioni quadratiche."""
        linear = sum(W.shape[0] for W in self.weights)
        squares = sum(W.shape[0] for W in self.weights[:-1])
        return linear + squares

    @property
    def total_cost(self) -> int:
        """Costo stimato della valutazione: prodotti per scalare più quadrati pesati."""
        linear = sum(W.size for W in self.weights)
        squares = sum(W.shape[0] for W in self.weights[:-1])
        return linear + self.SQUARE_COST * squares

    def evaluate(self, context: ts.Context, encrypted: list[bytes], progress: Progress | None = None
                 ) -> list[bytes]:
        if context.is_private():
            raise PrivateContextError("Il server accetta solo contesti pubblici")
        if len(encrypted) != self.n_inputs:
            raise ValueError(f"Attesi {self.n_inputs} cifrati in ingresso, ricevuti {len(encrypted)}")
        total, done = self.total_cost, 0
        h = [ts.ckks_vector_from(context, c) for c in encrypted]
        n_layers = len(self.weights)
        for depth, (W, b) in enumerate(zip(self.weights, self.biases), start=1):
            out = []
            for j in range(W.shape[0]):
                acc = h[0] * float(W[j, 0])
                for i in range(1, len(h)):
                    acc += h[i] * float(W[j, i])
                out.append(acc + float(b[j]))
                done += W.shape[1]
                if progress:
                    progress(done, total, f"strato lineare {depth}, unità {j + 1}/{W.shape[0]}")
            h = out
            if depth < n_layers:
                squared = []
                for j, v in enumerate(h):
                    squared.append(v.square())
                    done += self.SQUARE_COST
                    if progress:
                        progress(done, total, f"attivazione quadratica {depth}, unità {j + 1}/{len(h)}")
                h = squared
        return [v.serialize() for v in h]
