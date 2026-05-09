# ─── Export du modèle en TFLite pour Raspberry Pi ──────────────
import tensorflow as tf

print('🔄 Conversion du modèle .h5 → .tflite (quantification dynamic range)...')

# Charger le meilleur modèle
best_model_loaded = tf.keras.models.load_model('results/best_model.h5')

# Convertir avec optimisation taille/vitesse (idéal pour Raspberry Pi)
converter = tf.lite.TFLiteConverter.from_keras_model(best_model_loaded)
converter.optimizations = [tf.lite.Optimize.DEFAULT]
tflite_model = converter.convert()

# Sauvegarder
tflite_path = 'results/can_intrusion_model.tflite'
with open(tflite_path, 'wb') as f:
    f.write(tflite_model)

h5_size     = os.path.getsize('results/best_model.h5') / 1024
tflite_size = os.path.getsize(tflite_path) / 1024
print(f'   Taille .h5     : {h5_size:.1f} Ko')
print(f'   Taille .tflite : {tflite_size:.1f} Ko  (réduction ×{h5_size/tflite_size:.1f})')

# ─── Vérification cohérence des prédictions ───────────────────────
print('\n🔍 Vérification cohérence H5 vs TFLite...')
interpreter = tf.lite.Interpreter(model_path=tflite_path)
interpreter.allocate_tensors()
inp_det = interpreter.get_input_details()
out_det = interpreter.get_output_details()

n_check, ok = min(20, len(X_test_s)), 0
for i in range(n_check):
    x_in = X_test_s[i:i+1].astype(np.float32)
    interpreter.set_tensor(inp_det[0]['index'], x_in)
    interpreter.invoke()
    pred_tflite = np.argmax(interpreter.get_tensor(out_det[0]['index'])[0])
    pred_h5     = np.argmax(best_model_loaded.predict(x_in, verbose=0)[0])
    ok += int(pred_tflite == pred_h5)
print(f'   ✅ Cohérence : {ok}/{n_check} prédictions identiques')

# ─── Fichiers à transférer sur le Pi ──────────────────────────────
pi_files = [
    'results/can_intrusion_model.tflite',
    'results/scaler.pkl',
    'results/label_encoder.pkl',
]
