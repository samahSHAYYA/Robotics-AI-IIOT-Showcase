"""
@author: Samah SHAYYA
@date: 15-Jun-2026

@description: TensorFlow model training pipeline for Smart Factory Supervisor.
Trains three models on synthetic sensor data:
  1. AnomalyDetectionAutoencoder — detects anomalies in multivariate sensor streams
  2. RULPredictor — LSTM for Remaining Useful Life prediction
  3. DefectDetector — simple CNN for quality control

Models are saved to /app/models/ for use at inference time.
"""

import os
import json
import numpy as np
from datetime import datetime

os.environ['TF_CPP_MIN_LOG_LEVEL'] = '2'

import tensorflow as tf
from tensorflow import keras
from sklearn.preprocessing import MinMaxScaler, StandardScaler
from sklearn.model_selection import train_test_split

MODELS_DIR: str = os.getenv('MODELS_DIR', '/app/models')
os.makedirs(MODELS_DIR, exist_ok=True)

SEED: int = 42
tf.random.set_seed(SEED)
np.random.seed(SEED)

N_SAMPLES: int = 10000
SEQ_LEN: int = 32
N_SENSORS: int = 8


def generate_sensor_data(n_samples: int = N_SAMPLES, n_sensors: int = N_SENSORS) -> np.ndarray:
    """
    Generate synthetic multivariate sensor data mimicking factory IoT sensors:
    temperature, vibration, pressure, rpm, current, torque, humidity, flow.
    """
    t = np.linspace(0, 100 * np.pi, n_samples)
    data = np.zeros((n_samples, n_sensors))
    # Normal operating patterns with slight periodic variation + noise
    data[:, 0] = 65.0 + 5.0 * np.sin(t / 50) + np.random.normal(0, 1.0, n_samples)   # temp
    data[:, 1] = 2.5 + 0.5 * np.sin(t / 30) + np.random.normal(0, 0.3, n_samples)     # vibration
    data[:, 2] = 100.0 + 10.0 * np.sin(t / 40) + np.random.normal(0, 2.0, n_samples)  # pressure
    data[:, 3] = 1500.0 + 100.0 * np.sin(t / 25) + np.random.normal(0, 20, n_samples) # rpm
    data[:, 4] = 5.0 + 1.0 * np.sin(t / 35) + np.random.normal(0, 0.2, n_samples)     # current
    data[:, 5] = 50.0 + 5.0 * np.sin(t / 45) + np.random.normal(0, 1.0, n_samples)    # torque
    data[:, 6] = 45.0 + 5.0 * np.sin(t / 60) + np.random.normal(0, 2.0, n_samples)    # humidity
    data[:, 7] = 10.0 + 2.0 * np.sin(t / 55) + np.random.normal(0, 0.5, n_samples)    # flow
    return data


def inject_anomalies(data: np.ndarray, fraction: float = 0.05) -> tuple[np.ndarray, np.ndarray]:
    """Inject anomalies into a copy of the data. Returns (contaminated, labels)."""
    contaminated = data.copy()
    labels = np.zeros(len(data))
    n_anom = int(len(data) * fraction)
    anom_idx = np.random.choice(len(data), n_anom, replace=False)
    for idx in anom_idx:
        sensor = np.random.randint(data.shape[1])
        contaminated[idx, sensor] += np.random.uniform(5, 15) * (
            1 if np.random.random() > 0.5 else -1
        )
        labels[idx] = 1
    return contaminated, labels


def build_autoencoder(input_dim: int = N_SENSORS) -> keras.Model:
    """Build a simple undercomplete autoencoder for anomaly detection."""
    inputs = keras.Input(shape=(input_dim,))
    encoded = keras.layers.Dense(6, activation='relu')(inputs)
    encoded = keras.layers.Dense(3, activation='relu')(encoded)
    decoded = keras.layers.Dense(6, activation='relu')(encoded)
    decoded = keras.layers.Dense(input_dim, activation='linear')(decoded)
    autoencoder = keras.Model(inputs, decoded, name='AnomalyDetectionAutoencoder')
    autoencoder.compile(optimizer='adam', loss='mse')
    return autoencoder


def build_rul_predictor(seq_len: int = SEQ_LEN, n_sensors: int = N_SENSORS) -> keras.Model:
    """Build an LSTM model for Remaining Useful Life prediction."""
    inputs = keras.Input(shape=(seq_len, n_sensors))
    x = keras.layers.LSTM(64, return_sequences=True)(inputs)
    x = keras.layers.Dropout(0.2)(x)
    x = keras.layers.LSTM(32)(x)
    x = keras.layers.Dropout(0.2)(x)
    x = keras.layers.Dense(16, activation='relu')(x)
    outputs = keras.layers.Dense(1, activation='relu', name='rul')(x)
    model = keras.Model(inputs, outputs, name='RULPredictor')
    model.compile(optimizer='adam', loss='mse', metrics=['mae'])
    return model


def build_defect_detector(seq_len: int = SEQ_LEN, n_sensors: int = N_SENSORS) -> keras.Model:
    """Build a 1D CNN for defect/quality classification."""
    inputs = keras.Input(shape=(seq_len, n_sensors))
    x = keras.layers.Conv1D(32, 3, activation='relu', padding='same')(inputs)
    x = keras.layers.BatchNormalization()(x)
    x = keras.layers.MaxPooling1D(2)(x)
    x = keras.layers.Conv1D(64, 3, activation='relu', padding='same')(x)
    x = keras.layers.BatchNormalization()(x)
    x = keras.layers.GlobalAveragePooling1D()(x)
    x = keras.layers.Dense(32, activation='relu')(x)
    x = keras.layers.Dropout(0.3)(x)
    outputs = keras.layers.Dense(1, activation='sigmoid', name='defect')(x)
    model = keras.Model(inputs, outputs, name='DefectDetector')
    model.compile(optimizer='adam', loss='binary_crossentropy', metrics=['accuracy'])
    return model


def train_autoencoder() -> tuple[keras.Model, dict]:
    """Train anomaly detection autoencoder on normal sensor data."""
    print('[train] Generating normal sensor data for autoencoder...')
    data = generate_sensor_data(20000)
    scaler = MinMaxScaler()
    data_scaled = scaler.fit_transform(data)

    # Use only normal data (no anomalies injected) for training
    X_train, X_val = train_test_split(data_scaled, test_size=0.2, random_state=SEED)

    model = build_autoencoder()
    history = model.fit(
        X_train, X_train,
        epochs=20,
        batch_size=64,
        validation_data=(X_val, X_val),
        verbose=1,
    )

    # Evaluate: inject anomalies and compute AUC-style metric
    contaminated, labels = inject_anomalies(data, fraction=0.1)
    contaminated_scaled = scaler.transform(contaminated)
    reconstructions = model.predict(contaminated_scaled, verbose=0)
    mse = np.mean(np.square(contaminated_scaled - reconstructions), axis=1)

    threshold = np.percentile(mse, 95)
    predictions = (mse > threshold).astype(int)
    anomaly_accuracy = np.mean(predictions == labels)
    anomaly_precision = np.sum(predictions * labels) / max(np.sum(predictions), 1)

    metrics = {
        'val_loss': float(np.min(history.history['val_loss'])),
        'train_loss': float(np.min(history.history['loss'])),
        'anomaly_accuracy': float(round(anomaly_accuracy, 4)),
        'anomaly_precision': float(round(anomaly_precision, 4)),
        'threshold': float(round(threshold, 4)),
        'input_dim': N_SENSORS,
    }

    # Save model and scaler
    model.save(os.path.join(MODELS_DIR, 'anomaly_detector.keras'))
    joblib_path = os.path.join(MODELS_DIR, 'anomaly_scaler.joblib')
    import joblib
    joblib.dump(scaler, joblib_path)
    print(f'[train] Autoencoder saved. Metrics: {json.dumps(metrics, indent=2)}')
    return model, metrics


def train_rul_predictor() -> tuple[keras.Model, dict]:
    """Train LSTM model for RUL prediction using synthetic degradation data."""
    print('[train] Generating synthetic degradation data for RUL predictor...')
    n_sequences = 2000
    X, y = [], []
    for _ in range(n_sequences):
        # Degradation signal: start healthy, gradually degrade
        health = np.linspace(1.0, 0.0, SEQ_LEN)
        seq = np.zeros((SEQ_LEN, N_SENSORS))
        for s in range(N_SENSORS):
            noise = np.random.normal(0, 0.05, SEQ_LEN)
            # Each sensor degrades differently
            degradation = health * (1.0 + 0.1 * np.sin(np.linspace(0, 2 * np.pi, SEQ_LEN)))
            seq[:, s] = degradation + noise
        X.append(seq)
        # RUL label: percentage of life remaining at midpoint
        rul = np.random.uniform(0.3, 1.0)
        y.append(rul)

    X = np.array(X)
    y = np.array(y)

    X_train, X_val, y_train, y_val = train_test_split(X, y, test_size=0.2, random_state=SEED)

    model = build_rul_predictor()
    history = model.fit(
        X_train, y_train,
        epochs=30,
        batch_size=32,
        validation_data=(X_val, y_val),
        verbose=1,
    )

    val_mae = float(np.min(history.history['val_mae']))
    val_loss = float(np.min(history.history['val_loss']))

    metrics = {
        'val_mae': round(val_mae, 4),
        'val_loss': round(val_loss, 4),
        'seq_len': SEQ_LEN,
        'n_sensors': N_SENSORS,
    }

    model.save(os.path.join(MODELS_DIR, 'rul_predictor.keras'))
    print(f'[train] RUL predictor saved. Metrics: {json.dumps(metrics, indent=2)}')
    return model, metrics


def train_defect_detector() -> tuple[keras.Model, dict]:
    """Train CNN model for defect detection."""
    print('[train] Generating synthetic defect detection data...')
    n_samples = 5000
    X, y = [], []
    for _ in range(n_samples):
        base = generate_sensor_data(SEQ_LEN, N_SENSORS)
        has_defect = np.random.random() > 0.7
        if has_defect:
            # Inject a defect pattern
            defect_sensor = np.random.randint(N_SENSORS)
            defect_amp = np.random.uniform(3.0, 8.0)
            defect_start = np.random.randint(0, SEQ_LEN - 5)
            base[defect_start:defect_start + 5, defect_sensor] += defect_amp
        X.append(base)
        y.append(1.0 if has_defect else 0.0)

    X = np.array(X)
    y = np.array(y)

    # Normalize per sensor
    scaler = StandardScaler()
    orig_shape = X.shape
    X_flat = X.reshape(-1, N_SENSORS)
    X_scaled = scaler.fit_transform(X_flat).reshape(orig_shape)

    X_train, X_val, y_train, y_val = train_test_split(
        X_scaled, y, test_size=0.2, random_state=SEED, stratify=y,
    )

    model = build_defect_detector()
    history = model.fit(
        X_train, y_train,
        epochs=20,
        batch_size=32,
        validation_data=(X_val, y_val),
        verbose=1,
    )

    val_acc = float(np.max(history.history['val_accuracy']))
    val_loss = float(np.min(history.history['val_loss']))

    metrics = {
        'val_accuracy': round(val_acc, 4),
        'val_loss': round(val_loss, 4),
        'seq_len': SEQ_LEN,
        'n_sensors': N_SENSORS,
    }

    model.save(os.path.join(MODELS_DIR, 'defect_detector.keras'))
    scaler_path = os.path.join(MODELS_DIR, 'defect_scaler.joblib')
    import joblib
    joblib.dump(scaler, scaler_path)
    print(f'[train] Defect detector saved. Metrics: {json.dumps(metrics, indent=2)}')
    return model, metrics


def save_metrics(all_metrics: dict):
    """Save combined metrics to JSON."""
    metrics_path = os.path.join(MODELS_DIR, 'model_metrics.json')
    with open(metrics_path, 'w') as f:
        json.dump(all_metrics, f, indent=2)
    print(f'[train] Metrics saved to {metrics_path}')


def main():
    print('=' * 60)
    print('  TensorFlow Model Training Pipeline')
    print(f'  Started at: {datetime.now().isoformat()}')
    print(f'  TensorFlow version: {tf.__version__}')
    print(f'  Models directory: {MODELS_DIR}')
    print('=' * 60)

    all_metrics = {
        'train_start': datetime.now().isoformat(),
        'tf_version': tf.__version__,
        'seed': SEED,
        'models': {},
    }

    # 1. Anomaly Detection Autoencoder
    print('\n' + '-' * 50)
    print('Training Anomaly Detection Autoencoder...')
    print('-' * 50)
    _, ae_metrics = train_autoencoder()
    all_metrics['models']['anomaly_detector'] = ae_metrics

    # 2. RUL Predictor
    print('\n' + '-' * 50)
    print('Training RUL Predictor (LSTM)...')
    print('-' * 50)
    _, rul_metrics = train_rul_predictor()
    all_metrics['models']['rul_predictor'] = rul_metrics

    # 3. Defect Detector
    print('\n' + '-' * 50)
    print('Training Defect Detector (CNN)...')
    print('-' * 50)
    _, defect_metrics = train_defect_detector()
    all_metrics['models']['defect_detector'] = defect_metrics

    all_metrics['train_end'] = datetime.now().isoformat()
    save_metrics(all_metrics)

    print('\n' + '=' * 60)
    print('  Training complete!')
    print('=' * 60)

    # Print summary
    print('\nModel Summary:')
    for name, m in all_metrics['models'].items():
        print(f'  {name}:')
        for k, v in m.items():
            print(f'    {k}: {v}')


if __name__ == '__main__':
    main()
