"""
@author: Samah SHAYYA
@date: 15-Jun-2026

@description: Proxy routes for ai-service REST endpoints.
Forwards /api/v1/ai/* requests to the ai-service container.
"""

import logging

from fastapi import APIRouter, Depends, Request
from httpx import AsyncClient, HTTPError

from app.deps import get_current_user, require_role
from app.db import User

router: APIRouter = APIRouter(prefix='/api/v1/ai')
logger = logging.getLogger(__name__)

AI_SERVICE_URL: str = 'http://ai-service:8002'

client: AsyncClient = AsyncClient(base_url=AI_SERVICE_URL, timeout=30)


async def proxy_request(path: str, request: Request) -> dict:
    """Forward a request to the ai-service and return JSON response."""
    method = request.method
    url = f'{AI_SERVICE_URL}{path}'
    params = dict(request.query_params)
    headers = {'Content-Type': 'application/json'}

    try:
        if method == 'GET':
            resp = await client.get(path, params=params, headers=headers)
        elif method == 'POST':
            body = await request.json()
            resp = await client.post(path, json=body, headers=headers)
        else:
            return {'error': f'Unsupported method: {method}'}
        resp.raise_for_status()
        return resp.json()
    except HTTPError as e:
        logger.error('Proxy error for %s: %s', path, e)
        return {'error': f'ai-service unreachable: {e}', 'detail': str(e)}
    except Exception as e:
        logger.error('Unexpected proxy error for %s: %s', path, e)
        return {'error': str(e)}


@router.get('/models')
async def list_models(
    request: Request,
    user: User = Depends(require_role('viewer')),
):
    """Proxy: list all ML models."""
    return await proxy_request('/api/v1/ai/models', request)


@router.get('/models/{model_id}')
async def get_model(
    model_id: str,
    request: Request,
    user: User = Depends(require_role('viewer')),
):
    """Proxy: get model details."""
    return await proxy_request(f'/api/v1/ai/models/{model_id}', request)


@router.get('/models/{model_id}/architecture')
async def get_model_architecture(
    model_id: str,
    request: Request,
    user: User = Depends(require_role('viewer')),
):
    """Proxy: get model architecture."""
    return await proxy_request(f'/api/v1/ai/models/{model_id}/architecture', request)


@router.get('/metrics')
async def get_metrics(
    request: Request,
    user: User = Depends(require_role('viewer')),
):
    """Proxy: get model metrics."""
    return await proxy_request('/api/v1/ai/metrics', request)


@router.get('/predictions')
async def get_predictions(
    request: Request,
    user: User = Depends(require_role('viewer')),
):
    """Proxy: get prediction log."""
    return await proxy_request('/api/v1/ai/predictions', request)


@router.get('/predictions/summary')
async def get_prediction_summary(
    request: Request,
    user: User = Depends(require_role('viewer')),
):
    """Proxy: get prediction summary stats."""
    return await proxy_request('/api/v1/ai/predictions/summary', request)


@router.post('/reload')
async def reload_models(
    request: Request,
    user: User = Depends(require_role('super_admin')),
):
    """Proxy: reload all models (admin only)."""
    return await proxy_request('/api/v1/ai/reload', request)


@router.get('/drift')
async def get_drift(
    request: Request,
    user: User = Depends(require_role('viewer')),
):
    """Proxy: get drift report."""
    return await proxy_request('/api/v1/ai/drift', request)
