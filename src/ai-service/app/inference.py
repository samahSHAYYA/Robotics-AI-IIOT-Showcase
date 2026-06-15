"""
@author: Samah SHAYYA
@date: 15-Jun-2026

@description: Real TensorFlow model inference for the showcase.
Loads trained .keras models from /app/models/ and runs inference
on sensor events. Falls back to mock results if models unavailable.
"""

import json
import logging
import os
import random
from pathlib import Path
from typing import Any

import numpy as np

logger = logging.getLogger(__name__)

MODELS_DIR: str = os.getenv('MODELS_DIR', '/app/models')

# Global model cache
_models: dict[str, Any] = {}
_scalers: dict[str, Any] = {}
_metrics: dict[str, Any] = {}
_model_loaded: bool = False

N_SENSORS: int = 8


def _load_joblib(path: Path):
    """Lazy-load joblib."""
    try:
        import joblib
        return joblib.load(path)
    except Exception:
        return None


def load_models():
    """Load all available TensorFlow models and scalers from disk."""
    global _models, _scalers, _metrics, _model_loaded

    models_dir = Path(MODELS_DIR)
    if not models_dir.exists():
        logger.warning('Models directory %s does not exist. Using mock fallback.', MODELS_DIR)
        _model_loaded = False
        return

    # Load metrics
    metrics_path = models_dir / 'model_metrics.json'
    if metrics_path.exists():
        try:
            with open(metrics_path) as f:
                _metrics = json.load(f)
        except Exception as e:
            logger.warning('Failed to load model_metrics.json: %s', e)

    # Try loading TF models
    import tensorflow as tf
    model_files = {
        'anomaly_detector': models_dir / 'anomaly_detector.keras',
        'rul_predictor': models_dir / 'rul_predictor.keras',
        'defect_detector': models_dir / 'defect_detector.keras',
    }

    for name, path in model_files.items():
        if path.exists():
            try:
                _models[name] = tf.keras.models.load_model(str(path))
                logger.info('Loaded model: %s', name)
            except Exception as e:
                logger.warning('Failed to load model %s: %s', name, e)

    # Load scalers
    scaler_files = {
        'anomaly_scaler': models_dir / 'anomaly_scaler.joblib',
        'defect_scaler': models_dir / 'defect_scaler.joblib',
    }
    for name, path in scaler_files.items():
        if path.exists():
            s = _load_joblib(path)
            if s is not None:
                _scalers[name] = s
                logger.info('Loaded scaler: %s', name)

    _model_loaded = len(_models) > 0
    if _model_loaded:
        logger.info('Loaded %d model(s): %s', len(_models), list(_models.keys()))
    else:
        logger.warning('No TF models loaded. Using mock fallback.')


def _prepare_sensor_vector(event_data: dict[str, Any]) -> np.ndarray | None:
    """Extract sensor readings from event data into a fixed-length vector."""
    readings = event_data.get('readings') or event_data.get('data') or event_data.get('sensors')
    if isinstance(readings, dict):
        # Named sensors -> ordered vector
        sensor_keys = ['temperature', 'vibration', 'pressure', 'rpm',
                       'current', 'torque', 'humidity', 'flow']
        vec = []
        for k in sensor_keys:
            val = readings.get(k, 0.0)
            try:
                vec.append(float(val))
            except (ValueError, TypeError):
                vec.append(0.0)
        return np.array(vec, dtype=np.float32)
    elif isinstance(readings, (list, tuple)) and len(readings) >= 1:
        try:
            arr = np.array(readings, dtype=np.float32).flatten()
            if len(arr) >= N_SENSORS:
                return arr[:N_SENSORS]
            return np.pad(arr, (0, N_SENSORS - len(arr)))
        except (ValueError, TypeError):
            return None
    return None


def _infer_anomaly(sensor_vec: np.ndarray) -> dict[str, Any]:
    """Run anomaly detection autoencoder on a single sensor reading."""
    model = _models.get('anomaly_detector')
    scaler = _scalers.get('anomaly_scaler')

    if model is None:
        # Mock fallback
        health = random.uniform(60.0, 100.0)
        return {
            'health_score': round(health, 1),
            'anomaly_score': round(random.uniform(0.0, 0.3), 4),
            'is_anomaly': health < 65,
            'risk_level': 'low' if health > 80 else 'medium' if health > 60 else 'high',
            'model': 'mock_fallback',
        }

    try:
        vec = sensor_vec.reshape(1, -1)
        if scaler is not None:
            vec = scaler.transform(vec)

        reconstructed = model.predict(vec, verbose=0)
        mse = float(np.mean(np.square(vec - reconstructed)))

        threshold = _metrics.get('models', {}).get('anomaly_detector', {}).get('threshold', 0.1)
        is_anomaly = mse > threshold

        # Health score is inverse of reconstruction error
        health = max(0.0, min(100.0, 100.0 * (1.0 - mse / (threshold * 3))))

        return {
            'health_score': round(health, 1),
            'anomaly_score': round(mse, 4),
            'is_anomaly': bool(is_anomaly),
            'threshold': round(threshold, 4),
            'risk_level': 'low' if health > 80 else 'medium' if health > 60 else 'high',
            'model': 'anomaly_detector',
        }
    except Exception as e:
        logger.error('Anomaly inference error: %s', e)
        return {'health_score': 50.0, 'anomaly_score': 0.5, 'is_anomaly': True,
                'risk_level': 'unknown', 'error': str(e), 'model': 'error'}


def _infer_rul(sequence: np.ndarray) -> dict[str, Any]:
    """Predict Remaining Useful Life from a sensor sequence."""
    model = _models.get('rul_predictor')
    if model is None:
        health = random.uniform(60.0, 100.0)
        rul_pct = health / 100.0
        return {
            'rul_percentage': round(rul_pct, 3),
            'days_to_maintenance': max(0, int((health - 50) * 2)),
            'health_score': round(health, 1),
            'confidence': round(random.uniform(0.7, 0.95), 3),
            'model': 'mock_fallback',
        }

    try:
        # Expect shape (seq_len, n_sensors)
        if sequence.ndim == 1:
            sequence = sequence.reshape(1, -1)
        if sequence.ndim == 2:
            sequence = sequence.reshape(1, *sequence.shape)

        pred = model.predict(sequence, verbose=0)
        rul_pct = float(np.clip(pred[0][0], 0.0, 1.0))
        health = rul_pct * 100.0

        return {
            'rul_percentage': round(rul_pct, 3),
            'days_to_maintenance': max(0, int(rul_pct * 100)),
            'health_score': round(health, 1),
            'confidence': round(min(rul_pct + 0.1, 0.99), 3),
            'model': 'rul_predictor',
        }
    except Exception as e:
        logger.error('RUL inference error: %s', e)
        return {'rul_percentage': 0.5, 'days_to_maintenance': 30,
                'health_score': 50.0, 'confidence': 0.5, 'error': str(e), 'model': 'error'}


def _infer_defect(sequence: np.ndarray) -> dict[str, Any]:
    """Detect defects from sensor sequence."""
    model = _models.get('defect_detector')
    scaler = _scalers.get('defect_scaler')

    if model is None:
        return {
            'defect_probability': round(random.uniform(0.01, 0.3), 4),
            'has_defect': random.random() > 0.85,
            'confidence': round(random.uniform(0.85, 0.99), 3),
            'inspection_pass': random.random() > 0.15,
            'model': 'mock_fallback',
        }

    try:
        if sequence.ndim == 1:
            sequence = sequence.reshape(1, 1, -1)
        elif sequence.ndim == 2:
            sequence = sequence.reshape(1, *sequence.shape)

        # Ensure correct sequence length
        if sequence.shape[1] != 32:
            seq_len = sequence.shape[1]
            if seq_len > 32:
                sequence = sequence[:, :32, :]
            else:
                pad_width = ((0, 0), (0, 32 - seq_len), (0, 0))
                sequence = np.pad(sequence, pad_width)

        if scaler is not None:
            orig_shape = sequence.shape
            flat = sequence.reshape(-1, orig_shape[-1])
            scaled = scaler.transform(flat)
            sequence = scaled.reshape(orig_shape)

        pred = model.predict(sequence, verbose=0)
        defect_prob = float(pred[0][0])
        has_defect = defect_prob > 0.5

        return {
            'defect_probability': round(defect_prob, 4),
            'has_defect': bool(has_defect),
            'confidence': round(abs(defect_prob - 0.5) * 2, 4),
            'inspection_pass': not has_defect,
            'model': 'defect_detector',
        }
    except Exception as e:
        logger.error('Defect inference error: %s', e)
        return {'defect_probability': 0.5, 'has_defect': False,
                'confidence': 0.0, 'inspection_pass': True,
                'error': str(e), 'model': 'error'}


EVENT_TYPE_MODEL_MAP: dict[str, str] = {
    'sensor.reading': 'anomaly',
    'sensor.batch': 'rul',
    'camera.frame': 'defect',
    'quality.check': 'defect',
}

PREDICTION_TYPE_MAP: dict[str, str] = {
    'anomaly': 'anomaly_detection',
    'rul': 'rul_prediction',
    'defect': 'defect_detection',
}

MODEL_NAME_MAP: dict[str, str] = {
    'anomaly': 'AnomalyDetectionAutoencoder',
    'rul': 'RULPredictor',
    'defect': 'DefectDetector',
}


def run_inference(event_data: dict[str, Any]) -> dict[str, Any]:
    """
    Runs real TF model inference on a single event payload.
    Falls back to mock inference if models are not loaded.

    @param event_data: Raw event fields from Redis stream.

    @return prediction: Dict with model_name, prediction_type, confidence, result.
    """
    event_type: str = event_data.get('event_type', 'sensor.reading')
    inference_type: str = EVENT_TYPE_MODEL_MAP.get(event_type, 'anomaly')
    model_name: str = MODEL_NAME_MAP.get(inference_type, 'default-model')
    prediction_type: str = PREDICTION_TYPE_MAP.get(inference_type, 'anomaly_detection')

    sensor_vec = _prepare_sensor_vector(event_data)

    if sensor_vec is None:
        # Create a synthetic vector from event data fields
        sensor_vec = np.array([
            float(event_data.get(k, random.uniform(60, 70)))
            for k in ['temperature', 'vibration', 'pressure', 'rpm',
                      'current', 'torque', 'humidity', 'flow']
        ], dtype=np.float32)

    result: dict[str, Any] = {}

    if inference_type == 'anomaly':
        result = _infer_anomaly(sensor_vec)
    elif inference_type == 'rul':
        # Build a sequence from the vector (tile it to 32 steps)
        sequence = np.tile(sensor_vec, (32, 1))
        result = _infer_rul(sequence)
    elif inference_type == 'defect':
        sequence = np.tile(sensor_vec, (32, 1))
        result = _infer_defect(sequence)

    confidence = result.get('confidence', result.get('anomaly_score',
                            result.get('defect_probability', 0.5)))

    triggered_alert: str | None = None
    if result.get('is_anomaly', False):
        triggered_alert = 'warning' if result.get('risk_level') == 'medium' else 'critical'
    elif result.get('has_defect', False):
        triggered_alert = 'critical'
    elif result.get('health_score', 100) is not None and result.get('health_score', 100) < 60:
        triggered_alert = 'warning'

    return {
        'event_type': 'ml.prediction',
        'model_name': model_name,
        'prediction_type': prediction_type,
        'confidence': float(confidence) if confidence is not None else 0.5,
        'result': result,
        'triggered_alert': triggered_alert,
        'inference_type': inference_type,
    }
