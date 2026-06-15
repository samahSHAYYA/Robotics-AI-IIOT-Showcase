import { useState, useEffect, useCallback } from 'react'
import { authFetchJson } from '../utils/auth-fetch'

interface ModelInfo {
  id: string
  name: string
  type: string
  description: string
  input: string
  output: string
  framework: string
  version: string
  loaded: boolean
  file_exists: boolean
  file_size_bytes: number
  metrics: Record<string, number>
  last_loaded: string | null
}

interface ModelLayer {
  name: string
  type: string
  trainable: boolean
  input_shape?: number[][] | null
  output_shape?: number[][] | null
  units?: number
}

interface ArchitectureInfo {
  model_id: string
  name: string
  layers: ModelLayer[]
  layer_count: number
  total_parameters: number
  trainable_parameters: number
}

interface MetricsInfo {
  metrics: {
    train_start: string
    train_end: string
    tf_version: string
    models: Record<string, Record<string, number>>
  }
  models_loaded: string[]
  scalers_loaded: string[]
}

interface PredictionSummary {
  total: number
  by_prediction_type: Record<string, number>
  by_alert: Record<string, number>
  by_model: Record<string, number>
  anomaly_rate: number
  warning_rate: number
}

interface DriftReport {
  status?: string
  drift_detected: boolean
  drift_score: number
  recent_sample_size: number
  older_sample_size: number
  recent_mean_confidence: number | null
  older_mean_confidence: number | null
}

type TabId = 'overview' | 'architecture' | 'predictions' | 'drift'

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i]
}

function ModelTypeBadge({ type }: { type: string }) {
  const colors: Record<string, string> = {
    autoencoder: '#6366f1',
    lstm: '#8b5cf6',
    cnn: '#06b6d4',
  }
  return (
    <span style={{
      display: 'inline-block',
      padding: '2px 8px',
      borderRadius: '4px',
      fontSize: '11px',
      fontWeight: 600,
      color: '#fff',
      backgroundColor: colors[type] || '#6b7280',
      textTransform: 'uppercase',
      letterSpacing: '0.5px',
    }}>
      {type}
    </span>
  )
}

function MetricCard({ label, value, unit, color }: { label: string; value: string | number; unit?: string; color?: string }) {
  return (
    <div style={{
      background: 'var(--card-bg, #1e293b)',
      borderRadius: '8px',
      padding: '12px 16px',
      border: '1px solid var(--border-color, #334155)',
    }}>
      <div style={{ fontSize: '11px', color: 'var(--text-secondary, #94a3b8)', marginBottom: '4px' }}>{label}</div>
      <div style={{ fontSize: '20px', fontWeight: 700, color: color || 'var(--text-primary, #f1f5f9)' }}>
        {typeof value === 'number' ? value.toLocaleString() : value}
        {unit && <span style={{ fontSize: '13px', fontWeight: 400, marginLeft: '4px', color: 'var(--text-secondary, #94a3b8)' }}>{unit}</span>}
      </div>
    </div>
  )
}

function GaugeBar({ label, value, max = 100, color }: { label: string; value: number; max?: number; color?: string }) {
  const pct = Math.min(100, (value / max) * 100)
  const barColor = color || (pct > 80 ? '#22c55e' : pct > 50 ? '#eab308' : '#ef4444')
  return (
    <div style={{ marginBottom: '8px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '3px' }}>
        <span>{label}</span>
        <span style={{ fontWeight: 600 }}>{value.toFixed(2)}</span>
      </div>
      <div style={{ height: '6px', background: 'var(--border-color, #334155)', borderRadius: '3px', overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: barColor, borderRadius: '3px', transition: 'width 0.5s ease' }} />
      </div>
    </div>
  )
}

export default function AIModelsPanel() {
  const [models, setModels] = useState<ModelInfo[]>([])
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null)
  const [architecture, setArchitecture] = useState<ArchitectureInfo | null>(null)
  const [metrics, setMetrics] = useState<MetricsInfo | null>(null)
  const [predictionSummary, setPredictionSummary] = useState<PredictionSummary | null>(null)
  const [drift, setDrift] = useState<DriftReport | null>(null)
  const [activeTab, setActiveTab] = useState<TabId>('overview')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const fetchAll = useCallback(async () => {
    setError(null)
    try {
      const [modelsData, metricsData, predSummary, driftData] = await Promise.all([
        authFetchJson('/api/v1/ai/models'),
        authFetchJson('/api/v1/ai/metrics'),
        authFetchJson('/api/v1/ai/predictions/summary'),
        authFetchJson('/api/v1/ai/drift'),
      ])
      setModels(modelsData.models || [])
      setMetrics(metricsData)
      setPredictionSummary(predSummary)
      setDrift(driftData)
    } catch (err) {
      setError('Failed to fetch AI model data. Is the ai-service running?')
      console.error(err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchAll()
    const interval = setInterval(fetchAll, 10000)
    return () => clearInterval(interval)
  }, [fetchAll])

  const fetchArchitecture = useCallback(async (modelId: string) => {
    try {
      const data = await authFetchJson(`/api/v1/ai/models/${modelId}/architecture`)
      setArchitecture(data)
    } catch {
      setArchitecture(null)
    }
  }, [])

  useEffect(() => {
    if (selectedModelId) {
      fetchArchitecture(selectedModelId)
    } else {
      setArchitecture(null)
    }
  }, [selectedModelId, fetchArchitecture])

  const handleRefresh = async () => {
    setRefreshing(true)
    await fetchAll()
    if (selectedModelId) await fetchArchitecture(selectedModelId)
    setRefreshing(false)
  }

  if (loading) {
    return (
      <div className="panel" style={{ padding: '24px', textAlign: 'center', color: 'var(--text-secondary, #94a3b8)' }}>
        <div style={{ fontSize: '14px', marginBottom: '8px' }}>Loading AI models...</div>
        <div style={{ fontSize: '12px' }}>Connecting to ai-service API</div>
      </div>
    )
  }

  if (error && models.length === 0) {
    return (
      <div className="panel" style={{ padding: '24px' }}>
        <div style={{ color: '#ef4444', marginBottom: '12px', fontWeight: 600 }}>⚠ Connection Error</div>
        <div style={{ color: 'var(--text-secondary, #94a3b8)', fontSize: '13px', marginBottom: '12px' }}>{error}</div>
        <button onClick={handleRefresh} style={{
          padding: '6px 16px', borderRadius: '6px', border: '1px solid var(--border-color, #334155)',
          background: 'var(--card-bg, #1e293b)', color: 'var(--text-primary, #f1f5f9)', cursor: 'pointer',
        }}>Retry</button>
      </div>
    )
  }

  const selectedModel = models.find(m => m.id === selectedModelId)
  const loadedCount = models.filter(m => m.loaded).length

  return (
    <div className="panel" style={{ padding: '16px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '16px' }}>🧠 AI Model Inspector</h3>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary, #94a3b8)', marginTop: '2px' }}>
            {loadedCount}/{models.length} models loaded · TensorFlow backend
            {metrics && <span> · v{metrics.metrics?.tf_version || '?'}</span>}
          </div>
        </div>
        <button onClick={handleRefresh} style={{
          padding: '4px 12px', borderRadius: '6px', border: '1px solid var(--border-color, #334155)',
          background: 'var(--card-bg, #1e293b)', color: 'var(--text-primary, #f1f5f9)', cursor: 'pointer',
          fontSize: '12px', opacity: refreshing ? 0.6 : 1,
        }}>
          {refreshing ? '⟳ Refreshing...' : '⟳ Refresh'}
        </button>
      </div>

      {/* Summary metrics row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px', marginBottom: '16px' }}>
        <MetricCard label="Models" value={models.length} unit="total" color="#6366f1" />
        <MetricCard label="Loaded" value={loadedCount} unit="active" color={loadedCount > 0 ? '#22c55e' : '#ef4444'} />
        <MetricCard
          label="Predictions"
          value={predictionSummary?.total ?? 0}
          unit="logged"
          color="#06b6d4"
        />
        <MetricCard
          label="Anomaly Rate"
          value={predictionSummary?.anomaly_rate ?? 0}
          unit="%"
          color={(predictionSummary?.anomaly_rate ?? 0) > 10 ? '#ef4444' : '#22c55e'}
        />
        <MetricCard
          label="Drift Score"
          value={drift?.drift_score ?? 0}
          unit=""
          color={drift?.drift_detected ? '#ef4444' : '#22c55e'}
        />
      </div>

      {/* Model cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '12px', marginBottom: '16px' }}>
        {models.map(model => (
          <div
            key={model.id}
            onClick={() => setSelectedModelId(selectedModelId === model.id ? null : model.id)}
            style={{
              background: 'var(--card-bg, #1e293b)',
              borderRadius: '8px',
              border: `1px solid ${selectedModelId === model.id ? '#6366f1' : 'var(--border-color, #334155)'}`,
              padding: '14px',
              cursor: 'pointer',
              transition: 'border-color 0.2s',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '8px' }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: '14px', marginBottom: '2px' }}>{model.name}</div>
                <ModelTypeBadge type={model.type} />
              </div>
              <div style={{
                width: '8px', height: '8px', borderRadius: '50%',
                background: model.loaded ? '#22c55e' : model.file_exists ? '#eab308' : '#ef4444',
                flexShrink: 0,
              }} title={model.loaded ? 'Loaded' : model.file_exists ? 'Not loaded' : 'Missing'} />
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary, #94a3b8)', marginBottom: '8px', lineHeight: 1.4 }}>
              {model.description}
            </div>
            {model.file_exists && (
              <div style={{ fontSize: '11px', color: 'var(--text-secondary, #94a3b8)' }}>
                Size: {formatBytes(model.file_size_bytes)}
                {model.last_loaded && ` · Loaded: ${new Date(model.last_loaded).toLocaleTimeString()}`}
              </div>
            )}
            {Object.keys(model.metrics).length > 0 && (
              <div style={{ marginTop: '8px' }}>
                {model.metrics.val_accuracy && <GaugeBar label="Validation Accuracy" value={model.metrics.val_accuracy} max={1} color="#22c55e" />}
                {model.metrics.val_mae && <GaugeBar label="Validation MAE" value={1 - model.metrics.val_mae} max={1} color="#06b6d4" />}
                {model.metrics.anomaly_accuracy && <GaugeBar label="Anomaly Detection Accuracy" value={model.metrics.anomaly_accuracy} max={1} color="#6366f1" />}
                {model.metrics.val_loss && <GaugeBar label="Validation Loss" value={Math.min(1, model.metrics.val_loss)} max={1} color="#eab308" />}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Detailed view for selected model */}
      {selectedModel && (
        <div style={{
          background: 'var(--card-bg, #1e293b)',
          borderRadius: '8px',
          border: '1px solid var(--border-color, #334155)',
          padding: '16px',
          marginBottom: '16px',
        }}>
          {/* Sub-tabs */}
          <div style={{ display: 'flex', gap: '4px', marginBottom: '14px', borderBottom: '1px solid var(--border-color, #334155)', paddingBottom: '8px' }}>
            {(['overview', 'architecture', 'predictions', 'drift'] as TabId[]).map(tab => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                style={{
                  padding: '4px 12px',
                  borderRadius: '4px',
                  border: 'none',
                  background: activeTab === tab ? 'var(--accent, #6366f1)' : 'transparent',
                  color: activeTab === tab ? '#fff' : 'var(--text-secondary, #94a3b8)',
                  cursor: 'pointer',
                  fontSize: '12px',
                  fontWeight: activeTab === tab ? 600 : 400,
                }}
              >
                {tab.charAt(0).toUpperCase() + tab.slice(1)}
              </button>
            ))}
          </div>

          {/* Overview tab */}
          {activeTab === 'overview' && (
            <div style={{ fontSize: '13px', lineHeight: 1.6 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '4px 12px' }}>
                <span style={{ color: 'var(--text-secondary, #94a3b8)' }}>Model ID</span>
                <span>{selectedModel.id}</span>
                <span style={{ color: 'var(--text-secondary, #94a3b8)' }}>Type</span>
                <span><ModelTypeBadge type={selectedModel.type} /></span>
                <span style={{ color: 'var(--text-secondary, #94a3b8)' }}>Framework</span>
                <span>{selectedModel.framework} {selectedModel.version}</span>
                <span style={{ color: 'var(--text-secondary, #94a3b8)' }}>Status</span>
                <span style={{ color: selectedModel.loaded ? '#22c55e' : '#eab308' }}>
                  {selectedModel.loaded ? '● Loaded in memory' : '○ On disk, not loaded'}
                </span>
                <span style={{ color: 'var(--text-secondary, #94a3b8)' }}>File Size</span>
                <span>{formatBytes(selectedModel.file_size_bytes)}</span>
                {selectedModel.last_loaded && (
                  <>
                    <span style={{ color: 'var(--text-secondary, #94a3b8)' }}>Last Loaded</span>
                    <span>{new Date(selectedModel.last_loaded).toLocaleString()}</span>
                  </>
                )}
              </div>
              <div style={{ marginTop: '12px', padding: '10px', background: 'rgba(99,102,241,0.08)', borderRadius: '6px', border: '1px solid rgba(99,102,241,0.2)' }}>
                <div style={{ fontWeight: 600, fontSize: '12px', marginBottom: '4px', color: '#6366f1' }}>Input</div>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary, #94a3b8)' }}>{selectedModel.input}</div>
                <div style={{ fontWeight: 600, fontSize: '12px', marginTop: '8px', marginBottom: '4px', color: '#6366f1' }}>Output</div>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary, #94a3b8)' }}>{selectedModel.output}</div>
              </div>
            </div>
          )}

          {/* Architecture tab */}
          {activeTab === 'architecture' && (
            <div>
              {architecture ? (
                <>
                  <div style={{ display: 'flex', gap: '12px', marginBottom: '12px' }}>
                    <MetricCard label="Total Parameters" value={architecture.total_parameters.toLocaleString()} color="#6366f1" />
                    <MetricCard label="Trainable" value={architecture.trainable_parameters.toLocaleString()} color="#22c55e" />
                    <MetricCard label="Layers" value={architecture.layer_count} color="#06b6d4" />
                  </div>
                  <div style={{ fontSize: '12px', fontWeight: 600, marginBottom: '8px' }}>Layer Graph</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    {architecture.layers.map((layer, i) => (
                      <div key={i} style={{
                        display: 'flex', alignItems: 'center', gap: '8px',
                        padding: '6px 10px', borderRadius: '4px',
                        background: i % 2 === 0 ? 'rgba(99,102,241,0.05)' : 'transparent',
                        fontSize: '12px',
                      }}>
                        <div style={{
                          width: '20px', height: '20px', borderRadius: '4px',
                          background: '#6366f1', display: 'flex', alignItems: 'center', justifyContent: 'center',
                          color: '#fff', fontSize: '9px', fontWeight: 700, flexShrink: 0,
                        }}>{i + 1}</div>
                        <div style={{ fontWeight: 500, minWidth: '140px' }}>{layer.name}</div>
                        <div style={{ color: 'var(--text-secondary, #94a3b8)', fontFamily: 'monospace', fontSize: '11px' }}>{layer.type}</div>
                        {layer.units && <div style={{ color: '#6366f1', fontSize: '11px' }}>{layer.units} units</div>}
                        {layer.input_shape && layer.input_shape[0] && (
                          <div style={{ color: 'var(--text-secondary, #94a3b8)', fontSize: '10px', fontFamily: 'monospace' }}>
                            [{layer.input_shape[0].filter(s => s !== null).join(', ')}]
                          </div>
                        )}
                        <div style={{ marginLeft: 'auto', fontSize: '10px', color: 'var(--text-secondary, #94a3b8)' }}>
                          {layer.trainable ? 'trainable' : 'frozen'}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div style={{ color: 'var(--text-secondary, #94a3b8)', fontSize: '13px', textAlign: 'center', padding: '20px' }}>
                  Model not loaded — architecture unavailable
                </div>
              )}
            </div>
          )}

          {/* Predictions tab */}
          {activeTab === 'predictions' && (
            <div>
              {predictionSummary && predictionSummary.total > 0 ? (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '8px', marginBottom: '12px' }}>
                    <MetricCard label="Total" value={predictionSummary.total} color="#6366f1" />
                    <MetricCard label="Anomaly Rate" value={predictionSummary.anomaly_rate} unit="%" color={predictionSummary.anomaly_rate > 10 ? '#ef4444' : '#22c55e'} />
                    <MetricCard label="Warning Rate" value={predictionSummary.warning_rate} unit="%" color={predictionSummary.warning_rate > 20 ? '#eab308' : '#22c55e'} />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <div style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px' }}>By Model</div>
                      {Object.entries(predictionSummary.by_model).map(([model, count]) => (
                        <div key={model} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', padding: '2px 0' }}>
                          <span style={{ color: 'var(--text-secondary, #94a3b8)' }}>{model}</span>
                          <span style={{ fontWeight: 600 }}>{count}</span>
                        </div>
                      ))}
                    </div>
                    <div>
                      <div style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px' }}>By Prediction Type</div>
                      {Object.entries(predictionSummary.by_prediction_type).map(([type, count]) => (
                        <div key={type} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', padding: '2px 0' }}>
                          <span style={{ color: 'var(--text-secondary, #94a3b8)' }}>{type.replace(/_/g, ' ')}</span>
                          <span style={{ fontWeight: 600 }}>{count}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <div style={{ color: 'var(--text-secondary, #94a3b8)', fontSize: '13px', textAlign: 'center', padding: '20px' }}>
                  No prediction data yet. Wait for sensor events to be processed.
                </div>
              )}
            </div>
          )}

          {/* Drift tab */}
          {activeTab === 'drift' && (
            <div>
              {drift ? (
                drift.status === 'insufficient_data' ? (
                  <div style={{ color: 'var(--text-secondary, #94a3b8)', fontSize: '13px', textAlign: 'center', padding: '20px' }}>
                    Need at least 10 predictions to compute drift. Current log: {predictionSummary?.total ?? 0} predictions.
                  </div>
                ) : (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
                      <div style={{
                        padding: '6px 14px', borderRadius: '20px', fontSize: '13px', fontWeight: 600,
                        background: drift.drift_detected ? 'rgba(239,68,68,0.15)' : 'rgba(34,197,94,0.15)',
                        color: drift.drift_detected ? '#ef4444' : '#22c55e',
                        border: `1px solid ${drift.drift_detected ? 'rgba(239,68,68,0.3)' : 'rgba(34,197,94,0.3)'}`,
                      }}>
                        {drift.drift_detected ? '⚠ Drift Detected' : '✓ No Drift'}
                      </div>
                      <span style={{ fontSize: '12px', color: 'var(--text-secondary, #94a3b8)' }}>
                        Score: {drift.drift_score} (threshold: 0.1)
                      </span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                      <MetricCard label="Recent Mean Confidence" value={drift.recent_mean_confidence ?? 0} color="#6366f1" />
                      <MetricCard label="Older Mean Confidence" value={drift.older_mean_confidence ?? 0} color="#06b6d4" />
                      <MetricCard label="Recent Samples" value={drift.recent_sample_size} color="#22c55e" />
                      <MetricCard label="Older Samples" value={drift.older_sample_size} color="#eab308" />
                    </div>
                  </>
                )
              ) : (
                <div style={{ color: 'var(--text-secondary, #94a3b8)', fontSize: '13px', textAlign: 'center', padding: '20px' }}>
                  Drift detection requires accumulated prediction data.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Training metrics comparison */}
      {metrics && metrics.metrics?.models && Object.keys(metrics.metrics.models).length > 0 && (
        <div style={{ marginTop: '8px' }}>
          <div style={{ fontSize: '14px', fontWeight: 600, marginBottom: '10px' }}>Training Metrics</div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', fontSize: '12px', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-color, #334155)' }}>
                  <th style={{ textAlign: 'left', padding: '6px 8px', color: 'var(--text-secondary, #94a3b8)', fontWeight: 500 }}>Model</th>
                  <th style={{ textAlign: 'right', padding: '6px 8px', color: 'var(--text-secondary, #94a3b8)', fontWeight: 500 }}>Val Loss</th>
                  <th style={{ textAlign: 'right', padding: '6px 8px', color: 'var(--text-secondary, #94a3b8)', fontWeight: 500 }}>Val Accuracy / MAE</th>
                  <th style={{ textAlign: 'right', padding: '6px 8px', color: 'var(--text-secondary, #94a3b8)', fontWeight: 500 }}>Anomaly Acc</th>
                  <th style={{ textAlign: 'right', padding: '6px 8px', color: 'var(--text-secondary, #94a3b8)', fontWeight: 500 }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(metrics.metrics.models).map(([modelId, m]) => (
                  <tr key={modelId} style={{ borderBottom: '1px solid var(--border-color, #334155)' }}>
                    <td style={{ padding: '6px 8px', fontWeight: 500 }}>{modelId}</td>
                    <td style={{ padding: '6px 8px', textAlign: 'right', fontFamily: 'monospace' }}>{m.val_loss?.toFixed(4) ?? m.train_loss?.toFixed(4) ?? '—'}</td>
                    <td style={{ padding: '6px 8px', textAlign: 'right', fontFamily: 'monospace' }}>
                      {m.val_accuracy?.toFixed(4) ?? m.val_mae?.toFixed(4) ?? '—'}
                    </td>
                    <td style={{ padding: '6px 8px', textAlign: 'right', fontFamily: 'monospace' }}>
                      {m.anomaly_accuracy?.toFixed(4) ?? '—'}
                    </td>
                    <td style={{ padding: '6px 8px', textAlign: 'right' }}>
                      <span style={{ color: metrics.models_loaded.includes(modelId) ? '#22c55e' : '#eab308' }}>
                        {metrics.models_loaded.includes(modelId) ? '● loaded' : '○ on disk'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-secondary, #94a3b8)', marginTop: '8px' }}>
            Trained on synthetic factory sensor data · {new Date(metrics.metrics.train_start).toLocaleString()} to {new Date(metrics.metrics.train_end).toLocaleString()}
          </div>
        </div>
      )}
    </div>
  )
}
