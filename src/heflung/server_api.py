"""API del fornitore del modello: custodisce i pesi solo in forma cifrata e valuta f_theta sui cifrati.

Rifiuta i contesti con chiave segreta. Il registro ``/v1/audit`` mostra ciò che il server vede:
dimensioni, impronte e primi byte dei cifrati, compresi quelli dei pesi.
"""

from __future__ import annotations

import hashlib
import threading
import time
import uuid
from collections import OrderedDict, deque
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone

from fastapi import FastAPI, HTTPException, Query, Request, Response

from . import config
from .artifacts import load_architecture
from .crypto.server import EncryptedModel, ModelStore, PrivateContextError, load_public_context
from .crypto.wire import pack_blobs, unpack_blobs

PREVIEW_BYTES = 48
MAX_CONTEXTS = 2  # ogni contesto ha il proprio modello cifrato su disco (alcuni GB)

# Il server legge solo l'architettura: i valori dei pesi gli arrivano cifrati dall'ospedale.
architecture = load_architecture()
store = ModelStore(config.get_path("HEFLUNG_SERVER_DATA", config.REPO_ROOT / ".heflung" / "server"))
model = EncryptedModel(architecture.widths, store)
executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="valutazione")
lock = threading.Lock()
contexts: OrderedDict[str, object] = OrderedDict()
audit: deque[dict] = deque(maxlen=200)


@dataclass
class Evaluation:
    id: str
    context_id: str
    n_inputs: int
    upload_bytes: int
    status: str = "in coda"
    done: int = 0
    total: int = 0
    stage: str = ""
    created: float = field(default_factory=time.time)
    started: float | None = None
    finished: float | None = None
    result: bytes | None = None
    error: str | None = None

    def public(self) -> dict:
        data = {k: v for k, v in asdict(self).items() if k != "result"}
        data["eval_s"] = (self.finished or time.time()) - self.started if self.started else None
        data["download_bytes"] = len(self.result) if self.result else None
        return data


evaluations: dict[str, Evaluation] = {}

app = FastAPI(title="HEFLung - server del fornitore del modello",
              description="Valuta f_theta su dati cifrati CKKS senza disporre della chiave segreta.")


def _log(kind: str, data: bytes, **extra) -> None:
    audit.appendleft({
        "time": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "kind": kind,
        "bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest()[:16],
        "preview_hex": data[:PREVIEW_BYTES].hex(),
        **extra,
    })


@app.get("/v1/health")
def health() -> dict:
    running = sum(1 for e in evaluations.values() if e.status in ("in coda", "in corso"))
    return {
        "status": "attivo",
        "model": {
            "source_model": architecture.model_config.get("source_model"),
            "widths": list(model.widths),
            "activation": "quadratica",
            "weights": "cifrati",
            "n_params": model.n_ciphertexts,
            "units_per_evaluation": model.total_units,
        },
        "ckks": architecture.ckks,
        "evaluations_running": running,
        "contexts_loaded": len(contexts),
        "models": {cid: {"units": len(store.present(cid)), "expected": len(model.units)} for cid in contexts},
    }


@app.post("/v1/contexts")
async def register_context(request: Request) -> dict:
    data = await request.body()
    try:
        context = load_public_context(data)
    except PrivateContextError as exc:
        _log("contesto rifiutato (contiene la chiave segreta)", b"", note=str(exc))
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001 - qualunque errore di deserializzazione
        raise HTTPException(status_code=400, detail=f"Contesto non valido: {exc}") from exc
    context_id = hashlib.sha256(data).hexdigest()[:16]
    with lock:
        contexts[context_id] = context
        contexts.move_to_end(context_id)
        while len(contexts) > MAX_CONTEXTS:
            old_id, _ = contexts.popitem(last=False)
            store.drop(old_id)
    _log("contesto pubblico", data, context_id=context_id, secret_key=False)
    return {"context_id": context_id, "bytes": len(data), "secret_key": False}


def _model_status(context_id: str) -> dict:
    missing = model.missing(context_id)
    return {"expected": len(model.units), "ciphertexts": model.n_ciphertexts,
            "missing": [list(u) for u in missing], "complete": not missing}


def _known_context(context_id: str) -> None:
    if context_id not in contexts:
        raise HTTPException(status_code=404, detail="Contesto sconosciuto: registrarlo con POST /v1/contexts")


@app.get("/v1/contexts/{context_id}/model")
def model_status(context_id: str) -> dict:
    """Unità del modello cifrato ancora mancanti per il contesto: l'ospedale carica solo quelle."""
    _known_context(context_id)
    return _model_status(context_id)


@app.put("/v1/contexts/{context_id}/model/{layer}/{unit}")
async def upload_unit(context_id: str, layer: int, unit: int, request: Request) -> dict:
    """Riceve i cifrati di un'unità (pesi degli ingressi più bias) e li scrive su disco."""
    _known_context(context_id)
    if not (1 <= layer <= model.n_layers and 0 <= unit < model.widths[layer]):
        raise HTTPException(status_code=404, detail=f"Unità inesistente: strato {layer}, unità {unit}")
    data = await request.body()
    try:
        blobs = unpack_blobs(data)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if len(blobs) != model.ciphertexts_per_unit(layer):
        raise HTTPException(status_code=400, detail=f"Attesi {model.ciphertexts_per_unit(layer)} cifrati, "
                                                    f"ricevuti {len(blobs)}")
    store.put(context_id, layer, unit, data)
    stored = len(store.present(context_id))
    if stored in (1, len(model.units)):  # registro sintetico: la prima e l'ultima unità
        _log("pesi cifrati del modello", blobs[0], context_id=context_id, ciphertexts=len(blobs),
             total_bytes=len(data), units_stored=stored, units_expected=len(model.units))
    return {"stored": stored, "expected": len(model.units)}


def _run(ev: Evaluation, blobs: list[bytes]) -> None:
    ev.status, ev.started = "in corso", time.time()

    def progress(done: int, total: int, stage: str) -> None:
        ev.done, ev.total, ev.stage = done, total, stage

    try:
        ev.total = model.total_cost
        out = model.evaluate(contexts[ev.context_id], ev.context_id, blobs, progress)
        ev.result = pack_blobs(out)
        ev.status = "completata"
    except Exception as exc:  # noqa: BLE001
        ev.status, ev.error = "errore", str(exc)
    finally:
        ev.finished = time.time()


@app.post("/v1/evaluations", status_code=202)
async def submit(request: Request, context_id: str = Query(...)) -> dict:
    if context_id not in contexts:
        raise HTTPException(status_code=404, detail="Contesto sconosciuto: registrarlo con POST /v1/contexts")
    if model.missing(context_id):
        raise HTTPException(status_code=409, detail="Modello cifrato non caricato per questo contesto: "
                                                    "caricarlo con PUT /v1/contexts/{id}/model/{strato}/{unità}")
    data = await request.body()
    try:
        blobs = unpack_blobs(data)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if len(blobs) != model.n_inputs:
        raise HTTPException(status_code=400, detail=f"Attesi {model.n_inputs} cifrati, ricevuti {len(blobs)}")
    ev = Evaluation(id=uuid.uuid4().hex[:12], context_id=context_id, n_inputs=len(blobs), upload_bytes=len(data))
    evaluations[ev.id] = ev
    _log("cifrati in ingresso", blobs[0], evaluation_id=ev.id, ciphertexts=len(blobs), total_bytes=len(data))
    executor.submit(_run, ev, blobs)
    return {"evaluation_id": ev.id}


@app.get("/v1/evaluations/{evaluation_id}")
def status(evaluation_id: str) -> dict:
    ev = evaluations.get(evaluation_id)
    if ev is None:
        raise HTTPException(status_code=404, detail="Valutazione sconosciuta")
    return ev.public()


@app.get("/v1/evaluations/{evaluation_id}/result")
def result(evaluation_id: str) -> Response:
    ev = evaluations.get(evaluation_id)
    if ev is None:
        raise HTTPException(status_code=404, detail="Valutazione sconosciuta")
    if ev.status != "completata" or ev.result is None:
        raise HTTPException(status_code=409, detail=f"Valutazione non completata ({ev.status})")
    blobs = unpack_blobs(ev.result)
    _log("cifrati in uscita", blobs[0], evaluation_id=ev.id, ciphertexts=len(blobs), total_bytes=len(ev.result),
         eval_s=round((ev.finished or 0) - (ev.started or 0), 2))
    return Response(content=ev.result, media_type="application/octet-stream")


@app.get("/v1/audit")
def get_audit(limit: int = 50) -> list[dict]:
    return list(audit)[:limit]
