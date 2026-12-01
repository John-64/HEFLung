"""Forward in chiaro, standardizzazione e passo di simulazione."""

import numpy as np
import pytest

from heflung.simulator import Scenario, Simulation


def test_forward_riferimento(artifacts, model):
    f = model(artifacts.reference_X)
    np.testing.assert_allclose(f, artifacts.reference_f, atol=1e-9, rtol=0)


def test_standardizzazione_andata_ritorno(artifacts, space):
    for patient in artifacts.demo_patients.values():
        X = space.standardize([patient])[0]
        for j, col in enumerate(space.features):
            back = space.to_physical(col, float(X[j]))
            if col in space.binary or abs(X[j]) < space.clip_z:
                assert abs(back - patient[col]) <= 1e-4 * max(1.0, abs(patient[col]))


def test_binarie_invariate(artifacts, space):
    patient = next(iter(artifacts.demo_patients.values()))
    X = space.standardize([patient])[0]
    for col in space.binary:
        assert X[space.features.index(col)] == patient[col]


def test_clipping(artifacts, space):
    patient = dict(next(iter(artifacts.demo_patients.values())))
    patient["age"] = 10_000
    X = space.standardize([patient])[0]
    assert X[space.features.index("age")] == space.clip_z


def test_indici_derivati():
    from heflung.features import FeatureSpace
    row = {"vt_obs": 450.0, "pip": 25.0, "peep_prev": 5.0, "minute_volume": 9.0}
    FeatureSpace.update_derived(row)
    assert row["cdyn"] == 22.5 and row["rr_eff"] == 20.0
    row = {"vt_obs": 450.0, "pip": 5.5, "peep_prev": 5.0, "minute_volume": 9.0}
    FeatureSpace.update_derived(row)
    assert row["cdyn"] == 150.0  # max(pip - peep, 2) = 2, poi clip a 150


def test_passo_di_simulazione(artifacts, space, model):
    start = space.prepare_start(next(iter(artifacts.demo_patients.values())))
    action = {"peep": start["peep_prev"] + 2, "vt": start["vt_prev"], "rr_set": start["rr_set_prev"], "gap_h": 2.0}
    sim = Simulation(space, start, [Scenario("A", [action]), Scenario("B", [action, action])])
    b = sim.batch(0)
    _, _, s_next = space.predict(b.rows, model)
    sim.advance(b, s_next)
    new = sim.current["A"]
    assert new["has_lag"] == 1.0 and new["lag_gap_h"] == 2.0
    assert new["hours_from_icu_admission"] == start["hours_from_icu_admission"] + 2.0
    assert new["peep_prev"] == action["peep"]
    for j, v in enumerate(space.state):
        assert new[f"{v}_lag"] == start[v]
        assert new[v] == s_next[0][j]
    # Scenari identici al primo passo producono la stessa previsione: il batch non mescola le righe.
    np.testing.assert_array_equal(s_next[0], s_next[1])
    sim.advance(sim.batch(1), space.predict(sim.batch(1).rows, model)[2])
    assert sim.hours == {"A": 2.0, "B": 4.0}


def test_gap_fuori_intervallo(artifacts, space):
    import pytest
    start = space.prepare_start(next(iter(artifacts.demo_patients.values())))
    with pytest.raises(ValueError, match="Δt"):
        Simulation(space, start, [Scenario("A", [{"peep": 5, "vt": 400, "rr_set": 16, "gap_h": 8}])])



def test_misura_reale_aggiorna_lo_stato(artifacts, space, model):
    start = space.prepare_start(next(iter(artifacts.demo_patients.values())))
    action = {"peep": start["peep_prev"], "vt": start["vt_prev"], "rr_set": start["rr_set_prev"], "gap_h": 4.0}
    row = space.with_action(start, action)
    measured = [row[v] + 1.0 for v in space.state]
    new = space.successor(row, measured)
    for v in space.state:
        assert new[v] == row[v] + 1.0
        assert new[f"{v}_lag"] == start[v]
    assert new["has_lag"] == 1.0 and new["lag_gap_h"] == 4.0
    assert new["hours_from_icu_admission"] == start["hours_from_icu_admission"] + 4.0
    # Con lo stato previsto si ottiene la stessa transizione della simulazione.
    _, _, s_pred = space.predict([row], model)
    pred = space.successor(row, s_pred[0])
    assert all(pred[v] == pytest.approx(s_pred[0][j]) for j, v in enumerate(space.state))
