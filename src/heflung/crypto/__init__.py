"""Protocollo CKKS: il client (ospedale) cifra e decifra, il server (fornitore) valuta f_theta sui cifrati."""

from .wire import pack_blobs, unpack_blobs

__all__ = ["pack_blobs", "unpack_blobs"]
