"""Protocollo CKKS ospedale -> server -> ospedale, con pesi del modello cifrati."""

import hashlib
import os
import stat

import numpy as np
import pytest

from heflung.crypto import pack_blobs, unpack_blobs
from heflung.crypto.client import CKKSClient
from heflung.crypto.server import (EncryptedModel, ModelIncompleteError, ModelStore, PrivateContextError,
                                   load_public_context)


@pytest.fixture(scope="module")
def client(artifacts):
    return CKKSClient(artifacts.ckks)


def context_id(client) -> str:
    return hashlib.sha256(client.public_context()).hexdigest()[:16]


def upload_model(client, model, weights, biases, cid) -> None:
    """Come l'ospedale: cifra pesi e bias di ogni unità e li affida al server."""
    for layer, unit in model.units:
        row = np.append(weights[layer - 1][unit], biases[layer - 1][unit])
        model.store.put(cid, layer, unit, pack_blobs(client.encrypt_constants(row)))


def forward(X, weights, biases):
    h = X.astype(np.float64)
    for d, (W, b) in enumerate(zip(weights, biases), 1):
        h = h @ W.T + b
        if d < len(weights):
            h = h ** 2
    return h


def test_contesto_pubblico_senza_chiave_segreta(client):
    server_ctx = load_public_context(client.public_context())
    assert client.context.is_private() and not server_ctx.is_private()


def test_contesto_privato_rifiutato(client):
    with pytest.raises(PrivateContextError):
        load_public_context(client.context.serialize(save_secret_key=True))


def test_formato_binario():
    blobs = [b"abc", b"", bytes(range(256))]
    assert unpack_blobs(pack_blobs(blobs)) == blobs
    with pytest.raises(ValueError):
        unpack_blobs(pack_blobs(blobs)[:-1])


def test_chiave_persistente(artifacts, tmp_path):
    first = CKKSClient.persistent(artifacts.ckks, tmp_path)
    files = list(tmp_path.glob("context-*.bin"))
    assert len(files) == 1
    if os.name == "posix":
        assert stat.S_IMODE(files[0].stat().st_mode) == 0o600
    second = CKKSClient.persistent(artifacts.ckks, tmp_path)
    X = artifacts.reference_X[:4]
    np.testing.assert_allclose(second.decrypt_columns(first.encrypt_columns(X), n_rows=4), X, atol=1e-4)
    assert len(list(tmp_path.glob("context-*.bin"))) == 1  # la chiave salvata è stata riusata
    # Stesso contesto pubblico byte per byte: il server riconosce il modello cifrato già caricato.
    assert second.public_context() == first.public_context()
    assert second.public_context_fingerprint() == first.public_context_fingerprint()


def test_pesi_diversi_chiave_diversa(artifacts, tmp_path):
    """Con pesi diversi si usa una chiave nuova: il server non riusa un modello cifrato obsoleto."""
    a = CKKSClient.persistent(artifacts.ckks, tmp_path, "pesi-A")
    b = CKKSClient.persistent(artifacts.ckks, tmp_path, "pesi-B")
    assert a.public_context_fingerprint() != b.public_context_fingerprint()
    assert CKKSClient.persistent(artifacts.ckks, tmp_path, "pesi-A").public_context() == a.public_context()


def test_forward_cifrato_modello_ridotto(artifacts, client, tmp_path):
    """Rete ridotta (stessa struttura, meno unità) con pesi cifrati, per una verifica rapida del protocollo."""
    rng = np.random.default_rng(0)
    n_in, n_out = len(artifacts.features), len(artifacts.targets)
    weights = [rng.normal(0, 0.2, (8, n_in)), rng.normal(0, 0.3, (n_out, 8))]
    biases = [rng.normal(0, 0.1, 8), np.zeros(n_out)]
    model = EncryptedModel([n_in, 8, n_out], ModelStore(tmp_path))
    cid = context_id(client)
    upload_model(client, model, weights, biases, cid)
    assert model.missing(cid) == []
    X = artifacts.reference_X[:16]
    out = model.evaluate(load_public_context(client.public_context()), cid, client.encrypt_columns(X))
    np.testing.assert_allclose(client.decrypt_columns(out, n_rows=len(X)), forward(X, weights, biases),
                               atol=1e-3, rtol=1e-4)


def test_modello_incompleto_rifiutato(artifacts, client, tmp_path):
    n_in, n_out = len(artifacts.features), len(artifacts.targets)
    model = EncryptedModel([n_in, 2, n_out], ModelStore(tmp_path))
    cid = context_id(client)
    upload_model(client, model, [np.ones((2, n_in)), np.ones((n_out, 2))], [np.zeros(2), np.zeros(n_out)], cid)
    (tmp_path / cid / "L2_u1.bin").unlink()
    assert model.missing(cid) == [(2, 1)]
    with pytest.raises(ModelIncompleteError):
        model.evaluate(load_public_context(client.public_context()), cid, client.encrypt_columns(artifacts.reference_X[:2]))


def test_identificativo_contesto_non_valido(tmp_path):
    with pytest.raises(ValueError):
        ModelStore(tmp_path).present("../../etc")


def test_conteggi_del_modello(artifacts, tmp_path):
    widths = [len(artifacts.features), *artifacts.model_config["hidden"], len(artifacts.targets)]
    model = EncryptedModel(widths, ModelStore(tmp_path))
    assert model.n_ciphertexts == artifacts.n_params
    assert len(model.units) == sum(widths[1:])


@pytest.mark.slow
def test_forward_cifrato_riferimento(artifacts, client, tmp_path):
    widths = [len(artifacts.features), *artifacts.model_config["hidden"], len(artifacts.targets)]
    model = EncryptedModel(widths, ModelStore(tmp_path))
    cid = context_id(client)
    upload_model(client, model, artifacts.weights, artifacts.biases, cid)
    out = model.evaluate(load_public_context(client.public_context()), cid,
                         client.encrypt_columns(artifacts.reference_X))
    np.testing.assert_allclose(client.decrypt_columns(out, n_rows=len(artifacts.reference_X)),
                               artifacts.reference_f, atol=1e-3, rtol=0)
