"""Più cifrati in un'unica richiesta HTTP.

Formato: ``HEFL`` (4 byte), numero di elementi (uint32), poi per ciascuno la lunghezza (uint64) e i byte.
"""

from __future__ import annotations

import struct

MAGIC = b"HEFL"


def pack_blobs(blobs: list[bytes]) -> bytes:
    parts = [MAGIC, struct.pack(">I", len(blobs))]
    for blob in blobs:
        parts += [struct.pack(">Q", len(blob)), blob]
    return b"".join(parts)


def unpack_blobs(data: bytes) -> list[bytes]:
    if data[:4] != MAGIC:
        raise ValueError("Formato non riconosciuto: intestazione HEFL assente")
    (count,) = struct.unpack_from(">I", data, 4)
    offset, blobs = 8, []
    for _ in range(count):
        (size,) = struct.unpack_from(">Q", data, offset)
        offset += 8
        if offset + size > len(data):
            raise ValueError("Dati troncati")
        blobs.append(data[offset:offset + size])
        offset += size
    if offset != len(data):
        raise ValueError("Byte in eccesso dopo l'ultimo cifrato")
    return blobs
