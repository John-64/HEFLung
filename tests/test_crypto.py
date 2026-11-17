"""Protocollo CKKS ospedale -> server -> ospedale."""

import numpy as np
import pytest

from heflung.crypto import pack_blobs, unpack_blobs
from heflung.crypto.client import CKKSClient
from heflung.crypto.server import HomomorphicModel, PrivateContextError, load_public_context


@pytest.fixture(scope="module")
def client(artifacts):
    return CKKSClient(artifacts.ckks)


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


def test_forward_cifrato_modello_ridotto(artifacts, client):
    """Rete ridotta (stesse operazioni, meno unità) per una verifica rapida del protocollo."""
    rng = np.random.default_rng(0)
    n_in = len(artifacts.features)
    weights = [rng.normal(0, 0.2, (8, n_in)), rng.normal(0, 0.3, (8, 8)), rng.normal(0, 0.3, (5, 8))]
    biases = [rng.normal(0, 0.1, 8), rng.normal(0, 0.1, 8), rng.normal(0, 0.1, 5)]
    server = HomomorphicModel(weights, biases)
    X = artifacts.reference_X[:16]
    out = server.evaluate(load_public_context(client.public_context()), client.encrypt_columns(X))
    f_ckks = client.decrypt_columns(out)
    h = X.astype(np.float64)
    for d, (W, b) in enumerate(zip(weights, biases), 1):
        h = h @ W.T + b
        if d < 3:
            h = h ** 2
    np.testing.assert_allclose(f_ckks, h, atol=1e-3, rtol=1e-4)


@pytest.mark.slow
def test_forward_cifrato_riferimento(artifacts, client):
    server = HomomorphicModel(artifacts.weights, artifacts.biases)
    out = server.evaluate(load_public_context(client.public_context()),
                          client.encrypt_columns(artifacts.reference_X))
    f_ckks = client.decrypt_columns(out)
    np.testing.assert_allclose(f_ckks, artifacts.reference_f, atol=1e-3, rtol=0)
