

import os
from flask import Flask, render_template, request, jsonify, send_from_directory
import requests
import logging

# Configuration
app = Flask(__name__, 
            static_folder='static',
            static_url_path='/static',
            template_folder='templates')

# Configuration du logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Configuration du Raspberry Pi 
PI_API_URL = os.environ.get('PI_API_URL', 'http://10.172.36.139:5000')
PI_TIMEOUT = 5

# ============================================
# ROUTES PRINCIPALES
# ============================================

@app.route('/')
def index():
    """Page principale"""
    return render_template('index.html')

@app.route('/static/css/<path:filename>')
def serve_css(filename):
    """Sert les fichiers CSS"""
    return send_from_directory('static/css', filename)

@app.route('/static/js/<path:filename>')
def serve_js(filename):
    """Sert les fichiers JavaScript"""
    return send_from_directory('static/js', filename)

@app.route('/static/<path:filename>')
def serve_static(filename):
    """Sert les autres fichiers statiques"""
    return send_from_directory('static', filename)

# ============================================
# PROXY VERS LE RASPBERRY PI
# ============================================

@app.route('/api/health', methods=['GET'])
def api_health():
    """Vérifie la santé du Raspberry Pi"""
    try:
        response = requests.get(
            f"{PI_API_URL}/health",
            timeout=PI_TIMEOUT
        )
        return jsonify(response.json()), response.status_code
    except requests.exceptions.RequestException as e:
        logger.error(f"Erreur connexion Pi: {e}")
        return jsonify({
            "status": "unreachable",
            "error": str(e),
            "model_loaded": False
        }), 200  # Retourner 200 même si Pi indisponible

@app.route('/api/classes', methods=['GET'])
def api_classes():
    """Récupère les classes du modèle"""
    try:
        response = requests.get(
            f"{PI_API_URL}/classes",
            timeout=PI_TIMEOUT
        )
        return jsonify(response.json()), response.status_code
    except requests.exceptions.RequestException as e:
        logger.error(f"Erreur classes: {e}")
        # Retourner des classes par défaut si le Pi n'est pas accessible
        return jsonify({
            "classes": ["normal", "dos", "fuzzing", "replay", "spoofing"]
        }), 200

@app.route('/api/stats', methods=['GET'])
def api_stats():
    """Récupère les statistiques du Raspberry Pi"""
    try:
        response = requests.get(
            f"{PI_API_URL}/stats",
            timeout=PI_TIMEOUT
        )
        return jsonify(response.json()), response.status_code
    except requests.exceptions.RequestException as e:
        logger.error(f"Erreur stats: {e}")
        return jsonify({
            "total_predictions": 0,
            "normal_predictions": 0,
            "attack_predictions": 0,
            "alerts": 0,
            "model_loaded": False
        }), 200

@app.route('/api/threshold', methods=['GET'])
def api_threshold_get():
    """Récupère le seuil d'alerte"""
    try:
        response = requests.get(
            f"{PI_API_URL}/threshold",
            timeout=PI_TIMEOUT
        )
        return jsonify(response.json()), response.status_code
    except requests.exceptions.RequestException as e:
        logger.error(f"Erreur threshold: {e}")
        return jsonify({
            "alert_threshold": 0.90,
            "success": True
        }), 200

@app.route('/api/threshold', methods=['POST'])
def api_threshold_post():
    """Modifie le seuil d'alerte"""
    try:
        data = request.get_json()
        response = requests.post(
            f"{PI_API_URL}/threshold",
            json=data,
            timeout=PI_TIMEOUT
        )
        return jsonify(response.json()), response.status_code
    except requests.exceptions.RequestException as e:
        logger.error(f"Erreur threshold POST: {e}")
        return jsonify({"success": False, "error": str(e)}), 200

@app.route('/api/predict', methods=['POST'])
def api_predict():
    """Proxy la requête de prédiction vers le Raspberry Pi"""
    try:
        data = request.get_json()
        
        response = requests.post(
            f"{PI_API_URL}/predict",
            json=data,
            timeout=PI_TIMEOUT
        )
        
        return jsonify(response.json()), response.status_code
        
    except requests.exceptions.Timeout:
        logger.error("Timeout du Raspberry Pi")
        return jsonify({
            "success": False,
            "error": "Timeout du Raspberry Pi",
            "class": "error",
            "confidence": 0,
            "is_attack": False,
            "alert": False
        }), 200
        
    except requests.exceptions.ConnectionError:
        logger.error("Impossible de se connecter au Raspberry Pi")
        return jsonify({
            "success": False,
            "error": "Raspberry Pi inaccessible",
            "class": "error",
            "confidence": 0,
            "is_attack": False,
            "alert": False
        }), 200
        
    except Exception as e:
        logger.error(f"Erreur: {e}")
        return jsonify({
            "success": False,
            "error": str(e),
            "class": "error",
            "confidence": 0,
            "is_attack": False,
            "alert": False
        }), 200

# ============================================
# LANCEMENT DE L'APPLICATION
# ============================================

if __name__ == '__main__':
    print("=" * 60)
    print("🚗 CAN Intrusion Detection - Web Application")
    print("=" * 60)
    print(f"📡 Raspberry Pi API: {PI_API_URL}")
    print(f"🌐 Serveur web: http://localhost:5001")
    print("=" * 60)
    
    # Créer les dossiers si nécessaire
    os.makedirs('templates', exist_ok=True)
    os.makedirs('static/css', exist_ok=True)
    os.makedirs('static/js', exist_ok=True)
    
    app.run(
        host='0.0.0.0',
        port=5001,
        debug=True,
        threaded=True
    )