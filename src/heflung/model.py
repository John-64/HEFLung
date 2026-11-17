"""Forward in chiaro di f_theta: strati lineari con attivazione quadratica, senza connessione residua."""

from __future__ import annotations

from collections.abc import Sequence

import numpy as np


class PlainModel:
    """Valuta f_theta in chiaro a partire da pesi e bias esportati."""

    def __init__(self, weights: Sequence[np.ndarray], biases: Sequence[np.ndarray]):
        self.weights = [np.asarray(W, dtype=np.float64) for W in weights]
        self.biases = [np.asarray(b, dtype=np.float64) for b in biases]

    def __call__(self, X: np.ndarray) -> np.ndarray:
        h = np.asarray(X).astype(np.float64)
        for depth, (W, b) in enumerate(zip(self.weights, self.biases), start=1):
            h = h @ W.T + b
            if depth < len(self.weights):
                h = h ** 2
        return h
