"""Configuration centrale de l'application (chemins, constantes, seuils)."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MODELS_DIR = ROOT / "digital_twin_models"      # dossier sauvegardé par ton notebook
# Jeu rejoué : d'abord test_profiles.csv (les 11 profils de test du notebook), sinon le dataset complet.
MOTOR_CSV = next((p for p in (ROOT / "data" / "test_profiles.csv", ROOT / "data" / "measures_v2.csv") if p.exists()),
                 ROOT / "data" / "measures_v2.csv")

LOOKBACK, HORIZON, FS_HZ = 60, 10, 2            # 10 observations à 2 Hz = 5 s
HORIZON_S = HORIZON / FS_HZ

FEATURES = ["u_q", "coolant", "stator_winding", "u_d", "stator_tooth", "motor_speed",
            "i_d", "i_q", "pm", "stator_yoke", "ambient", "torque"]
TARGETS = ["pm", "stator_winding", "stator_tooth", "stator_yoke"]
LABELS = {"pm": "Aimants (pm)", "stator_winding": "Bobinage stator",
          "stator_tooth": "Dents du stator", "stator_yoke": "Culasse du stator"}

# Seuils thermiques (°C) : HYPOTHÈSES DE DÉPART, à valider avec la classe d'isolation réelle.
THERMAL_LIMITS = {"pm": (100, 120), "stator_winding": (100, 120),
                  "stator_tooth": (90, 110), "stator_yoke": (80, 100)}   # (attention, critique)

BEARINGS = ["Roulement 1", "Roulement 2", "Roulement 3", "Roulement 4"]
