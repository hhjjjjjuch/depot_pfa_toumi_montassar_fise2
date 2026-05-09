!pip install -q scikit-learn pandas numpy matplotlib seaborn joblib tensorflow

import os, io

LOCAL_CSV_PATH = 'can_intrusion_dataset.csv'

def is_colab():
    try:
        import google.colab
        return True
    except ImportError:
        return False

if is_colab():
    from google.colab import files
    print('📤 Uploadez : can_intrusion_dataset.csv')
    uploaded = files.upload()
    DATA_FILENAME = list(uploaded.keys())[0]
    _data_source = 'colab'
    print(f'✅ Chargé depuis Colab : {DATA_FILENAME}')
else:
    assert os.path.exists(LOCAL_CSV_PATH), f'❌ Fichier introuvable : {LOCAL_CSV_PATH}'
    DATA_FILENAME = LOCAL_CSV_PATH
    _data_source = 'local'
    print(f'✅ Chargé depuis disque local : {DATA_FILENAME}')

import os, warnings
import numpy as np
import pandas as pd
import joblib
import matplotlib.pyplot as plt
import seaborn as sns

from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler, LabelEncoder, label_binarize
from sklearn.metrics import (
    accuracy_score, classification_report, confusion_matrix,
    f1_score, roc_auc_score, log_loss, precision_score, recall_score
)

import tensorflow as tf
from tensorflow import keras
from tensorflow.keras import layers, callbacks, regularizers

warnings.filterwarnings('ignore')
os.makedirs('results', exist_ok=True)
SEED = 42
tf.random.set_seed(SEED)
np.random.seed(SEED)

print('✅ Imports OK')
print(f'TensorFlow : {tf.__version__}')
gpus = tf.config.list_physical_devices('GPU')
print(f'GPU        : {gpus[0].name if gpus else "CPU"}')

if _data_source == 'colab':
    df = pd.read_csv(io.BytesIO(uploaded[DATA_FILENAME]))
else:
    df = pd.read_csv(DATA_FILENAME)

print(f'📊 Shape : {df.shape}')
print(f'\nColonnes : {list(df.columns)}')
print(df['label'].value_counts())
print(f"\nValeurs manquantes : {'Aucune ✅' if not df.isnull().any().any() else df.isnull().sum()}")
display(df.head(8))

fig, axes = plt.subplots(1, 2, figsize=(13, 4))
df['label'].value_counts().plot(kind='bar', ax=axes[0], color='#4C72B0', alpha=0.85)
axes[0].set_title('Distribution des classes'); axes[0].tick_params(axis='x', rotation=30)
df.groupby('label')['can_id'].mean().sort_values().plot(kind='barh', ax=axes[1], color='#55A868', alpha=0.85)
axes[1].set_title('CAN ID moyen par classe')
plt.tight_layout(); plt.show()

def engineer_features(df):
    d = df.copy()
    b = [f'byte{i}' for i in range(8)]
    d['byte_sum']     = d[b].sum(axis=1)
    d['byte_mean']    = d[b].mean(axis=1)
    d['byte_std']     = d[b].std(axis=1).fillna(0)
    d['byte_max']     = d[b].max(axis=1)
    d['byte_min']     = d[b].min(axis=1)
    d['byte_range']   = d['byte_max'] - d['byte_min']
    d['byte_median']  = d[b].median(axis=1)
    d['byte_var']     = d[b].var(axis=1).fillna(0)
    d['byte_skew']    = d[b].skew(axis=1).fillna(0)
    d['byte_kurt']    = d[b].kurt(axis=1).fillna(0)
    d['byte_zero']    = (d[b] == 0).sum(axis=1)
    d['byte_ff']      = (d[b] == 255).sum(axis=1)
    d['byte_nonzero'] = (d[b] != 0).sum(axis=1)
    d['byte_unique']  = d[b].nunique(axis=1)
    def entropy(row):
        vals = row.values.astype(float)
        total = vals.sum()
        if total == 0: return 0.0
        p = vals / total
        p = p[p > 0]
        return float(-np.sum(p * np.log2(p + 1e-10)))
    d['byte_entropy'] = d[b].apply(entropy, axis=1)
    d['can_id_high']  = d['can_id'] // 16
    d['can_id_low']   = d['can_id'] % 16
    d['can_id_ones']  = d['can_id'].apply(lambda x: bin(int(x)).count('1'))
    d['can_id_log']   = np.log1p(d['can_id'])
    d['id_x_sum']     = d['can_id'] * d['byte_sum']
    d['id_x_entropy'] = d['can_id'] * d['byte_entropy']
    d['id_x_ff']      = d['can_id'] * d['byte_ff']
    d['sum_x_entropy']= d['byte_sum'] * d['byte_entropy']
    for i in range(7):
        d[f'diff_{i}{i+1}'] = (d[b[i+1]].astype(int) - d[b[i]].astype(int)).abs()
    diff_cols = [f'diff_{i}{i+1}' for i in range(7)]
    d['total_variation'] = d[diff_cols].sum(axis=1)
    return d

df_fe = engineer_features(df)
print(f"✅ Features brutes    : {df.shape[1] - 1}")
print(f"✅ Features engineered: {df_fe.shape[1] - 1}")

X = df_fe.drop(columns=['label']).copy()
y_raw = df_fe['label'].copy()

for col in X.select_dtypes(include='object').columns:
    X[col] = LabelEncoder().fit_transform(X[col].astype(str))
X = X.fillna(X.median())
feature_names = X.columns.tolist()

le = LabelEncoder()
y  = le.fit_transform(y_raw)
classes   = le.classes_
n_classes = len(classes)

X_train, X_temp, y_train, y_temp = train_test_split(X, y, test_size=0.30, stratify=y, random_state=SEED)
X_val,   X_test, y_val,   y_test = train_test_split(X_temp, y_temp, test_size=0.50, stratify=y_temp, random_state=SEED)

scaler    = StandardScaler()
X_train_s = scaler.fit_transform(X_train)
X_val_s   = scaler.transform(X_val)
X_test_s  = scaler.transform(X_test)

print(f"\n📂 Répartition :")
print(f"   Train      : {len(X_train):>6}  ({len(X_train)/len(df)*100:.1f}%)")
print(f"   Validation : {len(X_val):>6}  ({len(X_val)/len(df)*100:.1f}%)")
print(f"   Test       : {len(X_test):>6}  ({len(X_test)/len(df)*100:.1f}%)")
print(f"   Classes    : {list(classes)}")
print(f"   Features   : {X_train_s.shape[1]}")

def build_model(input_dim, n_classes):
    inp = keras.Input(shape=(input_dim,))
    x = layers.Dense(512, kernel_regularizer=regularizers.l2(1e-5))(inp)
    x = layers.BatchNormalization()(x)
    x = layers.Activation('relu')(x)
    x = layers.Dropout(0.2)(x)
    x = layers.Dense(256, kernel_regularizer=regularizers.l2(1e-5))(x)
    x = layers.BatchNormalization()(x)
    x = layers.Activation('relu')(x)
    x = layers.Dropout(0.2)(x)
    shortcut = layers.Dense(128)(x)
    x = layers.Dense(128, kernel_regularizer=regularizers.l2(1e-5))(x)
    x = layers.BatchNormalization()(x)
    x = layers.Activation('relu')(x)
    x = layers.Add()([x, shortcut])
    x = layers.Dropout(0.15)(x)
    x = layers.Dense(64)(x)
    x = layers.BatchNormalization()(x)
    x = layers.Activation('relu')(x)
    out = layers.Dense(n_classes, activation='softmax')(x)
    model = keras.Model(inp, out)
    model.compile(
        optimizer=keras.optimizers.Adam(learning_rate=5e-4),
        loss='sparse_categorical_crossentropy',
        metrics=['accuracy']
    )
    return model

model = build_model(X_train_s.shape[1], n_classes)
model.summary()
print(f"\n✅ Paramètres totaux : {model.count_params():,}")

cb_list = [
    callbacks.EarlyStopping(monitor='val_accuracy', patience=8, restore_best_weights=True, verbose=1, min_delta=1e-5),
    callbacks.ReduceLROnPlateau(monitor='val_loss', factor=0.5, patience=3, min_lr=1e-7, verbose=1),
    callbacks.ModelCheckpoint('results/best_model.h5', monitor='val_accuracy', save_best_only=True, verbose=0)
]

history = model.fit(
    X_train_s, y_train,
    validation_data=(X_val_s, y_val),
    epochs=80,
    batch_size=1024,
    callbacks=cb_list,
    verbose=1
)

best_val_acc  = max(history.history['val_accuracy'])
best_val_loss = min(history.history['val_loss'])
print(f"\n{'='*50}")
print(f"🏆 Meilleure val_accuracy : {best_val_acc:.6f}  ({best_val_acc*100:.4f}%)")
print(f"🏆 Meilleure val_loss     : {best_val_loss:.8f}")
print(f"{'='*50}")

fig, axes = plt.subplots(1, 2, figsize=(14, 5))
ax = axes[0]
ax.plot(history.history['accuracy'],     label='Train',      lw=2)
ax.plot(history.history['val_accuracy'], label='Validation', lw=2)
ax.axhline(0.999, color='red', linestyle='--', alpha=0.7, label='Objectif 0.999')
ax.set_title('Accuracy par époque'); ax.set_xlabel('Époque'); ax.set_ylabel('Accuracy')
ax.legend(); ax.grid(True, alpha=0.3); ax.set_ylim([0.9, 1.01])
ax = axes[1]
ax.plot(history.history['loss'],     label='Train',      lw=2)
ax.plot(history.history['val_loss'], label='Validation', lw=2)
ax.axhline(0.001, color='red', linestyle='--', alpha=0.7, label='Objectif 0.001')
ax.set_title('Loss par époque'); ax.set_xlabel('Époque'); ax.set_ylabel('Loss')
ax.legend(); ax.grid(True, alpha=0.3)
plt.tight_layout()
plt.savefig('results/training_curves.png', dpi=150, bbox_inches='tight')
plt.show()

best_model = keras.models.load_model('results/best_model.h5')
y_proba = best_model.predict(X_test_s, verbose=0)
y_pred  = np.argmax(y_proba, axis=1)

acc  = accuracy_score(y_test, y_pred)
f1   = f1_score(y_test, y_pred, average='macro')
prec = precision_score(y_test, y_pred, average='macro')
rec  = recall_score(y_test, y_pred, average='macro')
ll   = log_loss(y_test, y_proba)
y_bin = label_binarize(y_test, classes=list(range(n_classes)))
auc  = roc_auc_score(y_bin, y_proba, average='macro', multi_class='ovr')

print('=' * 60)
print(f'  Accuracy   : {acc:.6f}  ({acc*100:.4f}%)')
print(f'  F1 Macro   : {f1:.6f}')
print(f'  Précision  : {prec:.6f}')
print(f'  Rappel     : {rec:.6f}')
print(f'  Loss       : {ll:.8f}')
print(f'  AUC-ROC    : {auc:.6f}')
print('=' * 60)

print(classification_report(y_test, y_pred, target_names=classes))

cm = confusion_matrix(y_test, y_pred)
fig, axes = plt.subplots(1, 2, figsize=(15, 5))
sns.heatmap(cm, annot=True, fmt='d', cmap='Blues', xticklabels=classes, yticklabels=classes, ax=axes[0])
axes[0].set_title('Matrice de confusion (valeurs absolues)')
axes[0].set_ylabel('Vrai label'); axes[0].set_xlabel('Prédit')
axes[0].tick_params(axis='x', rotation=30)
cm_norm = cm.astype(float) / cm.sum(axis=1, keepdims=True)
sns.heatmap(cm_norm, annot=True, fmt='.4f', cmap='Blues', xticklabels=classes, yticklabels=classes, ax=axes[1])
axes[1].set_title('Matrice de confusion (normalisée)')
axes[1].set_ylabel('Vrai label'); axes[1].set_xlabel('Prédit')
axes[1].tick_params(axis='x', rotation=30)
plt.tight_layout()
plt.savefig('results/confusion_matrix.png', dpi=150, bbox_inches='tight')
plt.show()

print(f"\n  {'Classe':<20} {'TP':>7} {'FP':>7} {'FN':>7} {'Prec':>8} {'Rec':>8} {'F1':>8}")
print('  ' + '-' * 72)
for i, cls in enumerate(classes):
    tp = cm[i, i]
    fp = cm[:, i].sum() - tp
    fn = cm[i, :].sum() - tp
    pr = tp / (tp + fp) if tp + fp else 0
    re = tp / (tp + fn) if tp + fn else 0
    f  = 2*pr*re / (pr+re) if pr+re else 0
    print(f"  {str(cls):<20} {tp:>7} {fp:>7} {fn:>7} {pr:>8.4f} {re:>8.4f} {f:>8.4f}")

from sklearn.metrics import roc_curve, average_precision_score, precision_recall_curve

fig, axes = plt.subplots(1, 2, figsize=(14, 5))
colors = plt.cm.tab10(np.linspace(0, 1, n_classes))
ax = axes[0]
for i, cls in enumerate(classes):
    fpr, tpr, _ = roc_curve(y_bin[:, i], y_proba[:, i])
    auc_v = roc_auc_score(y_bin[:, i], y_proba[:, i])
    ax.plot(fpr, tpr, color=colors[i], label=f'{cls} ({auc_v:.4f})', lw=1.8)
ax.plot([0,1],[0,1],'k--', lw=0.8)
ax.set_title('Courbes ROC (One-vs-Rest)')
ax.set_xlabel('Taux FP'); ax.set_ylabel('Taux VP')
ax.legend(fontsize=8); ax.grid(True, alpha=0.3)
ax = axes[1]
for i, cls in enumerate(classes):
    p_c, r_c, _ = precision_recall_curve(y_bin[:, i], y_proba[:, i])
    ap = average_precision_score(y_bin[:, i], y_proba[:, i])
    ax.plot(r_c, p_c, color=colors[i], label=f'{cls} (AP={ap:.4f})', lw=1.8)
ax.set_title('Courbes Precision-Recall')
ax.set_xlabel('Rappel'); ax.set_ylabel('Précision')
ax.legend(fontsize=8); ax.grid(True, alpha=0.3)
plt.tight_layout()
plt.savefig('results/roc_pr_curves.png', dpi=150, bbox_inches='tight')
plt.show()

best_model.save('results/can_intrusion_model.h5')
joblib.dump(scaler, 'results/scaler.pkl')
joblib.dump(le,     'results/label_encoder.pkl')

pred_df = pd.DataFrame(X_test, columns=feature_names)
pred_df['vrai_label'] = le.inverse_transform(y_test)
pred_df['pred_label'] = le.inverse_transform(y_pred)
pred_df['correct']    = pred_df['vrai_label'] == pred_df['pred_label']
for i, cls in enumerate(classes):
    pred_df[f'prob_{cls}'] = y_proba[:, i]
pred_df.to_csv('results/predictions.csv', index=False)

print('✅ Fichiers sauvegardés :')
for f in sorted(os.listdir('results')):
    size = os.path.getsize(f'results/{f}')
    print(f'   results/{f}  ({size/1024:.1f} Ko)')

if is_colab():
    for fname in os.listdir('results'):
        files.download(f'results/{fname}')

n_correct = int((y_test == y_pred).sum())
n_errors  = len(y_test) - n_correct
print('=' * 65)
print(f'  Échantillons test : {len(y_test):,}')
print(f'  Prédictions OK    : {n_correct:,}')
print(f'  Erreurs           : {n_errors:,}  ({n_errors/len(y_test)*100:.4f}%)')
print(f'  Accuracy  : {acc:.6f}  ({acc*100:.4f}%)')
print(f'  F1 Macro  : {f1:.6f}')
print(f'  Loss      : {ll:.8f}')
print(f'  AUC-ROC   : {auc:.6f}')
