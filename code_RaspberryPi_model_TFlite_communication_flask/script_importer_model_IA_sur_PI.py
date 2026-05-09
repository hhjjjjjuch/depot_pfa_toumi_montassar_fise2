
import time
import numpy as np
import joblib
import argparse
import logging
import os
import sys
import pandas as pd
import hmac as hmac_lib
import hashlib
import base64
import json as json_module
from flask import Flask, request, jsonify
from flask_cors import CORS
from Crypto.Cipher import AES  

# ─── Configuration ───────────────────────────────────────────────────────────
MODEL_PATH      = "can_intrusion_model.tflite"
SCALER_PATH     = "scaler.pkl"
ENCODER_PATH    = "label_encoder.pkl"
API_HOST        = "0.0.0.0"
API_PORT        = 5000
ALERT_THRESHOLD = 0.90

AES_KEY     = bytes.fromhex(
    os.environ.get(
        "AES_KEY",
        "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
    )
)
HMAC_SECRET = os.environ.get("HMAC_SECRET", "ma-cle-secrete-hmac-raspberry-pi-2024")

# ─── Logging ─────────────────────────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    handlers=[
        logging.FileHandler("can_api.log"),
        logging.StreamHandler(sys.stdout)
    ]
)
log = logging.getLogger(__name__)

# ─── Initialisation Flask ─────────────────────────────────────────────────────
app = Flask(__name__)
CORS(app)

# ─── Variables globales pour le modèle ───────────────────────────────────────
scaler        = None
label_encoder = None
interpreter   = None
input_details  = None
output_details = None
classes        = None
model_loaded   = False
feature_order  = None

# Statistiques
stats = {
    "total_predictions": 0,
    "normal_predictions": 0,
    "attack_predictions": 0,
    "alerts": 0,
    "start_time": time.time()
}




def is_encrypted_payload(body: dict) -> bool:
    """
    Détecte automatiquement si le payload est chiffré.
    Un payload chiffré contient exactement les champs iv, ciphertext, hmac.
    Ne dépend PAS du header X-Security (robuste aux proxies qui strippent les headers).
    """
    return (
        isinstance(body, dict) and
        "iv" in body and
        "ciphertext" in body and
        "hmac" in body
    )


def verify_hmac(iv: str, ciphertext: str, received_sig: str) -> bool:
    """
    Vérifie le HMAC-SHA256 sur la concaténation iv:ciphertext.
    Utilise hmac.compare_digest() pour résister aux timing attacks.
    """
    mac_input = f"{iv}:{ciphertext}".encode("utf-8")
    expected  = hmac_lib.new(
        HMAC_SECRET.encode("utf-8"),
        mac_input,
        hashlib.sha256
    ).hexdigest()
    return hmac_lib.compare_digest(expected, received_sig)


def aes_gcm_decrypt(iv_b64: str, ciphertext_b64: str) -> dict:
    """
    Déchiffre un payload AES-GCM 256 bits.
    Le ciphertext inclut le tag GCM (16 derniers octets, ajouté par le JS).
    Lève ValueError si le tag est invalide.
    """
    iv         = base64.b64decode(iv_b64)
    ciphertext = base64.b64decode(ciphertext_b64)

    # Le tag GCM occupe les 16 derniers octets
    tag        = ciphertext[-16:]
    ciphertext = ciphertext[:-16]

    cipher    = AES.new(AES_KEY, AES.MODE_GCM, nonce=iv)
    plaintext = cipher.decrypt_and_verify(ciphertext, tag)
    return json_module.loads(plaintext.decode("utf-8"))


def decrypt_and_verify(body: dict) -> dict:
    """
    Pipeline Encrypt-then-MAC complet :
      1. Vérifier HMAC sur (iv:ciphertext)  → PermissionError si invalide
      2. Déchiffrer AES-GCM                 → ValueError si tag GCM invalide
    Retourne le payload déchiffré (dict).
    """
    iv         = body.get("iv")
    ciphertext = body.get("ciphertext")
    received   = body.get("hmac")

    if not iv or not ciphertext or not received:
        raise KeyError("Champs 'iv', 'ciphertext' et 'hmac' requis dans le body")

    # Étape 1 — HMAC (toujours vérifier AVANT de déchiffrer)
    if not verify_hmac(iv, ciphertext, received):
        raise PermissionError("Signature HMAC invalide — trame rejetée")

    # Étape 2 — AES-GCM
    return aes_gcm_decrypt(iv, ciphertext)


def extract_can_id(data: dict):
    """
    Extrait le can_id depuis un payload de manière robuste.
    Supporte : can_id, arbitration_id (entier, float JSON, ou chaîne hex).
    Retourne l'entier can_id ou None si introuvable.
    """
    raw = data.get("can_id")
    if raw is None:
        raw = data.get("arbitration_id")
    if raw is None:
        return None
    if isinstance(raw, str):
        try:
            return int(raw, 16)
        except ValueError:
            return None
    return int(raw)  # gère aussi les float JSON (256.0 → 256)




def get_feature_order():
    return (
        ["can_id"] +
        [f"byte{i}" for i in range(8)] +
        ["byte_sum","byte_mean","byte_std","byte_max","byte_min",
         "byte_range","byte_median","byte_var","byte_skew","byte_kurt",
         "byte_zero","byte_ff","byte_nonzero","byte_unique","byte_entropy",
         "can_id_high","can_id_low","can_id_ones","can_id_log",
         "id_x_sum","id_x_entropy","id_x_ff","sum_x_entropy"] +
        [f"diff_{i}{i+1}" for i in range(7)] +
        ["total_variation"]
    )


def engineer_features_single(can_id: int, data_bytes: list) -> dict:
    b  = list(data_bytes) + [0] * (8 - len(data_bytes))
    b  = b[:8]
    ba = np.array(b, dtype=float)

    feats = {}
    feats["can_id"] = float(can_id)
    for i in range(8):
        feats[f"byte{i}"] = ba[i]

    feats["byte_sum"]    = ba.sum()
    feats["byte_mean"]   = ba.mean()
    feats["byte_std"]    = ba.std() if ba.std() else 0.0
    feats["byte_max"]    = ba.max()
    feats["byte_min"]    = ba.min()
    feats["byte_range"]  = ba.max() - ba.min()
    feats["byte_median"] = float(np.median(ba))
    feats["byte_var"]    = float(np.var(ba))

    mean = ba.mean()
    std  = ba.std() if ba.std() else 1e-10
    feats["byte_skew"] = float(np.mean(((ba - mean) / std) ** 3))
    feats["byte_kurt"] = float(np.mean(((ba - mean) / std) ** 4) - 3)

    feats["byte_zero"]    = float((ba == 0).sum())
    feats["byte_ff"]      = float((ba == 255).sum())
    feats["byte_nonzero"] = float((ba != 0).sum())
    feats["byte_unique"]  = float(len(np.unique(ba)))

    total = ba.sum()
    if total == 0:
        feats["byte_entropy"] = 0.0
    else:
        p = ba / total
        p = p[p > 0]
        feats["byte_entropy"] = float(-np.sum(p * np.log2(p + 1e-10)))

    feats["can_id_high"] = can_id // 16
    feats["can_id_low"]  = can_id % 16
    feats["can_id_ones"] = bin(int(can_id)).count("1")
    feats["can_id_log"]  = float(np.log1p(can_id))

    feats["id_x_sum"]      = can_id * feats["byte_sum"]
    feats["id_x_entropy"]  = can_id * feats["byte_entropy"]
    feats["id_x_ff"]       = can_id * feats["byte_ff"]
    feats["sum_x_entropy"] = feats["byte_sum"] * feats["byte_entropy"]

    for i in range(7):
        feats[f"diff_{i}{i+1}"] = abs(int(b[i + 1]) - int(b[i]))

    feats["total_variation"] = sum(feats[f"diff_{i}{i+1}"] for i in range(7))

    return feats


# ═══════════════════════════════════════════════════════════════════════════════
# CHARGEMENT DU MODÈLE TFLITE
# ═══════════════════════════════════════════════════════════════════════════════

def load_tflite_model(path: str):
    """Charge le modèle TFLite (tflite_runtime ou tensorflow selon dispo)."""
    global interpreter, input_details, output_details

    try:
        import tflite_runtime.interpreter as tflite
        interpreter = tflite.Interpreter(model_path=path)
        log.info("✅ Modèle chargé via tflite_runtime")
    except ImportError:
        import tensorflow as tf
        interpreter = tf.lite.Interpreter(model_path=path)
        log.info("✅ Modèle chargé via tensorflow.lite")

    interpreter.allocate_tensors()
    input_details  = interpreter.get_input_details()
    output_details = interpreter.get_output_details()
    return interpreter, input_details, output_details


def predict_tflite(x: np.ndarray) -> np.ndarray:
    """Inférence TFLite sur un vecteur de features normalisé."""
    global interpreter, input_details, output_details
    x_input = x.reshape(1, -1).astype(np.float32)
    interpreter.set_tensor(input_details[0]["index"], x_input)
    interpreter.invoke()
    return interpreter.get_tensor(output_details[0]["index"])[0]


def load_artefacts():
    """Charge tous les artefacts nécessaires (scaler, encoder, modèle)."""
    global scaler, label_encoder, classes, model_loaded
    global interpreter, input_details, output_details, feature_order

    log.info("📦 Chargement des artefacts...")

    missing_files = [p for p in [MODEL_PATH, SCALER_PATH, ENCODER_PATH] if not os.path.exists(p)]
    if missing_files:
        log.error("❌ Fichiers manquants:")
        for f in missing_files:
            log.error(f"   {f}")
        return False

    try:
        feature_order = get_feature_order()
        scaler        = joblib.load(SCALER_PATH)
        log.info("   ✅ Scaler chargé")
        label_encoder = joblib.load(ENCODER_PATH)
        classes       = label_encoder.classes_
        log.info(f"   ✅ Label encoder chargé - Classes: {list(classes)}")
        interpreter, input_details, output_details = load_tflite_model(MODEL_PATH)
        log.info("   ✅ Modèle TFLite chargé")
        model_loaded = True
        log.info("🎯 Tous les artefacts chargés avec succès!")
        return True
    except Exception as e:
        log.error(f"❌ Erreur lors du chargement: {e}")
        return False


# ═══════════════════════════════════════════════════════════════════════════════
# DÉTECTION D'INTRUSION
# ═══════════════════════════════════════════════════════════════════════════════

def detect_intrusion(can_id: int, data_bytes: list) -> dict:
    """Détecte une intrusion à partir d'une trame CAN."""
    global stats, feature_order

    if not model_loaded:
        return {
            "success": False, "error": "Modèle non chargé",
            "class": "error", "confidence": 0,
            "is_attack": False, "alert": False
        }

    try:
        start_time = time.time()

        features_dict   = engineer_features_single(can_id, data_bytes)
        features_df     = pd.DataFrame([features_dict])[feature_order]
        features_scaled = scaler.transform(features_df).astype(np.float32)

        proba      = predict_tflite(features_scaled[0])
        pred_idx   = int(np.argmax(proba))
        pred_class = classes[pred_idx]
        confidence = float(proba[pred_idx])

        is_attack = pred_class != "normal"
        alert     = is_attack and confidence >= ALERT_THRESHOLD

        stats["total_predictions"] += 1
        if is_attack:
            stats["attack_predictions"] += 1
        else:
            stats["normal_predictions"] += 1
        if alert:
            stats["alerts"] += 1

        inference_time = (time.time() - start_time) * 1000

        result = {
            "success": True,
            "class": pred_class,
            "confidence": confidence,
            "is_attack": is_attack,
            "alert": alert,
            "inference_time_ms": round(inference_time, 2),
            "can_id": can_id,
            "can_id_hex": f"0x{can_id:03X}",
            "data": data_bytes[:8],
            "data_hex": " ".join(f"{b:02X}" for b in data_bytes[:8])
        }

        if alert:
            log.warning(f"🚨 ALERTE | ID=0x{can_id:03X} | type={pred_class} | conf={confidence:.3f}")
        elif is_attack:
            log.info(f"⚠️  ATTAQUE (seuil) | ID=0x{can_id:03X} | type={pred_class} | conf={confidence:.3f}")

        return result

    except Exception as e:
        log.error(f"Erreur lors de la détection: {e}")
        return {
            "success": False, "error": str(e),
            "class": "error", "confidence": 0,
            "is_attack": False, "alert": False
        }


# ═══════════════════════════════════════════════════════════════════════════════
# ROUTES API
# ═══════════════════════════════════════════════════════════════════════════════

@app.route('/', methods=['GET'])
def index():
    uptime = time.time() - stats["start_time"]
    return jsonify({
        "service": "CAN Intrusion Detection API",
        "version": "2.2.0",
        "status": "running" if model_loaded else "loading",
        "model_loaded": model_loaded,
        "security": "Encrypt-then-MAC (AES-GCM-256 + HMAC-SHA256)",
        "uptime_seconds": round(uptime, 1),
        "endpoints": {
            "POST /predict":        "Détection d'intrusion (trame unique)",
            "POST /predict/batch":  "Détection par lot",
            "GET  /health":         "État du service",
            "GET  /stats":          "Statistiques",
            "GET  /classes":        "Classes du modèle",
            "GET|POST /threshold":  "Seuil d'alerte"
        }
    })


@app.route('/health', methods=['GET'])
def health():
    return jsonify({
        "status": "healthy" if model_loaded else "degraded",
        "model_loaded": model_loaded,
        "timestamp": time.time()
    })


@app.route('/stats', methods=['GET'])
def get_stats():
    uptime = time.time() - stats["start_time"]
    return jsonify({
        "total_predictions":  stats["total_predictions"],
        "normal_predictions": stats["normal_predictions"],
        "attack_predictions": stats["attack_predictions"],
        "alerts":             stats["alerts"],
        "uptime_seconds":     round(uptime, 1),
        "model_loaded":       model_loaded,
        "alert_threshold":    ALERT_THRESHOLD
    })


@app.route('/classes', methods=['GET'])
def get_classes():
    global classes
    if classes is not None and len(classes) > 0:
        classes_list = classes.tolist() if hasattr(classes, 'tolist') else list(classes)
        return jsonify({"classes": classes_list, "num_classes": len(classes_list)})
    else:
        default_classes = ["normal", "dos", "fuzzing", "replay", "spoofing"]
        return jsonify({
            "classes": default_classes,
            "num_classes": len(default_classes),
            "warning": "Modèle non chargé, classes par défaut"
        })


@app.route('/predict', methods=['POST'])
def predict():
    """
    Endpoint principal de prédiction.

    Détection automatique du mode chiffré : si le body contient
    les champs iv/ciphertext/hmac → déchiffrement AES-GCM + vérification HMAC.
    Sinon → payload en clair (mode compatibilité).
    Ne dépend PAS du header X-Security (robuste aux proxies).

    Formats acceptés :
      ┌─ Chiffré (détection automatique) ─────────────────────────────────┐
      │  { "iv": "<base64>", "ciphertext": "<base64>", "hmac": "<hex>" }  │
      └────────────────────────────────────────────────────────────────────┘
      ┌─ Clair (compatibilité) ─────────────────────────────────────────┐
      │  { "can_id": 256, "data": [0,1,2,...] }                         │
      │  { "arbitration_id": 256, "data": [0,1,2,...] }                 │
      └─────────────────────────────────────────────────────────────────┘
    """
    if not model_loaded:
        return jsonify({"success": False, "error": "Modèle non chargé. Veuillez réessayer plus tard."}), 503

    try:
        body = request.get_json()
        if not body:
            return jsonify({"success": False, "error": "Aucune donnée reçue"}), 400

        # ── Détection automatique du mode chiffré ─────────────────────────────
        if is_encrypted_payload(body):
            try:
                data = decrypt_and_verify(body)
                log.info(f"🔓 Payload déchiffré OK | can_id={data.get('can_id')} | arb_id={data.get('arbitration_id')}")
            except PermissionError as e:
                log.warning(f"🚫 HMAC invalide — trame rejetée: {e}")
                return jsonify({"success": False, "error": str(e)}), 403
            except ValueError as e:
                log.warning(f"⚠️  AES-GCM invalide — données corrompues: {e}")
                return jsonify({"success": False, "error": "Déchiffrement AES-GCM échoué — tag invalide ou clé incorrecte"}), 400
            except KeyError as e:
                log.warning(f"⚠️  Champ manquant: {e}")
                return jsonify({"success": False, "error": str(e)}), 400
            except Exception as e:
                # ── CORRECTION : capture toute exception inattendue au lieu de
                #    laisser le code tomber silencieusement dans le bloc else ──
                log.error(f"❌ Erreur déchiffrement inattendue: {type(e).__name__}: {e}")
                return jsonify({
                    "success": False,
                    "error": f"Erreur déchiffrement ({type(e).__name__}): {str(e)}"
                }), 400
        else:
            log.info("📨 Payload en clair reçu")
            data = body
        # ─────────────────────────────────────────────────────────────────────

        # ── Extraction robuste du can_id ──────────────────────────────────────
        can_id = extract_can_id(data)
        if can_id is None:
            log.error(f"❌ can_id introuvable — clés présentes: {list(data.keys())}")
            return jsonify({
                "success": False,
                "error": f"Champ 'can_id' introuvable dans le payload (clés reçues: {list(data.keys())})"
            }), 400

        data_bytes = data.get("data", [])
        if not isinstance(data_bytes, list):
            data_bytes = []

        result = detect_intrusion(can_id, data_bytes[:8])
        return jsonify(result)

    except Exception as e:
        log.error(f"Erreur dans /predict: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@app.route('/predict/batch', methods=['POST'])
def predict_batch():
    """
    Détection par lot.
    Body : { "frames": [ {"can_id": 256, "data": [...]}, ... ] }
    """
    if not model_loaded:
        return jsonify({"success": False, "error": "Modèle non chargé"}), 503

    try:
        data   = request.get_json()
        frames = data.get('frames', [])

        if not frames:
            return jsonify({"success": False, "error": "Aucune trame reçue"}), 400

        results = []
        for frame in frames:
            can_id     = extract_can_id(frame)
            data_bytes = frame.get('data', [])
            if can_id is not None:
                results.append(detect_intrusion(can_id, data_bytes[:8]))

        return jsonify({"success": True, "count": len(results), "results": results})

    except Exception as e:
        log.error(f"Erreur dans /predict/batch: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@app.route('/threshold', methods=['GET', 'POST'])
def threshold():
    global ALERT_THRESHOLD

    if request.method == 'GET':
        return jsonify({"alert_threshold": ALERT_THRESHOLD, "min": 0.0, "max": 1.0})

    try:
        data          = request.get_json()
        new_threshold = float(data.get('threshold', ALERT_THRESHOLD))
        if 0 <= new_threshold <= 1:
            ALERT_THRESHOLD = new_threshold
            log.info(f"Seuil d'alerte modifié: {ALERT_THRESHOLD}")
            return jsonify({"success": True, "alert_threshold": ALERT_THRESHOLD})
        else:
            return jsonify({"success": False, "error": "Le seuil doit être entre 0 et 1"}), 400
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400


# ═══════════════════════════════════════════════════════════════════════════════
# POINT D'ENTRÉE
# ═══════════════════════════════════════════════════════════════════════════════

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="CAN Intrusion Detection API — Raspberry Pi")
    parser.add_argument("--host",      default=API_HOST,        help=f"Hôte (défaut: {API_HOST})")
    parser.add_argument("--port",      type=int, default=API_PORT, help=f"Port (défaut: {API_PORT})")
    parser.add_argument("--model",     default=MODEL_PATH,      help="Chemin modèle .tflite")
    parser.add_argument("--scaler",    default=SCALER_PATH,     help="Chemin scaler.pkl")
    parser.add_argument("--encoder",   default=ENCODER_PATH,    help="Chemin label_encoder.pkl")
    parser.add_argument("--threshold", type=float, default=ALERT_THRESHOLD,
                        help=f"Seuil d'alerte (défaut: {ALERT_THRESHOLD})")
    parser.add_argument("--debug",     action="store_true",     help="Mode debug Flask")

    args = parser.parse_args()

    MODEL_PATH      = args.model
    SCALER_PATH     = args.scaler
    ENCODER_PATH    = args.encoder
    ALERT_THRESHOLD = args.threshold
    API_HOST        = args.host
    API_PORT        = args.port

    log.info("=" * 60)
    log.info("🚗 CAN Intrusion Detection API  v2.2")
    log.info("🔐 Sécurité : Encrypt-then-MAC (AES-GCM-256 + HMAC-SHA256)")
    log.info("🔍 Détection chiffrement : AUTOMATIQUE (sans header)")
    log.info("=" * 60)

    # Vérification préalable des clés
    log.info(f"🔑 AES_KEY  : {len(AES_KEY)} bytes ({'✅ 32 bytes OK' if len(AES_KEY) == 32 else '❌ ERREUR — doit être 32 bytes'})")
    log.info(f"🔑 HMAC_SECRET : {len(HMAC_SECRET)} chars")

    if not load_artefacts():
        log.error("❌ Échec du chargement des artefacts. Arrêt.")
        sys.exit(1)

    log.info("=" * 60)
    log.info(f"📡 API démarrée sur http://{API_HOST}:{API_PORT}")
    log.info(f"🎯 Seuil d'alerte : {ALERT_THRESHOLD}")
    log.info(f"📊 Endpoints disponibles :")
    log.info(f"   POST /predict        — Détection d'une trame (chiffrée ou claire)")
    log.info(f"   POST /predict/batch  — Détection par lot")
    log.info(f"   GET  /health         — État du service")
    log.info(f"   GET  /stats          — Statistiques")
    log.info(f"   GET  /classes        — Classes disponibles")
    log.info(f"   GET|POST /threshold  — Seuil d'alerte")
    log.info("=" * 60)

    app.run(host=API_HOST, port=API_PORT, debug=args.debug, threaded=True)