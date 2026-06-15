"""
@author: Samah SHAYYA
@date: 15-Jun-2026

@description: REST API endpoints for model management and inspection.
Provides model metadata, metrics, prediction history, and drift monitoring.
"""

import json
import logging
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException

from app.inference import _models, _metrics, _scalers, load_models

router: APIRouter = APIRouter(prefix='/api/v1/ai')
logger = logging.getLogger(__name__)

MODELS_DIR: str = os.getenv('MODELS_DIR', '/app/models')

# In-memory prediction log (last 1000 predictions)
_prediction_log: list[dict[str, Any]] = []
MAX_LOG_SIZE: int = 1000


def log_prediction(prediction: dict[str, Any]):
    """Append a prediction to the in-memory log."""
    global _prediction_log
    _prediction_log.append(prediction)
    if len(_prediction_log) > MAX_LOG_SIZE:
        _prediction_log = _prediction_log[-MAX_LOG_SIZE:]


def get_model_info() -> list[dict[str, Any]]:
    """Build model info list from loaded models and metrics."""
    models_dir = Path(MODELS_DIR)
    info = []

    model_defs = [
        {
            'id': 'anomaly_detector',
            'name': 'AnomalyDetectionAutoencoder',
            'type': 'autoencoder',
            'description': 'Undercomplete autoencoder for multivariate sensor anomaly detection',
            'input': '8 sensor dimensions (temperature, vibration, pressure, rpm, current, torque, humidity, flow)',
            'output': 'Reconstruction error MSE, anomaly flag, health score',
            'framework': 'tensorflow',
            'version': '1.0.0',
            'filename': 'anomaly_detector.keras',
        },
        {
            'id': 'rul_predictor',
            'name': 'RULPredictor',
            'type': 'lstm',
            'description': 'LSTM-based Remaining Useful Life predictor for predictive maintenance',
            'input': '32-step sequence of 8 sensor dimensions',
            'output': 'RUL percentage (0-1), health score, days to maintenance',
            'framework': 'tensorflow',
            'version': '1.0.0',
            'filename': 'rul_predictor.keras',
        },
        {
            'id': 'defect_detector',
            'name': 'DefectDetector',
            'type': 'cnn',
            'description': '1D CNN for defect detection in production quality control',
            'input': '32-step sequence of 8 sensor dimensions',
            'output': 'Defect probability (0-1), binary classification, confidence',
            'framework': 'tensorflow',
            'version': '1.0.0',
            'filename': 'defect_detector.keras',
        },
    ]

    for model_def in model_defs:
        mid = model_def['id']
        model_file = models_dir / model_def['filename']
        metrics = _metrics.get('models', {}).get(mid, {})

        info.append({
            **model_def,
            'loaded': mid in _models,
            'file_exists': model_file.exists(),
            'file_size_bytes': model_file.stat().st_size if model_file.exists() else 0,
            'metrics': metrics,
            'last_loaded': datetime.now(timezone.utc).isoformat() if mid in _models else None,
        })

    return info


@router.get('/models')
async def list_models():
    """List all available ML models with metadata and metrics."""
    return {'models': get_model_info(), 'count': len(get_model_info())}


@router.get('/models/{model_id}')
async def get_model(model_id: str):
    """Get detailed information about a specific model."""
    models_list = get_model_info()
    for m in models_list:
        if m['id'] == model_id:
            return m
    raise HTTPException(status_code=404, detail=f'Model {model_id} not found')


@router.get('/models/{model_id}/architecture')
async def get_model_architecture(model_id: str):
    """Get model architecture summary (layer info)."""
    model = _models.get(model_id)
    if model is None:
        raise HTTPException(status_code=404, detail=f'Model {model_id} not loaded')

    layers = []
    for layer in model.layers:
        layer_info = {
            'name': layer.name,
            'type': type(layer).__name__,
            'trainable': layer.trainable,
        }
        if hasattr(layer, 'input_shape') and layer.input_shape:
            layer_info['input_shape'] = [list(s) if s else None for s in layer.input_shape]
        if hasattr(layer, 'output_shape') and layer.output_shape:
            layer_info['output_shape'] = [list(s) if s else None for s in layer.output_shape]
        if hasattr(layer, 'units'):
            layer_info['units'] = layer.units
        layers.append(layer_info)

    total_params = int(model.count_params())
    trainable_params = total_params
    if hasattr(model, 'trainable_weights') and model.trainable_weights:
        import tensorflow as tf
        trainable_params = int(sum(tf.size(w).numpy() for w in model.trainable_weights))

    return {
        'model_id': model_id,
        'name': model.name,
        'layers': layers,
        'layer_count': len(layers),
        'total_parameters': total_params,
        'trainable_parameters': trainable_params,
    }


@router.get('/metrics')
async def get_metrics():
    """Get model training metrics and performance data."""
    return {
        'metrics': _metrics,
        'models_loaded': list(_models.keys()),
        'scalers_loaded': list(_scalers.keys()),
    }


@router.get('/predictions')
async def get_predictions(limit: int = 50):
    """Get recent prediction log."""
    return {
        'predictions': _prediction_log[-limit:],
        'total_logged': len(_prediction_log),
    }


@router.get('/predictions/summary')
async def get_prediction_summary():
    """Get summary statistics of recent predictions."""
    if not _prediction_log:
        return {'total': 0, 'summary': {}}

    total = len(_prediction_log)
    by_type: dict[str, int] = {}
    by_alert: dict[str, int] = {}
    by_model: dict[str, int] = {}

    for p in _prediction_log:
        pt = p.get('prediction_type', 'unknown')
        by_type[pt] = by_type.get(pt, 0) + 1

        alert = p.get('triggered_alert')
        if alert:
            by_alert[alert] = by_alert.get(alert, 0) + 1

        mn = p.get('model_name', 'unknown')
        by_model[mn] = by_model.get(mn, 0) + 1

    return {
        'total': total,
        'by_prediction_type': by_type,
        'by_alert': by_alert,
        'by_model': by_model,
        'anomaly_rate': round(by_alert.get('critical', 0) / max(total, 1) * 100, 2),
        'warning_rate': round(by_alert.get('warning', 0) / max(total, 1) * 100, 2),
    }


@router.post('/reload')
async def reload_models():
    """Reload all models from disk."""
    try:
        load_models()
        return {'status': 'ok', 'models_loaded': list(_models.keys())}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get('/drift')
async def get_drift_report():
    """Simple drift detection: compare recent prediction distributions."""
    if len(_prediction_log) < 10:
        return {'status': 'insufficient_data', 'message': 'Need at least 10 predictions'}

    recent = _prediction_log[-50:]
    older = _prediction_log[:-50] if len(_prediction_log) > 50 else _prediction_log

    # Compare confidence distributions
    recent_conf = [p.get('confidence', 0.5) for p in recent if p.get('confidence') is not None]
    older_conf = [p.get('confidence', 0.5) for p in older if p.get('confidence') is not None]

    drift_detected = False
    drift_score = 0.0

    if recent_conf and older_conf:
        import numpy as np
        mean_recent = float(np.mean(recent_conf))
        mean_older = float(np.mean(older_conf))
        drift_score = round(abs(mean_recent - mean_older), 4)
        drift_detected = drift_score > 0.1

    return {
        'drift_detected': drift_detected,
        'drift_score': drift_score,
        'recent_sample_size': len(recent),
        'older_sample_size': len(older),
        'recent_mean_confidence': round(float(np.mean(recent_conf)), 4) if recent_conf else None,
        'older_mean_confidence': round(float(np.mean(older_conf)), 4) if older_conf else None,
    }
