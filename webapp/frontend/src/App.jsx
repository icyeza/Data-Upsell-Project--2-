import React, { useState } from 'react'
import InsightsTab from './tabs/InsightsTab.jsx'
import PredictTab from './tabs/PredictTab.jsx'
import CustomerTab from './tabs/CustomerTab.jsx'
import TargetsTab from './tabs/TargetsTab.jsx'
import './App.css'

const TABS = [
  { id: 'insights', label: 'Insights' },
  { id: 'predict', label: 'Predict' },
  { id: 'customers', label: 'Customer Lookup' },
  { id: 'targets', label: 'Campaign Targets' },
]

const PANEL_FROM = '2026-01-01'
const PANEL_TO   = '2026-06-03'

// Quick jumps for the months the panel covers — the charts are monthly, so
// picking a month is by far the most common thing to do with this control.
const MONTH_PRESETS = [
  { label: 'Jan', from: '2026-01-01', to: '2026-01-31' },
  { label: 'Feb', from: '2026-02-01', to: '2026-02-28' },
  { label: 'Mar', from: '2026-03-01', to: '2026-03-31' },
  { label: 'Apr', from: '2026-04-01', to: '2026-04-30' },
  { label: 'May', from: '2026-05-01', to: '2026-05-31' },
  { label: 'Jun', from: '2026-06-01', to: '2026-06-03' },
]

export default function App() {
  const [activeTab, setActiveTab] = useState('insights')
  const [dateRange, setDateRange] = useState({ from: '', to: '' })
  const isFiltered = Boolean(dateRange.from || dateRange.to)

  // 'all', a month label, or null when a custom range is in play.
  const activePreset = !isFiltered
    ? 'all'
    : MONTH_PRESETS.find(m => m.from === dateRange.from && m.to === dateRange.to)?.label ?? null

  return (
    <div className="app">
      <header className="app-header">
        <div className="header-inner">
          <div className="logo-group">
            <div className="logo-badge">MTN</div>
            <div className="header-titles">
              <span className="app-title">Data Upsell Dashboard</span>
              <span className="app-subtitle">Driving Data Adoption Among New Smartphone Users · Rwanda</span>
            </div>
          </div>
          <nav className="tab-nav">
            {TABS.map(t => (
              <button
                key={t.id}
                className={`tab-btn${activeTab === t.id ? ' active' : ''}`}
                onClick={() => setActiveTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </nav>
        </div>
        <div className="date-filter-bar">
          <span className="filter-label">Period</span>

          <div className="segmented" role="group" aria-label="Period">
            <button
              className={activePreset === 'all' ? 'active' : ''}
              aria-pressed={activePreset === 'all'}
              onClick={() => setDateRange({ from: '', to: '' })}
            >
              All dates
            </button>
            <span className="seg-divider" aria-hidden="true" />
            {MONTH_PRESETS.map(m => (
              <button
                key={m.label}
                className={activePreset === m.label ? 'active' : ''}
                aria-pressed={activePreset === m.label}
                onClick={() => setDateRange({ from: m.from, to: m.to })}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="range-group">
            <span className="filter-label">Custom</span>
            <input
              type="date"
              aria-label="From date"
              className={`date-input${dateRange.from ? ' set' : ''}`}
              min={PANEL_FROM}
              max={dateRange.to || PANEL_TO}
              value={dateRange.from}
              onChange={e => setDateRange(prev => ({ ...prev, from: e.target.value }))}
            />
            <span className="range-sep">→</span>
            <input
              type="date"
              aria-label="To date"
              className={`date-input${dateRange.to ? ' set' : ''}`}
              min={dateRange.from || PANEL_FROM}
              max={PANEL_TO}
              value={dateRange.to}
              onChange={e => setDateRange(prev => ({ ...prev, to: e.target.value }))}
            />
          </div>

          <span className={`filter-status${isFiltered ? ' on' : ''}`}>
            <span className="dot" aria-hidden="true" />
            {isFiltered
              ? <>Showing {dateRange.from || PANEL_FROM} → {dateRange.to || PANEL_TO}</>
              : <>All dates · {PANEL_FROM} → {PANEL_TO}</>}
            {isFiltered && (
              <button className="filter-clear" onClick={() => setDateRange({ from: '', to: '' })}>
                clear
              </button>
            )}
          </span>
        </div>
      </header>

      <main className="app-main">
        {activeTab === 'insights' && <InsightsTab dateRange={dateRange} />}
        {activeTab === 'predict' && <PredictTab />}
        {activeTab === 'customers' && <CustomerTab dateRange={dateRange} />}
        {activeTab === 'targets' && <TargetsTab dateRange={dateRange} />}
      </main>
    </div>
  )
}
