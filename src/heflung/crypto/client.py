"""Lato ospedale: contesto CKKS con chiave segreta, cifratura per colonne e decifratura.

Al server vanno solo il contesto pubblico e i cifrati; la connessione residua si somma qui dopo la decifratura.
"""

from __future__ import annotations

import hashlib

import numpy as np
import tenseal as ts


class CKKSClient:
    """Gestisce contesto, cifratura e decifratura con i parametri di ``inference_config.json``."""

    def __init__(self, ckks: dict):
        self.poly_modulus_degree = int(ckks["poly_modulus_degree"])
        self.coeff_mod_bit_sizes = [int(b) for b in ckks["coeff_mod_bit_sizes"]]
        self.global_scale_bits = int(ckks["global_scale_bits"])
        self.slots = int(ckks.get("slots", self.poly_modulus_degree // 2))
        self.context = ts.context(ts.SCHEME_TYPE.CKKS, poly_modulus_degree=self.poly_modulus_degree,
                                  coeff_mod_bit_sizes=self.coeff_mod_bit_sizes)
        self.context.global_scale = 2 ** self.global_scale_bits
        # Le chiavi di Galois non servono: l'impacchettamento per colonne non richiede rotazioni.
        assert self.context.is_private()
        self._public: bytes | None = None

    def public_context(self) -> bytes:
        """Contesto senza chiave segreta, l'unico che lascia l'ospedale."""
        if self._public is None:
            self._public = self.context.serialize(save_secret_key=False)
        return self._public

    def public_context_fingerprint(self) -> str:
        return hashlib.sha256(self.public_context()).hexdigest()

    def encrypt_columns(self, X: np.ndarray) -> list[bytes]:
        """Un cifrato per ingresso, una transizione per slot."""
        if len(X) > self.slots:
            raise ValueError(f"Il batch supera il numero di slot ({self.slots})")
        return [ts.ckks_vector(self.context, X[:, i].tolist()).serialize() for i in range(X.shape[1])]

    def decrypt_columns(self, blobs: list[bytes], n_rows: int | None = None) -> np.ndarray:
        """Restituisce la matrice transizioni x target."""
        cols = [ts.ckks_vector_from(self.context, b).decrypt() for b in blobs]
        out = np.column_stack(cols).astype(np.float64)
        return out if n_rows is None else out[:n_rows]
