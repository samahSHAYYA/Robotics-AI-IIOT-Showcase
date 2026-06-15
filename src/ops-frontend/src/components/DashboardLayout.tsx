import { useState, useCallback, useEffect, useRef } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useTelemetry } from '../contexts/TelemetryContext'
import { useI18n } from '../contexts/I18nContext'
import { useTheme } from '../contexts/ThemeContext'
import { ROLE_PERMISSIONS } from '../types/auth'
import { authFetch } from '../utils/auth-fetch'
import KpiBoard from '../components/KpiBoard'
import AlertBoard from '../components/AlertBoard'
import RobotFleet from '../components/RobotFleet'
import CommandConsole from '../components/CommandConsole'
import DigitalTwinMap from '../components/DigitalTwinMap'
import { MapSettingsProvider } from '../contexts/MapSettingsContext'
import RobotCamera from '../components/RobotCamera'
import ChatPanel from '../components/ChatPanel'
import AIModelsPanel from '../components/AIModelsPanel'
import EnergyWidget from '../components/EnergyWidget'
import PredictiveMaintenance from '../components/PredictiveMaintenance'
import OEEWidget from '../components/OEEWidget'
import ProductionLine from '../components/ProductionLine'
import ScreenshotExport from '../components/ScreenshotExport'
import VoiceCommand from '../components/VoiceCommand'
import AmbientAudio from '../components/AmbientAudio'
import TelemetryExport from '../components/TelemetryExport'
import ShiftScheduler from '../components/ShiftScheduler'
import WorkerSafetyZone from '../components/WorkerSafetyZone'
import AnnotationPanel from '../components/AnnotationPanel'
import ServiceHealth from '../components/ServiceHealth'
import AuditLogPanel from '../components/AuditLogPanel'
import WebhookManager from '../components/WebhookManager'
import EnergyOptimizer from '../components/EnergyOptimizer'
import PredictiveQuality from '../components/PredictiveQuality'
import FederatedLearning from '../components/FederatedLearning'
import SupplyChain from '../components/SupplyChain'
import AnalyticsWidget from '../components/AnalyticsWidget'
import ShiftsKPIWidget from '../components/ShiftsKPIWidget'
import InventoryKPIWidget from '../components/InventoryKPIWidget'
import IntegrationsKPIWidget from '../components/IntegrationsKPIWidget'
import SensorGrid from '../components/SensorGrid'
import RobotFleetPanel from '../components/RobotFleetPanel'
import ReconcilePanel from '../components/ReconcilePanel'
import SiteManagerPanel from '../components/SiteManagerPanel'
import IntegrationsPanel from '../components/IntegrationsPanel'
import ShiftPanel from '../components/ShiftPanel'
import InventoryPanel from '../components/InventoryPanel'
import LoginPage from '../components/LoginPage'
import LayoutSettingsPanel, { loadLayout, saveLayout } from '../components/LayoutSettingsPanel'
import useAlertNotifications from '../hooks/useAlertNotifications'

interface FactoryItem {
  id: number
  name: string
  location: string
  timezone: string
}

const ROLE_LABELS: Record<string, string> = {
  super_admin: 'Super Admin',
  tenant_admin: 'Org Admin',
  factory_admin: 'Factory Admin',
  operator: 'Operator',
  viewer: 'Viewer',
  integrator: 'Integrator',
}

const ROLE_ICONS: Record<string, string> = {
  super_admin: '\u265B',   // Crown
  tenant_admin: '\u2302',  // House/building
  factory_admin: '\u2699', // Gear
  operator: '\u25B6',      // Play
  viewer: '\u25C9',        // Eye/dot
  integrator: '\u29D6',    // Integration symbol
}

export default function DashboardLayout() {
  const { t, lang, setLang, availableLanguages } = useI18n()
  const { authed, role, tenantName, factoryId, factoryName, login, logout, kioskMode, switchFactory } = useAuth()
  const {
    telemetry, robots, workers, alerts, events, error, wsStatus, kpiDiffs,
    handleRobotStart, handleRobotStop, handleAssignTask, handleWorkerToggle,
    handleEmergencyStop, handleDownloadPdf, handleRetry,
  } = useTelemetry()
  const { theme, toggleTheme } = useTheme()

  const [clock, setClock] = useState(new Date())
  const [panelVisibility, setPanelVisibility] = useState<Record<string, boolean>>(() => loadLayout())
  const [showLayoutSettings, setShowLayoutSettings] = useState(false)
  const [selectedRobotId, setSelectedRobotId] = useState<string | null>(null)
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [activeTab, setActiveTab] = useState('factory')
  const [factorySubTab, setFactorySubTab] = useState('alerts')
  const [voiceResult, setVoiceResult] = useState<{ text: string; ok: boolean } | null>(null)
  const voiceTimeoutRef = useRef<number>(0)
  const { notifEnabled, setNotifEnabled, minSeverity, cycleSeverity } = useAlertNotifications(alerts)

  // AI Insights state — dynamically populated from agent responses
  const [aiInsights, setAiInsights] = useState<React.ReactNode[]>([])

  // Factory list for switcher
  const [factories, setFactories] = useState<FactoryItem[]>([])
  const [kioskView, setKioskView] = useState<'map' | 'kpi'>('map')

  // Derive allowed panels from role
  const allowedPanels = role ? ROLE_PERMISSIONS[role] : []

  const canAccess = useCallback((panel: string) => {
    return allowedPanels.includes(panel)
  }, [allowedPanels])

  const canAdmin = role === 'super_admin' || role === 'tenant_admin'
  const canControl = role !== 'viewer' && role !== 'integrator'

  // Build tabs based on role permissions
  const TABS = (() => {
    const tabs: Array<{ key: string; label: string; panels: string[] }> = []

    if (canAccess('map') || canAccess('fleet') || canAccess('alerts')) {
      tabs.push({ key: 'factory', label: `🏭 ${t('tab.factory')}`, panels: ['map', 'fleet', 'alerts', 'console', 'annotations'] })
    }
    if (canAccess('analytics') || canAccess('oee') || canAccess('energy')) {
      tabs.push({ key: 'analytics', label: `📊 ${t('tab.analytics')}`, panels: ['analytics', 'oee', 'production', 'energy', 'supply', 'quality', 'energyopt'] })
    }
    if (canAccess('predictive') || canAccess('shift-scheduler')) {
      tabs.push({ key: 'maintenance', label: `🔧 ${t('tab.maintenance')}`, panels: ['predictive', 'sensors', 'health', 'shift', 'federated'] })
    }
    if (canAdmin) {
      tabs.push({ key: 'admin', label: `⚙️ ${t('tab.admin')}`, panels: ['audit-log', 'webhooks', 'integrations', 'robots', 'reconcile', 'sites', 'shifts', 'inventory'] })
    }
    if (canAccess('camera')) {
      tabs.push({ key: 'camera', label: `📷 ${t('tab.camera')}`, panels: ['camera'] })
    }
    if (canAccess('chat') || canAccess('ai-models')) {
      tabs.push({ key: 'ai', label: `💬 ${t('tab.ai')}`, panels: ['chat', 'ai-models'] })
    }
    return tabs
  })()

  const activePanels: readonly string[] = TABS.find(t => t.key === activeTab)?.panels ?? []

  // Fetch factories for switcher
  const fetchFactories = useCallback(async () => {
    try {
      const res = await authFetch('/api/v1/sites')
      if (res.ok) {
        const data = await res.json()
        const list = Array.isArray(data) ? data : (data.sites ?? data.factories ?? [])
        setFactories(list.map((f: Record<string, unknown>) => ({
          id: typeof f.id === 'number' ? f.id : Number(f.id),
          name: String(f.name ?? ''),
          location: String(f.location ?? ''),
          timezone: String(f.timezone ?? ''),
        })))
      }
    } catch {
      // Silently fail — factory switcher just won't populate
    }
  }, [])

  useEffect(() => {
    if (canAdmin || role === 'factory_admin') {
      fetchFactories()
    }
  }, [fetchFactories, canAdmin, role])

  const showPanelForTab = (key: string) => activePanels.includes(key) && (panelVisibility[key] ?? true)

  // Persist panel layout
  useEffect(() => {
    saveLayout(panelVisibility)
  }, [panelVisibility])

  // Kiosk view rotation
  useEffect(() => {
    if (!kioskMode) return
    const id = setInterval(() => {
      setKioskView((prev) => (prev === 'map' ? 'kpi' : 'map'))
    }, 15000)
    return () => clearInterval(id)
  }, [kioskMode])

  // Kiosk body class
  useEffect(() => {
    if (kioskMode) {
      document.body.classList.add('kiosk-mode')
    } else {
      document.body.classList.remove('kiosk-mode')
    }
    return () => document.body.classList.remove('kiosk-mode')
  }, [kioskMode])

  // Keyboard shortcuts
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const tgt = e.target as HTMLElement
      if (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.isContentEditable) return
      switch (e.key) {
        case '?':
          e.preventDefault()
          setShowShortcuts((p) => !p)
          break
        case 'Escape':
          setShowLayoutSettings(false)
          setShowShortcuts(false)
          setSelectedRobotId(null)
          window.dispatchEvent(new CustomEvent('fullscreen-toggle'))
          break
        case 'f':
        case 'F':
          e.preventDefault()
          window.dispatchEvent(new CustomEvent('fullscreen-toggle'))
          break
        case 'r':
        case 'R':
          e.preventDefault()
          window.dispatchEvent(new CustomEvent('map-reset'))
          break
        case '1':
        case '2':
        case '3': {
          const idx = parseInt(e.key) - 1
          if (idx < robots.length) {
            const robotId = robots[idx].robot_id
            setSelectedRobotId(robotId)
            window.dispatchEvent(new CustomEvent('select-robot', { detail: { robotId } }))
          }
          break
        }
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [robots])

  // Clock tick
  useEffect(() => {
    const id = setInterval(() => setClock(new Date()), 1000)
    return () => clearInterval(id)
  }, [])

  // Voice command listener
  useEffect(() => {
    const handler = ((e: globalThis.Event) => {
      const detail = (e as unknown as CustomEvent).detail as {
        command: string
        params?: string
        transcript: string
        recognized: boolean
      }
      if (voiceTimeoutRef.current) clearTimeout(voiceTimeoutRef.current)
      if (detail.recognized) {
        switch (detail.command) {
          case 'start-robot':
            if (detail.params) handleRobotStart(detail.params)
            break
          case 'stop-robot':
            if (detail.params) handleRobotStop(detail.params)
            break
          case 'fullscreen':
          case 'exit-fullscreen':
            window.dispatchEvent(new CustomEvent('fullscreen-toggle'))
            break
          case 'reset-map':
            window.dispatchEvent(new CustomEvent('map-reset'))
            break
          case 'show-alerts':
          case 'hide-alerts':
            setPanelVisibility((prev) => ({ ...prev, alerts: !(prev.alerts ?? true) }))
            break
          case 'show-fleet':
          case 'hide-fleet':
            setPanelVisibility((prev) => ({ ...prev, fleet: !(prev.fleet ?? true) }))
            break
          case 'help':
            setShowShortcuts(true)
            break
        }
        setVoiceResult({ text: `Command: ${detail.transcript}`, ok: true })
      } else {
        setVoiceResult({ text: `Unrecognized: ${detail.transcript}`, ok: false })
      }
      voiceTimeoutRef.current = window.setTimeout(() => setVoiceResult(null), 2000)
    }) as unknown as EventListener
    window.addEventListener('voice-command', handler)
    return () => {
      window.removeEventListener('voice-command', handler)
      if (voiceTimeoutRef.current) clearTimeout(voiceTimeoutRef.current)
    }
  }, [handleRobotStart, handleRobotStop])

  // AI Insights: listen for agent responses and parse them
  useEffect(() => {
    const handler = ((e: globalThis.Event) => {
      const detail = (e as CustomEvent).detail as string
      if (!detail) return
      const lower = detail.toLowerCase()
      const cards: React.ReactNode[] = []

      // Alert insight
      if (lower.includes('alert') || lower.includes('warning') || lower.includes('critical') || lower.includes('error')) {
        const hasCritical = lower.includes('critical')
        const hasWarning = lower.includes('warning')
        cards.push(
          <div key="alerts" className="ai-insight-card">
            <div className="ai-insight-card-header">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                <line x1="12" y1="9" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
              <h4>Alerts</h4>
            </div>
            <p>{detail}</p>
            <span className={`ai-insight-tag ai-insight-tag--${hasCritical ? 'warning' : hasWarning ? 'warning' : 'info'}`}>
              {hasCritical ? 'Critical' : hasWarning ? 'Warning' : 'Info'}
            </span>
          </div>
        )
      }

      // Robot insight
      if (lower.includes('robot') || lower.includes('fleet') || lower.includes('active')) {
        const robotMatch = detail.match(/(\d+)\s*robot/i)
        const robotCount = robotMatch ? robotMatch[1] : '—'
        const statusMatch = lower.includes('online') ? 'Online' : lower.includes('idle') ? 'Idle' : 'Active'
        cards.push(
          <div key="robots" className="ai-insight-card">
            <div className="ai-insight-card-header">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="11" width="18" height="10" rx="2" />
                <circle cx="12" cy="5" r="2" />
                <path d="M12 7v4" />
                <line x1="8" y1="16" x2="8" y2="16" />
                <line x1="16" y1="16" x2="16" y2="16" />
              </svg>
              <h4>Robots</h4>
            </div>
            <div className="ai-insight-card-metric">
              <span className="ai-insight-card-value">{robotCount}</span>
              <span className="ai-insight-card-unit">robots</span>
            </div>
            <span className={`ai-insight-tag ai-insight-tag--${statusMatch === 'Online' ? 'ok' : 'info'}`}>
              {statusMatch}
            </span>
          </div>
        )
      }

      // Temperature / metrics insight
      if (lower.includes('temperature') || lower.includes('temp') || lower.includes('celsius') || lower.includes('°c')) {
        const tempMatch = detail.match(/(\d+[.-]\d+|\d+)\s*°?C/i)
        const tempValue = tempMatch ? tempMatch[1] : '—'
        cards.push(
          <div key="temperature" className="ai-insight-card">
            <div className="ai-insight-card-header">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z" />
              </svg>
              <h4>Temperature</h4>
            </div>
            <div className="ai-insight-card-metric">
              <span className="ai-insight-card-value">{tempValue}</span>
              <span className="ai-insight-card-unit">°C</span>
            </div>
            <p>{detail}</p>
          </div>
        )
      }

      // Battery insight
      if (lower.includes('battery') || lower.includes('charge')) {
        const battMatch = detail.match(/(\d+)\s*%/i)
        const battValue = battMatch ? battMatch[1] : '—'
        cards.push(
          <div key="battery" className="ai-insight-card">
            <div className="ai-insight-card-header">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="1" y="6" width="18" height="12" rx="2" />
                <line x1="23" y1="10" x2="23" y2="14" />
                <line x1="7" y1="10" x2="7" y2="14" />
              </svg>
              <h4>Battery</h4>
            </div>
            <div className="ai-insight-card-metric">
              <span className="ai-insight-card-value">{battValue}</span>
              <span className="ai-insight-card-unit">%</span>
            </div>
            <p>{detail}</p>
          </div>
        )
      }

      // Fallback: if no specific insight matched, show a general summary card
      if (cards.length === 0) {
        cards.push(
          <div key="summary" className="ai-insight-card">
            <div className="ai-insight-card-header">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
              <h4>Response Summary</h4>
            </div>
            <p>{detail.length > 200 ? detail.slice(0, 200) + '…' : detail}</p>
          </div>
        )
      }

      setAiInsights(cards)
    }) as unknown as EventListener
    window.addEventListener('chat-agent-response', handler)
    return () => window.removeEventListener('chat-agent-response', handler)
  }, [])

  const togglePanel = useCallback((key: string) => {
    setPanelVisibility((prev) => ({ ...prev, [key]: !(prev[key] ?? true) }))
  }, [])

  const bannerClass =
    wsStatus === 'failed'
      ? 'reconnect-banner--error'
      : wsStatus === 'disconnected' || wsStatus === 'connecting'
        ? 'reconnect-banner--warning'
        : null

  const bannerText =
    wsStatus === 'failed'
      ? t('reconnect.failed')
      : wsStatus === 'disconnected' || wsStatus === 'connecting'
        ? t('reconnect.connecting')
        : null

  const roleIcon = role ? ROLE_ICONS[role] ?? '' : ''
  const roleLabel = role ? ROLE_LABELS[role] ?? role : ''

  if (!authed) return <LoginPage onLogin={login} />

  return (
    <div className="app">
      {kioskMode && <div className="kiosk-badge">Kiosk Mode</div>}
      {bannerClass && (
        <div className={`reconnect-banner ${bannerClass}`}>
          {bannerText}
        </div>
      )}
      {!kioskMode && (
        <header className="app-header">
          <div className="header-left">
            <h1>{t('app.title')}</h1>
            <span className="app-subtitle">{t('app.subtitle')}</span>
          </div>
          <div className="header-right">
            {/* Organization badge */}
            {tenantName && (
              <span className="org-badge" title={tenantName}>
                {tenantName}
              </span>
            )}

            {/* Factory switcher for super_admin and tenant_admin */}
            {canAdmin && factories.length > 1 && (
              <div className="factory-switcher-wrapper">
                <select
                  className="factory-switcher"
                  value={factoryId ?? undefined}
                  onChange={(e) => {
                    const idx = e.target.selectedIndex
                    const name = e.target.options[idx]?.text ?? ''
                    switchFactory(Number(e.target.value), name)
                  }}
                >
                  {factories.map(f => (
                    <option key={f.id} value={f.id}>{f.name}</option>
                  ))}
                </select>
              </div>
            )}

            {/* Factory name text for non-admin roles */}
            {!canAdmin && factoryName && (
              <span className="org-badge factory-name-badge" title={factoryName}>
                🏭 {factoryName}
              </span>
            )}

            {/* Live data source indicator */}
            {telemetry?.data_source && (
              <span className={`data-source-badge data-source-badge--${telemetry.data_source}`}>
                <span className="data-source-dot" />
                {telemetry.data_source === 'ros2' ? 'Live' : 'Simulated'}
              </span>
            )}

            <VoiceCommand />
            <AmbientAudio robots={robots} />
            <div className="notif-group">
              <button
                className={`notif-header-btn${notifEnabled ? ' notif-header-btn--on' : ''}`}
                onClick={() => setNotifEnabled(!notifEnabled)}
                title={notifEnabled ? 'Mute alerts' : 'Unmute alerts'}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                  <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                </svg>
              </button>
              {notifEnabled && (
                <button className="notif-severity-btn" onClick={cycleSeverity} title={`Sound on: ${minSeverity}+`}>
                  {minSeverity}
                </button>
              )}
            </div>
            <ScreenshotExport />
            <button className="layout-settings-btn" onClick={handleDownloadPdf} title="Download PDF report">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="16" y1="13" x2="8" y2="13" />
                <line x1="16" y1="17" x2="8" y2="17" />
                <polyline points="10 9 9 9 8 9" />
              </svg>
            </button>
            <button
              className="layout-settings-btn"
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Light' : 'Dark'}
            >
              {theme === 'dark' ? '\u2600\uFE0F' : '\uD83C\uDF19'}
            </button>
            {/* Language switcher — dynamic from availableLanguages */}
            <select
              className="lang-switcher"
              value={lang}
              onChange={(e) => setLang(e.target.value)}
              title={t('lang.switch')}
            >
              {availableLanguages.map(langPack => (
                <option key={langPack.code} value={langPack.code}>
                  {langPack.nativeName}
                </option>
              ))}
            </select>
            <span className={`role-badge role-badge--${role}`} title={roleLabel}>
              {roleIcon} {roleLabel}
            </span>
            {canAdmin && <button className="layout-settings-btn" onClick={() => setShowLayoutSettings(true)}>{t('app.layout')}</button>}
            <button className="layout-settings-btn" onClick={() => setShowShortcuts((p) => !p)}>?</button>
            <span className="header-clock">{clock.toLocaleTimeString()}</span>
            <button className="logout-btn" onClick={logout}>{t('app.logout')}</button>
          </div>
        </header>
      )}
      <main className="app-main">
        {kioskMode ? (
          kioskView === 'map' ? (
            <div className="panel panel-map" style={{ flex: 1, borderRadius: 0, border: 'none' }}>
              <MapSettingsProvider>
                <DigitalTwinMap
                  robots={robots}
                  error={error}
                  role={role ?? undefined}
                  selectedRobotId={selectedRobotId}
                  onRobotStart={handleRobotStart}
                  onRobotStop={handleRobotStop}
                />
              </MapSettingsProvider>
            </div>
          ) : (
            <section className="grid-kpi" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 1 }}>
              <div style={{ width: '100%', maxWidth: 800 }}>
                <KpiBoard telemetry={telemetry} error={error} onRetry={handleRetry} diffs={kpiDiffs} />
              </div>
            </section>
          )
        ) : (
          <>
            {panelVisibility.kpi !== false && (
              <section className="grid-kpi">
                <KpiBoard telemetry={telemetry} error={error} onRetry={handleRetry} diffs={kpiDiffs} />
              </section>
            )}
            {panelVisibility.analytics !== false && (
              <section className="grid-analytics">
                <AnalyticsWidget />
              </section>
            )}
            {panelVisibility.kpiWidgets !== false && (
              <section className="kpi-widgets-row">
                <ShiftsKPIWidget />
                <InventoryKPIWidget />
                <IntegrationsKPIWidget />
              </section>
            )}
            <nav className="tab-bar">
              {TABS.map(tab => (
                <button
                  key={tab.key}
                  className={`tab-btn${activeTab === tab.key ? ' tab-btn--active' : ''}`}
                  onClick={() => setActiveTab(tab.key)}
                >
                  {tab.label}
                </button>
              ))}
              <button
                className="tab-btn layout-btn"
                onClick={() => setShowLayoutSettings(true)}
                title="Panel visibility"
              >
                ⚙️
              </button>
            </nav>
            <section className="grid-main">
              {/* Factory tab */}
              {activeTab === 'factory' && (
                <>
                  {showPanelForTab('map') && (
                    <div className="panel panel-map">
                      <MapSettingsProvider>
                        <DigitalTwinMap
                          robots={robots}
                          workers={workers}
                          error={error}
                          role={role ?? undefined}
                          selectedRobotId={selectedRobotId}
                          onRobotStart={handleRobotStart}
                          onRobotStop={handleRobotStop}
                          onToggleWorker={handleWorkerToggle}
                        />
                      </MapSettingsProvider>
                    </div>
                  )}
                  <div className="factory-sidebar">
                    <nav className="factory-sub-tabs">
                      {['alerts', 'console', 'fleet', 'safety', 'annotations']
                        .filter(k => canAccess(k === 'console' && !canControl ? '__hidden__' : k))
                        .map(key => (
                          <button
                            key={key}
                            className={`factory-sub-tab${factorySubTab === key ? ' factory-sub-tab--active' : ''}`}
                            onClick={() => setFactorySubTab(key)}
                          >
                            {t(`factory.${key}`)}
                          </button>
                        ))}
                    </nav>
                    {showPanelForTab(factorySubTab) && factorySubTab === 'alerts' && (
                      <div className="panel panel-alerts">
                        <AlertBoard alerts={alerts} events={events} error={error} />
                      </div>
                    )}
                    {showPanelForTab(factorySubTab) && factorySubTab === 'console' && canControl && (
                      <div className="panel panel-console">
                        <CommandConsole
                          role={role ?? undefined}
                          robots={robots}
                          onStartRobot={handleRobotStart}
                          onStopRobot={handleRobotStop}
                          onAssignTask={handleAssignTask}
                          onEmergencyStop={handleEmergencyStop}
                        />
                      </div>
                    )}
                    {showPanelForTab(factorySubTab) && factorySubTab === 'fleet' && (
                      <div className="panel panel-fleet">
                        <div className="panel-head-row">
                          <h3>{t('fleet.title')}</h3>
                          <TelemetryExport robots={robots} />
                        </div>
                        <RobotFleet robots={robots} error={error} highlightedRobotId={selectedRobotId} />
                      </div>
                    )}
                    {showPanelForTab(factorySubTab) && factorySubTab === 'safety' && (
                      <div className="panel panel-safety">
                        <WorkerSafetyZone workers={workers} robots={robots} onToggleWorker={handleWorkerToggle} />
                      </div>
                    )}
                    {showPanelForTab(factorySubTab) && factorySubTab === 'annotations' && (
                      <div className="panel panel-annotations">
                        <AnnotationPanel />
                      </div>
                    )}
                  </div>
                </>
              )}
              {/* Analytics tab */}
              {activeTab === 'analytics' && (
                <>
                  {showPanelForTab('oee') && (
                    <div className="panel panel-oee"><OEEWidget robots={robots} /></div>
                  )}
                  {showPanelForTab('production') && (
                    <div className="panel panel-production"><ProductionLine robots={robots} /></div>
                  )}
                  {showPanelForTab('energy') && (
                    <div className="panel panel-energy">
                      <h3>{t('energy.title')}</h3>
                      <EnergyWidget robots={robots} />
                    </div>
                  )}
                  {showPanelForTab('supply') && (
                    <div className="panel panel-supply">
                      <SupplyChain />
                    </div>
                  )}
                  {showPanelForTab('quality') && (
                    <div className="panel panel-quality">
                      <PredictiveQuality />
                    </div>
                  )}
                  {showPanelForTab('energyopt') && (
                    <div className="panel panel-energyopt">
                      <EnergyOptimizer robots={robots} />
                    </div>
                  )}
                </>
              )}
              {/* Maintenance tab */}
              {activeTab === 'maintenance' && (
                <>
                  {showPanelForTab('predictive') && (
                    <div className="panel panel-predictive">
                      <h3>{t('predictive.title')}</h3>
                      <PredictiveMaintenance robots={robots} />
                    </div>
                  )}
                  {showPanelForTab('sensors') && (
                    <div className="panel panel-sensors"><SensorGrid /></div>
                  )}
                  {showPanelForTab('health') && (
                    <div className="panel panel-health"><ServiceHealth /></div>
                  )}
                  {showPanelForTab('shift') && canAccess('shift-scheduler') && (
                    <div className="panel panel-shift"><ShiftScheduler robots={robots} onAssignTask={handleAssignTask} /></div>
                  )}
                  {showPanelForTab('federated') && (
                    <div className="panel panel-federated"><FederatedLearning /></div>
                  )}
                </>
              )}
              {/* Admin tab — only for super_admin and tenant_admin */}
              {activeTab === 'admin' && canAdmin && (
                <>
                  {showPanelForTab('audit-log') && (
                    <div className="panel panel-audit"><AuditLogPanel /></div>
                  )}
                  {showPanelForTab('webhooks') && (
                    <div className="panel panel-webhooks"><WebhookManager /></div>
                  )}
                  {showPanelForTab('integrations') && (
                    <div className="panel panel-integrations"><IntegrationsPanel /></div>
                  )}
                  {showPanelForTab('robots') && (
                    <div className="panel panel-robots"><RobotFleetPanel /></div>
                  )}
                  {showPanelForTab('reconcile') && (
                    <div className="panel panel-reconcile"><ReconcilePanel /></div>
                  )}
                  {showPanelForTab('sites') && (
                    <div className="panel panel-sites"><SiteManagerPanel /></div>
                  )}
                  {showPanelForTab('shifts') && (
                    <div className="panel panel-shifts"><ShiftPanel /></div>
                  )}
                  {showPanelForTab('inventory') && (
                    <div className="panel panel-inventory"><InventoryPanel /></div>
                  )}
                </>
              )}
              {/* Camera tab */}
              {activeTab === 'camera' && (
                <>
                  {showPanelForTab('camera') && (
                    <div className="panel panel-camera-tab">
                      <RobotCamera robots={robots} />
                    </div>
                  )}
                </>
              )}
              {/* AI tab */}
              {activeTab === 'ai' && (
                <>
                  {showPanelForTab('chat') && (
                    <div className="ai-tab-layout">
                      <div className="ai-tab-chat">
                        <ChatPanel />
                      </div>
                      <div className="ai-tab-render">
                        <h3>AI Insights</h3>
                        <div className="ai-render-content">
                          {aiInsights.length > 0 ? (
                            aiInsights
                          ) : (
                            <div className="ai-render-empty">
                              <div className="ai-render-empty-icon">
                                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M12 2L2 7l10 5 10-5-10-5z" />
                                  <path d="M2 17l10 5 10-5" />
                                  <path d="M2 12l10 5 10-5" />
                                </svg>
                              </div>
                              Ask the AI agent a question — responses with charts and analysis appear here.
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                  {showPanelForTab('ai-models') && (
                    <div className="panel panel-ai-models">
                      <AIModelsPanel />
                    </div>
                  )}
                </>
              )}
            </section>
          </>
        )}
      </main>

      {showLayoutSettings && (
        <LayoutSettingsPanel
          visible={panelVisibility}
          onToggle={togglePanel}
          onClose={() => setShowLayoutSettings(false)}
        />
      )}
      {showShortcuts && (
        <div className="shortcuts-toast">
          <h4>{t('shortcuts.title')}</h4>
          <div className="shortcuts-grid">
            <span className="shortcuts-key">F</span>
            <span className="shortcuts-desc">Toggle full-screen map</span>
            <span className="shortcuts-key">1-3</span>
            <span className="shortcuts-desc">Select robot</span>
            <span className="shortcuts-key">R</span>
            <span className="shortcuts-desc">Reset map view</span>
            <span className="shortcuts-key">Esc</span>
            <span className="shortcuts-desc">Close popups / exit full-screen</span>
            <span className="shortcuts-key">?</span>
            <span className="shortcuts-desc">Toggle this help</span>
          </div>
        </div>
      )}
      {voiceResult && (
        <div className={'voice-toast' + (voiceResult.ok ? ' voice-toast--ok' : ' voice-toast--fail')}>
          {voiceResult.text}
        </div>
      )}
    </div>
  )
}
