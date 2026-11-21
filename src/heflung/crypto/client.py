"""Lato ospedale: contesto CKKS con chiave segreta, cifratura di ingressi e pesi, decifratura.

Al server vanno solo il contesto pubblico e i cifrati (ingressi e pesi del modello); la connessione residua si
somma qui dopo la decifratura. La chiave può essere conservata su disco, così il modello cifrato già caricato
sul server resta utilizzabile dopo un riavvio.
"""

from __future__ import annotations

import hashlib
import json
import os
from collections.abc import Sequence
from pathlib import Path

import numpy as np
import tenseal as ts


def _write_private(path: Path, data: bytes) -> None:
    """Scrive il file in modo atomico, con permessi riservati al proprietario."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "wb") as fh:
        fh.write(data)
    os.replace(tmp, path)


class CKKSClient:
    """Gestisce contesto, cifratura e decifratura con i parametri di ``inference_config.json``."""

    def __init__(self, ckks: dict, secret_context: bytes | None = None):
        self.poly_modulus_degree = int(ckks["poly_modulus_degree"])
        self.coeff_mod_bit_sizes = [int(b) for b in ckks["coeff_mod_bit_sizes"]]
        self.global_scale_bits = int(ckks["global_scale_bits"])
        self.slots = int(ckks.get("slots", self.poly_modulus_degree // 2))
        if secret_context is None:
            self.context = ts.context(ts.SCHEME_TYPE.CKKS, poly_modulus_degree=self.poly_modulus_degree,
                                      coeff_mod_bit_sizes=self.coeff_mod_bit_sizes)
            self.context.global_scale = 2 ** self.global_scale_bits
        else:
            self.context = ts.context_from(secret_context)
        # Le chiavi di Galois non servono: l'impacchettamento per colonne non richiede rotazioni.
        if not self.context.is_private():
            raise ValueError("Il contesto fornito non contiene la chiave segreta")
        self._public: bytes | None = None

    @classmethod
    def persistent(cls, ckks: dict, directory: Path | str, model_tag: str = "") -> "CKKSClient":
        """Riusa la chiave salvata in ``directory`` per questi parametri CKKS, oppure ne genera e salva una nuova.

        ``model_tag`` identifica i pesi da cifrare: con pesi diversi si usa una chiave nuova, così il server non
        riutilizza per errore un modello cifrato precedente.

        I file sono leggibili solo dal proprietario e la chiave non va mai copiata né pubblicata. Insieme alla chiave
        si salva il contesto pubblico: la sua serializzazione non è deterministica, e il server identifica il modello
        cifrato dall'impronta di quei byte, che devono quindi restare sempre gli stessi.
        """
        params = {k: ckks[k] for k in ("poly_modulus_degree", "coeff_mod_bit_sizes", "global_scale_bits")}
        tag = hashlib.sha256(json.dumps([params, model_tag], sort_keys=True).encode()).hexdigest()[:12]
        secret_path = Path(directory) / f"context-{tag}.bin"
        public_path = Path(directory) / f"context-{tag}.pub"
        client = None
        if secret_path.is_file():
            try:
                client = cls(ckks, secret_path.read_bytes())
            except Exception:  # noqa: BLE001 - file corrotto o non compatibile: si rigenera
                client = None
        if client is None:
            client = cls(ckks)
            _write_private(secret_path, client.context.serialize(save_secret_key=True))
            public_path.unlink(missing_ok=True)
        if public_path.is_file():
            client._public = public_path.read_bytes()
        else:
            _write_private(public_path, client.public_context())
        return client

    def public_context(self) -> bytes:
        """Contesto senza chiave segreta, l'unico che lascia l'ospedale."""
        if self._public is None:
            self._public = self.context.serialize(save_secret_key=False)
        return self._public

    def public_context_fingerprint(self) -> str:
        return hashlib.sha256(self.public_context()).hexdigest()

    def encrypt_columns(self, X: np.ndarray) -> list[bytes]:
        """Un cifrato per ingresso, una transizione per slot; gli slot inutilizzati sono riempiti con zeri.

        Il riempimento rende ogni vettore lungo quanto i cifrati dei pesi, che replicano il valore in tutti gli slot.
        """
        if len(X) > self.slots:
            raise ValueError(f"Il batch supera il numero di slot ({self.slots})")
        padded = np.zeros((self.slots, X.shape[1]), dtype=np.float64)
        padded[:len(X)] = X
        return [ts.ckks_vector(self.context, padded[:, i].tolist()).serialize() for i in range(X.shape[1])]

    def encrypt_constants(self, values: Sequence[float]) -> list[bytes]:
        """Un cifrato per valore, con il valore replicato in tutti gli slot (pesi e bias del modello).

        Ogni slot degli ingressi cifrati è un paziente diverso, quindi ogni peso deve valere in tutti gli slot.
        """
        return [ts.ckks_vector(self.context, [float(v)] * self.slots).serialize() for v in values]

    def decrypt_columns(self, blobs: list[bytes], n_rows: int | None = None) -> np.ndarray:
        """Restituisce la matrice transizioni x target, limitata alle prime ``n_rows`` righe (le altre sono riempimento)."""
        cols = [ts.ckks_vector_from(self.context, b).decrypt() for b in blobs]
        out = np.column_stack(cols).astype(np.float64)
        return out if n_rows is None else out[:n_rows]
