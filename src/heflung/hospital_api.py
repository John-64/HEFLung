"""API dell'ospedale: possiede dati, pesi e chiave segreta, esegue la simulazione cifrata e serve l'interfaccia.

Al primo utilizzo con una data chiave l'ospedale cifra i pesi del modello e li affida al server, che non li ha in
chiaro. A ogni passo la stessa previsione viene ricalcolata in chiaro, solo per riportare lo scarto introdotto da CKKS.
"""

from __future__ import annotations

import hashlib
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor

import httpx
import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException
from pydantic import BaseModel, Field

from . import config
from .artifacts import load_artifacts, load_results
from .crypto.client import CKKSClient
from .crypto.wire import pack_blobs, unpack_blobs
from .features import MAX_GAP_H, MIN_GAP_H, FeatureSpace
from .labels import EXTRA_UNITS, label_for
from .model import PlainModel
from .simulator import Scenario, Simulation

SERVER_URL = config.server_url()
MAX_ENCRYPTED_STEPS = int(config.get("HEFLUNG_MAX_ENCRYPTED_STEPS", "8"))
MAX_SCENARIOS = 4
PREVIEW_BYTES = 64

artifacts = load_artifacts()
space = FeatureSpace(artifacts)
plain = PlainModel(artifacts.weights, artifacts.biases)
reference_error = float(np.abs(plain(artifacts.reference_X) - artifacts.reference_f).max())


# Chiave segreta caricata (o generata) all'avvio, in background; resta in questa cartella e non lascia mai il processo.
KEY_DIR = config.get_path("HEFLUNG_KEY_DIR", config.REPO_ROOT / ".heflung" / "hospital")
_client: CKKSClient | None = None
_client_ready = threading.Event()
_client_error: str | None = None


def _weights_tag() -> str:
    """Impronta dei pesi: cambiando il modello cambia la chiave, e il server riceve il nuovo modello cifrato."""
    h = hashlib.sha256()
    for array in (*artifacts.weights, *artifacts.biases):
        h.update(np.ascontiguousarray(array, dtype=np.float64).tobytes())
    return h.hexdigest()


def _make_client() -> None:
    global _client, _client_error
    try:
        _client = CKKSClient.persistent(artifacts.ckks, KEY_DIR, _weights_tag())
    except Exception as exc:  # noqa: BLE001
        _client_error = str(exc)
    finally:
        _client_ready.set()


threading.Thread(target=_make_client, daemon=True).start()
executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="cifrata")
runs: dict[str, dict] = {}
_registered: dict[str, str] = {}  # impronta del contesto pubblico -> context_id sul server
_last_step_s: float = 90.0  # durata dell'ultimo passo cifrato, usata per stimare i tempi nell'interfaccia

app = FastAPI(title="HEFLung - ospedale", description="Client del protocollo CKKS e backend dell'interfaccia.")
app.add_middleware(CORSMiddleware, allow_origins=[f"http://{h}:{config.get('HEFLUNG_WEB_DEV_PORT', '5173')}" for h in ("localhost", "127.0.0.1")],
                   allow_methods=["*"], allow_headers=["*"])


# Modelli delle richieste

class Step(BaseModel):
    peep: float
    vt: float
    rr_set: float
    gap_h: float = Field(ge=MIN_GAP_H, le=MAX_GAP_H)


class ScenarioIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    steps: list[Step] = Field(min_length=1, max_length=48)


class SimulationIn(BaseModel):
    start: dict[str, float]
    scenarios: list[ScenarioIn] = Field(min_length=1, max_length=MAX_SCENARIOS)


class PatientIn(BaseModel):
    values: dict[str, float]


class ObservationIn(BaseModel):
    """Controllo reale: impostazioni applicate dall'ultimo controllo, intervallo trascorso e stato misurato."""

    start: dict[str, float]
    peep: float
    vt: float
    rr_set: float
    gap_h: float = Field(ge=MIN_GAP_H, le=MAX_GAP_H)
    state: dict[str, float]


def _build(body: SimulationIn) -> Simulation:
    try:
        start = space.prepare_start(body.start)
        scenarios = [Scenario(s.name, [st.model_dump() for st in s.steps]) for s in body.scenarios]
        return Simulation(space, start, scenarios)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


# Metadati

@app.get("/api/meta")
def meta() -> dict:
    schema = artifacts.schema
    groups = {k: schema.get(k, []) for k in ("context", "time", "previous_state", "previous_actions",
                                               "actions", "state", "derived")}
    columns = sorted(set(space.features) | {"vt_per_pbw"})
    variables = {c: {**label_for(c), "unit": schema.get("units", {}).get(c) or EXTRA_UNITS.get(c, ""),
                     "range": space.ranges.get(c), "binary": c in space.binary} for c in columns}
    return {
        "features": space.features, "state": space.state, "actions": space.actions, "targets": space.targets,
        "groups": groups, "variables": variables,
        "demo_patients": artifacts.demo_patients,
        "model": {"source_model": artifacts.model_config.get("source_model"),
                  "widths": [len(space.features), *artifacts.model_config["hidden"], len(space.targets)],
                  "n_params": artifacts.n_params, "encrypted_weights": True,
                  "residual": artifacts.model_config.get("residual")},
        "ckks": artifacts.ckks, "packing": artifacts.inference_config.get("packing"),
        "intermediate_max_abs": artifacts.inference_config.get("intermediate_max_abs", {}),
        "checks": [*artifacts.checks, {"verifica": "forward in chiaro sui riferimenti",
                                       "esito": reference_error < 1e-9, "dettaglio": f"scarto massimo {reference_error:.1e}"}],
        "limits": {"min_gap_h": MIN_GAP_H, "max_gap_h": MAX_GAP_H, "max_scenarios": MAX_SCENARIOS,
                   "max_encrypted_steps": MAX_ENCRYPTED_STEPS, "estimated_step_s": _last_step_s},
        "client": {"ready": _client_ready.is_set() and _client is not None, "error": _client_error},
    }


@app.post("/api/patient/prepare")
def prepare(body: PatientIn) -> dict:
    try:
        row = space.prepare_start(body.values)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {"row": row, "warnings": space.check_start(row)}


@app.post("/api/patient/observe")
def observe(body: ObservationIn) -> dict:
    """Confronta una misura reale con la previsione del modello e costruisce il nuovo stato del paziente.
    """
    try:
        missing = [v for v in space.state if v not in body.state]
        if missing:
            raise ValueError(f"Valori misurati mancanti per: {', '.join(missing)}")
        start = space.prepare_start(body.start)
        action = {"peep": body.peep, "vt": body.vt, "rr_set": body.rr_set, "gap_h": body.gap_h}
        row = space.with_action(start, action)
        _, _, s_pred = space.predict([row], plain)
        measured = [float(body.state[v]) for v in space.state]
        predicted = space.successor(row, s_pred[0])
        new = space.successor(row, measured)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    cols = [*space.state, "cdyn", "rr_eff"]
    warnings = [*space.check_start(new), *space.check_action(action, start["pbw_kg"], "impostazioni applicate")]
    return {
        "row": {c: new[c] for c in space.features},
        "measured": {c: new[c] for c in cols},
        "predicted": {c: predicted[c] for c in cols},
        "warnings": warnings,
    }


# Simulazione cifrata

def _client_or_fail() -> CKKSClient:
    _client_ready.wait(timeout=60)
    if _client is None:
        raise RuntimeError(f"Contesto CKKS non disponibile: {_client_error}")
    return _client


def _ensure_context(http: httpx.Client, client: CKKSClient, run: dict, force: bool = False) -> str:
    fingerprint = client.public_context_fingerprint()
    if not force and fingerprint in _registered:
        return _registered[fingerprint]
    data = client.public_context()
    run["phase"] = "invio del contesto pubblico"
    t0 = time.perf_counter()
    resp = http.post(f"{SERVER_URL}/v1/contexts", content=data,
                     headers={"Content-Type": "application/octet-stream"})
    resp.raise_for_status()
    run["context"] = {"bytes": len(data), "upload_s": time.perf_counter() - t0, "secret_key": False,
                      "sha256": fingerprint[:16], "context_id": resp.json()["context_id"]}
    _registered[fingerprint] = resp.json()["context_id"]
    return _registered[fingerprint]


def _ensure_model(http: httpx.Client, client: CKKSClient, run: dict, context_id: str) -> None:
    """Cifra e carica sul server le unità del modello che mancano (tutte, al primo utilizzo con questa chiave)."""
    resp = http.get(f"{SERVER_URL}/v1/contexts/{context_id}/model")
    resp.raise_for_status()
    status = resp.json()
    missing = [tuple(u) for u in status["missing"]]
    if not missing:
        return
    total, already = status["expected"], status["expected"] - len(missing)
    stats = {"units": len(missing), "ciphertexts": 0, "bytes": 0, "encrypt_s": 0.0, "upload_s": 0.0}
    run["phase"] = "cifratura e invio del modello"
    run["setup"] = {"done": already, "total": total}
    for layer, unit in missing:
        values = np.append(artifacts.weights[layer - 1][unit], artifacts.biases[layer - 1][unit])
        t0 = time.perf_counter()
        payload = pack_blobs(client.encrypt_constants(values))
        stats["encrypt_s"] += time.perf_counter() - t0
        t0 = time.perf_counter()
        resp = http.put(f"{SERVER_URL}/v1/contexts/{context_id}/model/{layer}/{unit}", content=payload,
                        headers={"Content-Type": "application/octet-stream"})
        resp.raise_for_status()
        stats["upload_s"] += time.perf_counter() - t0
        stats["ciphertexts"] += len(values)
        stats["bytes"] += len(payload)
        run["setup"] = {"done": run["setup"]["done"] + 1, "total": total}
    run["model"] = stats


def _prepare(http: httpx.Client, client: CKKSClient, run: dict, force: bool = False) -> str:
    """Contesto pubblico registrato e modello cifrato completo sul server; restituisce l'id del contesto."""
    context_id = _ensure_context(http, client, run, force=force)
    try:
        _ensure_model(http, client, run, context_id)
    except httpx.HTTPStatusError as exc:
        if force or exc.response.status_code != 404:  # 404: il server è stato riavviato e non conosce più il contesto
            raise
        context_id = _ensure_context(http, client, run, force=True)
        _ensure_model(http, client, run, context_id)
    return context_id


def _execute(run_id: str, sim: Simulation) -> None:
    global _last_step_s
    run = runs[run_id]
    try:
        run["status"], run["phase"] = "in corso", "generazione delle chiavi"
        client = _client_or_fail()
        with httpx.Client(timeout=httpx.Timeout(600.0, connect=5.0)) as http:
            context_id = _prepare(http, client, run)
            for step in range(sim.n_steps):
                run["step"] = step + 1
                metrics: dict = {"step": step + 1}
                batch = sim.batch(step)
                metrics["transitions"] = len(batch.rows)

                run["phase"] = "standardizzazione e cifratura"
                t0 = time.perf_counter()
                X = space.standardize(batch.rows)
                encrypted = client.encrypt_columns(X)
                payload = pack_blobs(encrypted)
                metrics["encrypt_s"] = time.perf_counter() - t0
                metrics["ciphertexts_in"] = len(encrypted)
                metrics["upload_bytes"] = len(payload)
                metrics["plain_bytes"] = int(X.nbytes)
                metrics["preview_in"] = encrypted[0][:PREVIEW_BYTES].hex()
                metrics["sha256_in"] = hashlib.sha256(encrypted[0]).hexdigest()[:16]

                run["phase"] = "invio dei cifrati"
                t0 = time.perf_counter()
                resp = http.post(f"{SERVER_URL}/v1/evaluations", params={"context_id": context_id},
                                 content=payload, headers={"Content-Type": "application/octet-stream"})
                if resp.status_code in (404, 409):  # server riavviato o dati rimossi: contesto e modello di nuovo
                    context_id = _prepare(http, client, run, force=True)
                    resp = http.post(f"{SERVER_URL}/v1/evaluations", params={"context_id": context_id},
                                     content=payload, headers={"Content-Type": "application/octet-stream"})
                resp.raise_for_status()
                metrics["upload_s"] = time.perf_counter() - t0
                evaluation_id = resp.json()["evaluation_id"]

                run["phase"] = "valutazione omomorfica sul server"
                while True:
                    st = http.get(f"{SERVER_URL}/v1/evaluations/{evaluation_id}").json()
                    run["server"] = {"done": st["done"], "total": st["total"], "stage": st["stage"],
                                     "elapsed_s": st.get("eval_s")}
                    if st["status"] == "completata":
                        metrics["server_eval_s"] = st["eval_s"]
                        break
                    if st["status"] == "errore":
                        raise RuntimeError(f"Errore sul server: {st['error']}")
                    time.sleep(0.4)

                run["phase"] = "ricezione e decifratura"
                t0 = time.perf_counter()
                resp = http.get(f"{SERVER_URL}/v1/evaluations/{evaluation_id}/result")
                resp.raise_for_status()
                out_blobs = unpack_blobs(resp.content)
                metrics["download_bytes"] = len(resp.content)
                metrics["ciphertexts_out"] = len(out_blobs)
                metrics["preview_out"] = out_blobs[0][:PREVIEW_BYTES].hex()
                f_ckks = client.decrypt_columns(out_blobs, n_rows=len(batch.rows))
                metrics["decrypt_s"] = time.perf_counter() - t0

                # Confronto con l'inferenza in chiaro sugli stessi ingressi standardizzati.
                f_plain = plain(X)
                s_ckks = space.next_state(X, f_ckks)
                s_plain = space.next_state(X, f_plain)
                metrics["max_abs_err_std"] = float(np.abs(f_ckks - f_plain).max())
                metrics["mean_abs_err_std"] = float(np.abs(f_ckks - f_plain).mean())
                metrics["comparison"] = [
                    {"scenario": name, **{v: {"cifrato": float(s_ckks[i, j]), "chiaro": float(s_plain[i, j])}
                                          for j, v in enumerate(space.state)}}
                    for i, name in enumerate(batch.scenarios)
                ]
                metrics["total_s"] = (metrics["encrypt_s"] + metrics["upload_s"] + metrics["server_eval_s"]
                                      + metrics["decrypt_s"])
                _last_step_s = metrics["total_s"]
                sim.advance(batch, s_ckks)
                run["records"] = sim.records
                run["steps"].append(metrics)
        run["status"], run["phase"] = "completata", "completata"
    except httpx.ConnectError:
        run["status"], run["error"] = "errore", f"Server del fornitore non raggiungibile su {SERVER_URL}"
    except Exception as exc:  # noqa: BLE001
        run["status"], run["error"] = "errore", str(exc)
    finally:
        run["finished"] = time.time()
        run["warnings"] = space.check_start(sim.start) + sim.warnings


@app.post("/api/encrypted-runs", status_code=202)
def start_encrypted(body: SimulationIn) -> dict:
    sim = _build(body)
    if sim.n_steps > MAX_ENCRYPTED_STEPS:
        raise HTTPException(status_code=422, detail=f"La modalità cifrata ammette al massimo {MAX_ENCRYPTED_STEPS} "
                                                    f"passi per scenario (circa 2 minuti ciascuno)")
    if any(r["status"] in ("in coda", "in corso") for r in runs.values()):
        raise HTTPException(status_code=409, detail="È già in corso una simulazione cifrata")
    run_id = uuid.uuid4().hex[:12]
    runs[run_id] = {"id": run_id, "status": "in coda", "phase": "in coda", "step": 0, "n_steps": sim.n_steps,
                    "scenarios": [s.name for s in sim.scenarios], "steps": [], "records": sim.records,
                    "server": None, "context": None, "setup": None, "model": None, "error": None, "started": time.time(), "finished": None,
                    "warnings": []}
    executor.submit(_execute, run_id, sim)
    return {"run_id": run_id}


@app.get("/api/encrypted-runs/{run_id}")
def encrypted_status(run_id: str) -> dict:
    run = runs.get(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="Simulazione cifrata sconosciuta")
    return {**run, "elapsed_s": (run["finished"] or time.time()) - run["started"]}


# Server del fornitore e risultati

def _model_status() -> dict:
    """Stato del modello cifrato sul server per la chiave dell'ospedale, mostrato nel pannello Stato.

    Stati: "attesa" (chiave non ancora pronta), "da_caricare", "caricamento" (in corso ora),
    "incompleto" (caricamento interrotto), "caricato", "sconosciuto" (server non interrogabile).
    """
    if not (_client_ready.is_set() and _client is not None):
        return {"state": "attesa", "done": 0, "total": 0}
    try:
        with httpx.Client(timeout=15.0) as http:
            for force in (False, True):
                context_id = _ensure_context(http, _client, {}, force=force)
                resp = http.get(f"{SERVER_URL}/v1/contexts/{context_id}/model")
                if resp.status_code != 404:  # 404: il server è stato riavviato e non conosce il contesto
                    break
            resp.raise_for_status()
            status = resp.json()
    except httpx.HTTPError:
        return {"state": "sconosciuto", "done": 0, "total": 0}
    total = status["expected"]
    done = total - len(status["missing"])
    uploading = any(r["status"] in ("in coda", "in corso") and r["phase"] == "cifratura e invio del modello"
                    for r in runs.values())
    state = ("caricato" if status["complete"] else "caricamento" if uploading
             else "da_caricare" if done == 0 else "incompleto")
    return {"state": state, "done": done, "total": total}


@app.get("/api/server")
def server_view() -> dict:
    """Stato del server, del modello cifrato che custodisce e registro di ciò che ha ricevuto e inviato."""
    try:
        with httpx.Client(timeout=3.0) as http:
            health = http.get(f"{SERVER_URL}/v1/health").json()
            log = http.get(f"{SERVER_URL}/v1/audit", params={"limit": 30}).json()
        return {"reachable": True, "url": SERVER_URL, "health": health, "audit": log, "model": _model_status()}
    except httpx.HTTPError as exc:
        return {"reachable": False, "url": SERVER_URL, "error": str(exc), "health": None, "audit": [], "model": None}


@app.get("/api/results")
def results() -> dict:
    return load_results()


# Interfaccia

class _WebApp(StaticFiles):
    """File dell'interfaccia compilata; gli indirizzi delle pagine (/simulazione, /privacy...) restituiscono index.html."""

    async def get_response(self, path: str, scope):
        try:
            return await super().get_response(path, scope)
        except StarletteHTTPException as exc:
            if exc.status_code != 404 or path.startswith("api/"):
                raise
            return await super().get_response("index.html", scope)


# In sviluppo l'interfaccia è servita da Vite: gli indirizzi dell'ospedale rimandano lì.
_dev_url = config.get("HEFLUNG_DEV_WEB_URL", "")
_dist = config.get_path("HEFLUNG_WEB_DIST", config.REPO_ROOT / "web" / "dist")
if _dev_url:
    @app.get("/{path:path}", include_in_schema=False)
    def _to_dev_server(path: str) -> RedirectResponse:
        return RedirectResponse(f"{_dev_url.rstrip('/')}/{path}")
elif (_dist / "index.html").is_file():
    app.mount("/", _WebApp(directory=_dist, html=True), name="web")
