"""API du jumeau numérique + service du frontend."""
import threading, json, warnings
from functools import lru_cache
from pathlib import Path
import numpy as np
from fastapi import FastAPI, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from backend.core.config import (TARGETS, LABELS, LOOKBACK, HORIZON, HORIZON_S, FS_HZ, THERMAL_LIMITS, BEARINGS)
from backend.core.data import load_replay, list_profiles
from backend.core import thermal
from backend.core import bearings as bear
from backend.core.bearings import SCENARIOS, STATE, bearing_states
from backend.core.status import overall, thermal_level, LEVELS

warnings.filterwarnings("ignore", message="X does not have valid feature names")
warnings.filterwarnings("ignore", message=".*InconsistentVersionWarning.*")
FRONT = Path(__file__).resolve().parents[1] / "frontend"
app = FastAPI(title="Jumeau numérique du moteur")


@app.middleware("http")
async def no_cache(request, call_next):
    """Évite qu'un ancien frontend reste en cache dans le navigateur."""
    r = await call_next(request)
    r.headers["Cache-Control"] = "no-store"
    return r


@app.get("/api/meta")
def meta(profile: int | None = None):
    df, source = load_replay(profile)
    return dict(source=source, mode=thermal.mode(), profiles=list_profiles(), n=len(df), lookback=LOOKBACK,
                horizon=HORIZON, horizon_s=HORIZON_S, fs=FS_HZ, targets=TARGETS, labels=LABELS,
                limits=THERMAL_LIMITS, scenarios=list(SCENARIOS), bearings=BEARINGS, levels=LEVELS)


def _pos(df, pos):
    return int(min(max(pos, LOOKBACK - 1), len(df) - 1))


@app.get("/api/state")
def state(profile: int | None = None, pos: int = 900, scenario: str = "Sain"):
    df, source = load_replay(profile)
    pos = _pos(df, pos)
    pred = dict(zip(TARGETS, thermal.predict_batch(df, [pos])[0].tolist()))
    frac = (pos - (LOOKBACK - 1)) / max(1, len(df) - 1 - (LOOKBACK - 1))
    codes, b_time = bearing_states(scenario if scenario in SCENARIOS else "Sain", frac)
    level, alerts = overall(pred, codes)
    win = df.iloc[pos - LOOKBACK + 1: pos + 1]
    temps = {n: dict(now=float(win[n].iloc[-1]), pred=pred[n], level=thermal_level(n, pred[n])) for n in TARGETS}
    return dict(pos=pos, time_s=pos / FS_HZ, level=level, source=source, mode=thermal.mode(),
                alerts=[dict(level=lv, text=t) for lv, t in alerts], temps=temps,
                window=dict(t=[(i - (LOOKBACK - 1)) / FS_HZ for i in range(LOOKBACK)],
                            **{n: win[n].round(3).tolist() for n in TARGETS}),
                bearings=[dict(name=BEARINGS[i], code=c, state=STATE[c]) for i, c in enumerate(codes)], bearing_time=b_time)


@app.get("/api/thermal")
def thermal_series(profile: int | None = None, pos: int = 900, target: str = "stator_winding",
                   span: int = Query(600, ge=60, le=3000)):
    df, _ = load_replay(profile)
    target = target if target in TARGETS else "stator_winding"
    end = min(_pos(df, pos), len(df) - 1 - HORIZON)          # dernier instant dont le futur est connu
    start = max(LOOKBACK - 1, end - span)
    idx = np.arange(start, end + 1)
    pred = thermal.predict_batch(df, idx)[:, TARGETS.index(target)]
    actual = df[target].to_numpy()[idx + HORIZON]
    persist = df[target].to_numpy()[idx]
    mae = lambda p: float(np.mean(np.abs(actual - p)))
    rmse = lambda p: float(np.sqrt(np.mean((actual - p) ** 2)))
    return dict(target=target, label=LABELS[target], mode=thermal.mode(), n=len(idx),
                t=((idx + HORIZON) / FS_HZ).round(2).tolist(), actual=actual.round(3).tolist(),
                pred=pred.round(3).tolist(), persistence=persist.round(3).tolist(),
                error=(pred - actual).round(3).tolist(),
                metrics=dict(model=dict(mae=mae(pred), rmse=rmse(pred)),
                             persistence=dict(mae=mae(persist), rmse=rmse(persist)),
                             max_error=float(np.max(np.abs(actual - pred)))))


@app.get("/api/anomalies")
def anomalies(essai: int = 2, pos: int = 900, profile: int | None = None):
    """Rejeu des scores roulements (essai NASA IMS) ; la position suit le curseur de rejeu global."""
    if essai not in (1, 2, 3) or not bear.available(essai):
        return dict(available=False)
    df, _ = load_replay(profile)
    pos = _pos(df, pos)
    frac = (pos - (LOOKBACK - 1)) / max(1, len(df) - 1 - (LOOKBACK - 1))
    d = bear.load(essai); i = bear.index_from_frac(essai, frac)
    codes = bear.codes_at(essai, i)
    cur = [dict(roulement=b + 1, code=codes[b], state=STATE[codes[b]],
                score_ae=None if not np.isfinite(d["ae"][i, b]) else round(float(d["ae"][i, b]), 3),
                score_if=None if not np.isfinite(d["iff"][i, b]) else round(float(d["iff"][i, b]), 3),
                alarme_ae=bool(d["al_ae"][i, b]) and not bear.learning(essai, i), alarme_if=bool(d["al_if"][i, b]) and not bear.learning(essai, i)) for b in range(4)]
    mets, early = bear.tables(essai)
    return dict(available=True, essai=essai, n=d["n"], index=i, instant=d["instants"][i], periode=d["periode"][i],
                start=d["instants"][0], end=d["instants"][-1], current=cur, faults=d["faults"],
                series=bear.series(essai), metrics=mets, early=early,
                dataset=d["info"]["dataset"], seuils=d["info"]["seuils"], persistance=d["info"]["persistance"])

@app.get("/api/simulate")
def simulate(profile: int | None = None, pos: int = 900, coolant: float = 0.0, ambient: float = 0.0,
             speed: float = 100.0, torque: float = 100.0, steps: int = Query(20, ge=1, le=60), coupled: bool = True):
    """Analyse de sensibilité : on modifie les entrées des `steps` derniers pas de la fenêtre, puis on re-prédit à +5 s.
    coolant/ambient : décalage en °C ; speed/torque : facteur en %. coupled : le couple entraîne aussi i_d, i_q ; la vitesse u_q."""
    df, _ = load_replay(profile)
    pos = _pos(df, pos)
    w = df.iloc[pos - LOOKBACK + 1: pos + 1].copy().reset_index(drop=True)
    base = thermal.predict_batch(w, [LOOKBACK - 1])[0]
    x, sl = w.copy(), w.index[-steps:]
    x.loc[sl, "coolant"] += coolant
    x.loc[sl, "ambient"] += ambient
    x.loc[sl, "motor_speed"] *= speed / 100
    cols = ["torque", "i_q", "i_d"] if coupled else ["torque"]
    for c in cols:
        x.loc[sl, c] *= torque / 100
    if coupled:
        x.loc[sl, "u_q"] *= speed / 100
    sim = thermal.predict_batch(x, [LOOKBACK - 1])[0]
    rows = [dict(name=t, now=float(w[t].iloc[-1]), base=float(base[i]), sim=float(sim[i]), delta=float(sim[i] - base[i]),
                 level_base=thermal_level(t, float(base[i])), level_sim=thermal_level(t, float(sim[i])))
            for i, t in enumerate(TARGETS)]
    last = w.iloc[-1]
    return dict(rows=rows, mode=thermal.mode(), time_s=pos / FS_HZ,
                inputs=dict(coolant=float(last.coolant), ambient=float(last.ambient), motor_speed=float(last.motor_speed), torque=float(last.torque)))


@lru_cache(maxsize=16)
def _history(profile, essai):
    df, _ = load_replay(profile)
    idx = np.arange(LOOKBACK - 1, len(df), 20)                    # 1 point toutes les 10 s
    pred = thermal.predict_batch(df, idx)
    meas = df[TARGETS].to_numpy()[idx]
    events = []
    for j, t in enumerate(TARGETS):
        prev = 0
        for k, v in enumerate(pred[:, j]):
            lv = thermal_level(t, float(v))
            if lv != prev:
                events.append(dict(time_s=float(idx[k] / FS_HZ), source="Thermique", level=lv,
                                   text=f"{LABELS[t]} : {LEVELS[prev].lower()} → {LEVELS[lv].lower()} (prévu {v:.1f} °C)"))
                prev = lv
    b_events = []
    if bear.available(essai):
        d = bear.load(essai)
        for b in range(4):
            c = d["al_ae"][:, b].astype(int) + d["al_if"][:, b].astype(int)
            c = np.where(np.isin(d["periode"], ["train", "validation"]), 0, c)
            for thr, txt in ((1, "premier détecteur en alarme"), (2, "défaut confirmé (deux détecteurs)")):
                hit = np.where(c >= thr)[0]
                if len(hit):
                    b_events.append(dict(time=d["instants"][hit[0]], roulement=b + 1, level=1 if thr == 1 else 2, text=txt))
        b_events.sort(key=lambda e: e["time"])
    return dict(t=(idx / FS_HZ).tolist(), measured={t: meas[:, i].round(2).tolist() for i, t in enumerate(TARGETS)},
                predicted={t: pred[:, i].round(2).tolist() for i, t in enumerate(TARGETS)},
                events=sorted(events, key=lambda e: e["time_s"])[:60], bearing_events=b_events)


@app.get("/api/history")
def history(profile: int | None = None, essai: int = 2):
    h = _history(profile, essai)
    return dict(h, limits=THERMAL_LIMITS, labels=LABELS, mode=thermal.mode(), essai=essai)

_EVAL = {"status": "idle"}


def _run_eval():
    try:
        errs_m, errs_p = [], []
        profs = list_profiles()
        for p in profs:
            df, _ = load_replay(p)
            idx = np.arange(LOOKBACK - 1, len(df) - HORIZON)
            pred = thermal.predict_batch(df, idx)
            arr = df[TARGETS].to_numpy()
            errs_m.append(pred - arr[idx + HORIZON]); errs_p.append(arr[idx] - arr[idx + HORIZON])
        M, P = np.vstack(errs_m), np.vstack(errs_p)
        f = lambda E: [dict(mae=float(np.abs(E[:, i]).mean()), rmse=float(np.sqrt((E[:, i] ** 2).mean()))) for i in range(len(TARGETS))]
        fm, fp = f(M), f(P)
        _EVAL.update(status="done", mode=thermal.mode(), n=int(len(M)), n_profiles=len(profs),
                     rows=[dict(target=t, label=LABELS[t], model=fm[i], persistence=fp[i]) for i, t in enumerate(TARGETS)])
    except Exception as e:
        _EVAL.update(status="error", error=str(e))


@app.get("/api/evaluation")
def evaluation():
    """Évaluation sur tous les profils rejoués (calcul unique en arrière-plan)."""
    if _EVAL["status"] == "idle":
        _EVAL["status"] = "computing"
        threading.Thread(target=_run_eval, daemon=True).start()
    return _EVAL


@app.get("/")
def index():
    return FileResponse(FRONT / "index.html")


app.mount("/", StaticFiles(directory=FRONT), name="static")
