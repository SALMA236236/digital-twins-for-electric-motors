"""Prédiction thermique à +5 s : Residual LSTM sauvegardé si disponible, sinon extrapolation de démo."""
import json
from functools import lru_cache
import numpy as np
from numpy.lib.stride_tricks import sliding_window_view
from backend.core.config import MODELS_DIR, LOOKBACK, HORIZON, TARGETS

MODEL_FILE = MODELS_DIR / "residual_lstm_multi.keras"


@lru_cache(maxsize=1)
def _load():
    try:
        import joblib
        from tensorflow import keras
        model = keras.models.load_model(MODEL_FILE)
        sx = joblib.load(MODELS_DIR / "scaler_X.pkl")
        sy = joblib.load(MODELS_DIR / "scaler_y_multi.pkl")
        sd = joblib.load(MODELS_DIR / "scaler_delta_multi.pkl")
        cfg = json.loads((MODELS_DIR / "config.json").read_text())
        return dict(model=model, sx=sx, sy=sy, sd=sd, feats=cfg["feature_cols"], tgts=cfg["target_cols"]), \
            "Residual LSTM multivarié (modèle entraîné)"
    except Exception:
        return None, "Extrapolation simple (démo, modèle non trouvé)"


def mode() -> str:
    return _load()[1]


def predict_batch(df, idx):
    """Prédit les 4 températures à +HORIZON pour chaque instant idx (fin de fenêtre). Sortie (n, 4), ordre TARGETS."""
    idx = np.asarray(idx)
    art, _ = _load()
    if art is None:
        w = df[TARGETS].to_numpy()
        slope = (w[idx] - w[idx - 10]) / 10
        return w[idx] + 0.6 * slope * HORIZON
    scaled = art["sx"].transform(df[art["feats"]].to_numpy()).astype("float32")
    wins = sliding_window_view(scaled, LOOKBACK, axis=0).transpose(0, 2, 1)[idx - (LOOKBACK - 1)]
    delta = art["sd"].inverse_transform(art["model"].predict(wins, batch_size=512, verbose=0)) * art["sy"].scale_
    last = df[art["tgts"]].to_numpy()[idx]
    out = last + delta                                    # T_last + ΔT (°C)
    return out[:, [art["tgts"].index(t) for t in TARGETS]]
