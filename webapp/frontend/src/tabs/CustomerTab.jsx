import { useState, useRef } from 'react'
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine,
} from 'recharts'
import { Smartphone, Calendar, MapPin, User, Search, CheckCircle, XCircle, Upload, ChevronDown, ChevronUp } from 'lucide-react'
import { api } from '../api.js'
import SegPill from '../components/SegPill.jsx'

function fmt(n, dec = 2) {
  if (n == null || n === undefined) return '—'
  return Number(n).toLocaleString(undefined, { maximumFractionDigits: dec })
}

const FEATURES_DISPLAY = [
  { key: 'data_before_upgrade',   label: 'Data Before (MB/day)',       dec: 2 },
  { key: 'data_after_upgrade',    label: 'Data After (MB/day)',        dec: 2 },
  { key: 'data_growth_ratio',     label: 'Growth Ratio',               dec: 2 },
  { key: 'data_growth_abs',       label: 'Growth (MB/day delta)',      dec: 2 },
  { key: 'days_used_before',      label: 'Days Used Before',           dec: 0 },
  { key: 'days_active_after',     label: 'Days Active After',          dec: 0 },
  { key: 'voice_traffic_before',  label: 'Voice Before (mins/day)',    dec: 1 },
  { key: 'voice_share_before',    label: 'Voice Revenue Share',        dec: 2 },
  { key: 'data_revenue_before',   label: 'Data Revenue Before (RWF)',  dec: 2 },
  { key: 'recharge_count_before', label: 'Recharges Before',           dec: 0 },
  { key: 'recharge_count_after',  label: 'Recharges After',            dec: 0 },
  { key: 'recharge_amt_before',   label: 'Recharge Amt Before (RWF)',  dec: 0 },
  { key: 'recharge_amt_after',    label: 'Recharge Amt After (RWF)',   dec: 0 },
  { key: 'tenure_days',           label: 'Tenure Before Upgrade',      dec: 0 },
  { key: 'time_to_first_data_use',label: 'Days to First Data Use',     dec: 0 },
]

const ACTION_DESCRIPTIONS = {
  'Onboarding campaign': {
    title: 'Onboarding Campaign',
    description: 'This customer upgraded to a smartphone but has not started using data meaningfully. They need internet education content — how-to guides, app recommendations, and a small free data trial to build the habit. A direct upsell offer would land poorly at this stage.',
  },
  'Upsell - predicted to grow': {
    title: 'Upsell — Predicted to Grow',
    description: 'The model predicts this customer is likely to increase their data usage significantly. They are already using data at a low-to-moderate level and show behavioural signals of growth. A low-cost data pack offer timed within 7–14 days of their upgrade will accelerate adoption.',
  },
  'Educate before upsell': {
    title: 'Educate Before Upsell',
    description: 'This customer is a low data adopter and the model does not predict strong organic growth. Before pushing a data pack, invest in usage education — tips on popular apps, data-saving settings, and a small bonus data incentive to build the habit first.',
  },
  'Premium upsell': {
    title: 'Premium Upsell',
    description: 'This is already a high data user with strong usage patterns. They are a prime candidate for a larger data bundle or loyalty reward. Focus on retention and upsell to higher-tier plans rather than basic adoption.',
  },
  'Retain - light touch': {
    title: 'Retain — Light Touch',
    description: 'This customer is a high data user but the model does not predict further growth. They are already engaged — a light-touch loyalty check-in or satisfaction survey is appropriate. Avoid aggressive upsell which may feel pushy to an already-satisfied customer.',
  },
}

export default function CustomerTab({ dateRange }) {
  const [query, setQuery] = useState('')
  const [suggestions, setSuggestions] = useState([])
  const [showDropdown, setShowDropdown] = useState(false)
  const [customer, setCustomer] = useState(null)
  const [loading, setLoading] = useState(false)
  const [notFound, setNotFound] = useState(false)
  const [error, setError] = useState(null)
  const debounceRef = useRef(null)
  const [featuresExpanded, setFeaturesExpanded] = useState(false)
  const [selectedFeatures, setSelectedFeatures] = useState(
    new Set(['data_before_upgrade', 'data_after_upgrade', 'data_growth_ratio', 'tenure_days'])
  )

  // Bulk lookup state
  const [bulkInput, setBulkInput] = useState('')
  const [bulkFile, setBulkFile] = useState(null)
  const [bulkResults, setBulkResults] = useState(null)
  const [bulkLoading, setBulkLoading] = useState(false)

  const handleSearch = (val) => {
    setQuery(val)
    setNotFound(false)
    clearTimeout(debounceRef.current)
    if (val.length < 1) { setSuggestions([]); setShowDropdown(false); return }
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await api.autocomplete(val)
        setSuggestions(res)
        setShowDropdown(res.length > 0)
      } catch { setSuggestions([]) }
    }, 250)
  }

  const selectCustomer = async (item) => {
    setQuery(item.user_id)
    setShowDropdown(false)
    setSuggestions([])
    await loadCustomer(item.user_id)
  }

  const loadCustomer = async (id) => {
    setLoading(true)
    setNotFound(false)
    setError(null)
    setCustomer(null)
    try {
      const params = new URLSearchParams()
      if (dateRange?.from) params.set('date_from', dateRange.from)
      if (dateRange?.to) params.set('date_to', dateRange.to)
      const qs = params.toString()
      const res = await api.customer(id, qs ? `?${qs}` : '')
      setCustomer(res)
    } catch (err) {
      if (err.message.includes('404') || err.message.toLowerCase().includes('not found')) {
        setNotFound(true)
      } else {
        setError(err.message)
      }
    } finally {
      setLoading(false)
    }
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      setShowDropdown(false)
      if (query.trim()) loadCustomer(query.trim())
    }
    if (e.key === 'Escape') setShowDropdown(false)
  }

  const handleBulkLookup = async (source) => {
    setBulkLoading(true)
    setBulkResults(null)
    setError(null)
    try {
      let file
      if (source === 'text') {
        const ids = bulkInput
          .split(/[\n,;]+/)
          .map(s => s.trim())
          .filter(Boolean)
        if (ids.length === 0) { setBulkLoading(false); return }
        const csvContent = 'user_id\n' + ids.join('\n')
        file = new File([csvContent], 'bulk.csv', { type: 'text/csv' })
      } else {
        file = bulkFile
      }
      const res = await api.batchLookup(file)
      setBulkResults(res)
    } catch (e) { setError(e.message) }
    finally { setBulkLoading(false) }
  }

  const exportBulkCSV = () => {
    if (!bulkResults) return
    const header = ['user_id','phone_number','segment','prob_growth','suggested_action','offer_type','upgrade_date','data_before_upgrade','data_after_upgrade','in_cohort','found']
    const rows = bulkResults.results.map(r =>
      header.map(k => JSON.stringify(r[k] ?? '')).join(',')
    )
    const csv = [header.join(','), ...rows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = 'bulk_lookup_results.csv'; a.click()
    URL.revokeObjectURL(url)
  }

  const grows = customer?.actual === 1
  const probPct = customer?.prob_growth != null ? Math.round(customer.prob_growth * 100) : null
  const probColor = probPct >= 70 ? '#16A34A' : probPct >= 50 ? '#FFCB05' : '#EF4444'
  const actionInfo = customer?.suggested_action ? ACTION_DESCRIPTIONS[customer.suggested_action] : null

  const visibleFeatures = featuresExpanded
    ? FEATURES_DISPLAY
    : FEATURES_DISPLAY.filter(f => selectedFeatures.has(f.key))

  return (
    <div>
      <div className="section-heading">Customer Lookup</div>

      {/* Single search */}
      <div className="search-wrap">
        <input
          className="search-input"
          type="text"
          placeholder="Enter customer ID (e.g. +11030331822) or phone number…"
          value={query}
          onChange={e => handleSearch(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={() => setTimeout(() => setShowDropdown(false), 150)}
          onFocus={() => suggestions.length > 0 && setShowDropdown(true)}
          autoComplete="off"
        />
        {showDropdown && (
          <div className="autocomplete-dropdown">
            {suggestions.map(s => (
              <div key={s.user_id} className="autocomplete-item" onMouseDown={() => selectCustomer(s)}>
                <span className="autocomplete-id">{s.user_id}</span>
                <span className="autocomplete-phone"><Smartphone size={11} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 3 }} />{s.phone_number}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {loading && <div className="loading-state">Loading customer profile…</div>}
      {notFound && (
        <div className="error-state">
          Customer <strong>"{query}"</strong> not found. Try searching by user_id (e.g. +11030331822) or phone number.
        </div>
      )}
      {error && <div className="error-state">{error}</div>}

      {/* Non-cohort customer */}
      {customer && !customer.in_cohort && (
        <div style={{ background: '#FFF7ED', border: '1px solid #FDE68A', borderRadius: 8, padding: '14px 18px', marginBottom: 16, fontSize: 13 }}>
          <strong>{customer.user_id}</strong> is not part of the smartphone user cohort
          (device: {customer.features?.real_device_label ?? 'unknown'}).
          Model predictions and usage timeline are only available for customers with a genuine FeaturePhone/Basic to Smartphone upgrade event.
          Basic profile is shown below.
        </div>
      )}

      {customer && !customer.in_cohort && (
        <div className="card" style={{ marginBottom: 20 }}>
          <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <div className="customer-avatar">{customer.user_id?.slice(1, 3) ?? '?'}</div>
            <div>
              <h2 style={{ marginBottom: 6 }}>{customer.user_id}</h2>
              <div style={{ fontSize: 13, color: '#6B7280', display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                <span><Smartphone size={13} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 4 }} />{customer.phone_number}</span>
              </div>
              <div style={{ marginTop: 12, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 10 }}>
                {[
                  { label: 'Device Type', val: customer.features?.real_device_label },
                  { label: 'Anchor Date', val: customer.features?.anchor_date },
                  { label: 'Obs Days', val: customer.features?.obs_days },
                ].map(f => (
                  <div key={f.label} style={{ background: '#F9FAFB', borderRadius: 6, padding: '8px 12px' }}>
                    <div style={{ fontSize: 11, color: '#6B7280', marginBottom: 2 }}>{f.label}</div>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>{f.val ?? '—'}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Cohort customer */}
      {customer && customer.in_cohort && (
        <div>
          {/* Header */}
          <div className="card customer-header">
            <div className="customer-avatar">
              {customer.user_id?.slice(1, 3) ?? '?'}
            </div>
            <div className="customer-meta" style={{ flex: 1 }}>
              <h2>{customer.user_id}</h2>
              <div className="customer-meta-row">
                <span><Smartphone size={13} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 4 }} />{customer.phone_number}</span>
                {customer.upgrade_date && <span><Calendar size={13} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 4 }} />Upgraded {customer.upgrade_date}</span>}
              </div>
              <div style={{ marginTop: 10, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                {customer.segment && <SegPill segment={customer.segment} />}
                {probPct != null && (
                  <span style={{ fontWeight: 700, fontSize: 15, color: probColor }}>
                    {probPct}% growth probability
                  </span>
                )}
                {customer.actual != null && (
                  <span style={{
                    padding: '3px 10px', borderRadius: 20, fontSize: 12, fontWeight: 600,
                    background: grows ? '#D1FAE5' : '#FEE2E2',
                    color: grows ? '#065F46' : '#991B1B',
                  }}>
                    {grows
                      ? <><CheckCircle size={12} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 4 }} />Grew data usage</>
                      : <><XCircle size={12} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 4 }} />Did not grow</>
                    }
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Recommended Action — paragraph style */}
          {actionInfo && (
            <div className="card" style={{ marginBottom: 20, borderLeft: '4px solid #FFCB05' }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: '#6B7280', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Recommended Action</div>
              <h3 style={{ margin: '0 0 8px 0', fontSize: 16, fontWeight: 700 }}>{actionInfo.title}</h3>
              <p style={{ margin: 0, fontSize: 13, color: '#374151', lineHeight: 1.6 }}>{actionInfo.description}</p>
              {customer.offer_type && (
                <div style={{ marginTop: 10, padding: '6px 12px', background: '#FFFBEB', borderRadius: 6, fontSize: 12, color: '#92400E', display: 'inline-block' }}>
                  Suggested offer: <strong>{customer.offer_type}</strong>
                </div>
              )}
            </div>
          )}

          {/* Customer Features — collapsible */}
          <div className="card" style={{ marginBottom: 20 }}>
            <div
              className="card-title"
              style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between', userSelect: 'none' }}
              onClick={() => setFeaturesExpanded(prev => !prev)}
            >
              <span>Customer Features</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 11, color: '#9CA3AF', fontWeight: 400 }}>
                  {featuresExpanded ? 'Showing all' : `${visibleFeatures.length} of ${FEATURES_DISPLAY.length}`}
                </span>
                {featuresExpanded
                  ? <ChevronUp size={16} color="#6B7280" />
                  : <ChevronDown size={16} color="#6B7280" />
                }
              </div>
            </div>

            {!featuresExpanded && (
              <div style={{ marginBottom: 10 }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {FEATURES_DISPLAY.map(f => (
                    <button
                      key={f.key}
                      onClick={(e) => {
                        e.stopPropagation()
                        setSelectedFeatures(prev => {
                          const next = new Set(prev)
                          next.has(f.key) ? next.delete(f.key) : next.add(f.key)
                          return next
                        })
                      }}
                      style={{
                        fontSize: 11, padding: '3px 8px', borderRadius: 12, cursor: 'pointer', border: '1px solid',
                        background: selectedFeatures.has(f.key) ? '#FFCB05' : '#F9FAFB',
                        borderColor: selectedFeatures.has(f.key) ? '#D4A005' : '#E5E7EB',
                        color: selectedFeatures.has(f.key) ? '#1A1A1A' : '#6B7280',
                        fontWeight: selectedFeatures.has(f.key) ? 600 : 400,
                      }}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="feature-grid">
              {visibleFeatures.map(f => {
                const val = customer.features?.[f.key]
                const display = val == null ? '—'
                  : typeof val === 'number' ? fmt(val, f.dec ?? 2)
                  : String(val)
                return (
                  <div className="feature-item" key={f.key}>
                    <div className="feature-name">{f.label}</div>
                    <div className="feature-val">{display}</div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Usage timeline */}
          {customer.usage_series?.length > 0 && (
            <div className="card" style={{ marginBottom: 20 }}>
              <div className="card-title">Daily Data Usage Timeline</div>
              <p style={{ fontSize: 12, color: '#6B7280', marginBottom: 8 }}>
                MB/day · red line = upgrade date
              </p>
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={customer.usage_series} margin={{ top: 5, right: 20, left: 0, bottom: 30 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 9 }}
                    angle={-35}
                    textAnchor="end"
                    interval={Math.max(0, Math.floor(customer.usage_series.length / 12))}
                  />
                  <YAxis tick={{ fontSize: 11 }} unit=" MB" />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null
                      const d = payload[0]?.payload
                      return (
                        <div style={{ background: '#fff', border: '1px solid #E5E7EB', borderRadius: 6, padding: '8px 12px', fontSize: 12 }}>
                          <div>{d.date}</div>
                          <div>Usage: <strong>{fmt(d.data_mb)} MB</strong></div>
                          {d.day != null && <div>Day {d.day} since upgrade</div>}
                        </div>
                      )
                    }}
                  />
                  {customer.upgrade_date && (
                    <ReferenceLine x={customer.upgrade_date} stroke="#EF4444" strokeDasharray="5 3" strokeWidth={2}
                      label={{ value: 'Upgrade', position: 'top', fontSize: 10, fill: '#EF4444' }} />
                  )}
                  <Line type="monotone" dataKey="data_mb" stroke="#FFCB05" strokeWidth={2} dot={false} activeDot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Recharge events */}
          {customer.recharge_events?.length > 0 && (
            <div className="card" style={{ marginBottom: 20 }}>
              <div className="card-title">Recharge Events</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', maxHeight: 200, overflowY: 'auto' }}>
                {customer.recharge_events.map((r, i) => (
                  <div key={i} style={{
                    background: r.window === 'after' ? '#FEF3C7' : '#F3F4F6',
                    border: `1px solid ${r.window === 'after' ? '#FDE68A' : '#E5E7EB'}`,
                    borderRadius: 6, padding: '6px 10px', fontSize: 12,
                  }}>
                    <span style={{ fontWeight: 600 }}>{r.amount_rwf} RWF</span>
                    <span style={{ color: '#6B7280', marginLeft: 6 }}>{r.date}</span>
                    <span style={{ marginLeft: 6, fontSize: 10, color: r.window === 'after' ? '#92400E' : '#6B7280' }}>{r.window}</span>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 10, fontSize: 12, color: '#6B7280', display: 'flex', gap: 20, flexWrap: 'wrap' }}>
                <span>Before: <strong>{customer.recharge_events.filter(r => r.window === 'before').length}</strong></span>
                <span>After: <strong>{customer.recharge_events.filter(r => r.window === 'after').length}</strong></span>
                <span>Before total: <strong>{fmt(customer.recharge_events.filter(r => r.window === 'before').reduce((a, r) => a + r.amount_rwf, 0), 0)} RWF</strong></span>
                <span>After total: <strong>{fmt(customer.recharge_events.filter(r => r.window === 'after').reduce((a, r) => a + r.amount_rwf, 0), 0)} RWF</strong></span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Bulk Lookup Section ── */}
      <div className="card" style={{ marginTop: 24, marginBottom: 20 }}>
        <div className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Upload size={16} /> Bulk Customer Lookup
        </div>
        <p style={{ fontSize: 13, color: '#6B7280', marginBottom: 12 }}>
          Paste multiple customer IDs or phone numbers below (one per line, or comma/semicolon separated), or upload a CSV file.
        </p>

        {/* Textarea for pasting numbers */}
        <textarea
          value={bulkInput}
          onChange={e => setBulkInput(e.target.value)}
          placeholder={"Paste numbers here, e.g.:\n+12140695401\n+11030331822\n12395698539"}
          rows={5}
          style={{
            width: '100%', padding: '10px 12px', fontSize: 13, fontFamily: 'monospace',
            border: '1px solid #D1D5DB', borderRadius: 6, resize: 'vertical',
            marginBottom: 10, boxSizing: 'border-box',
          }}
        />
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
          <button
            disabled={!bulkInput.trim() || bulkLoading}
            onClick={() => handleBulkLookup('text')}
            style={{
              padding: '8px 20px', fontSize: 13, background: '#FFCB05', border: 'none',
              borderRadius: 6, fontWeight: 600, cursor: 'pointer',
              opacity: (!bulkInput.trim() || bulkLoading) ? 0.5 : 1,
            }}
          >
            {bulkLoading ? 'Processing…' : 'Look Up Numbers'}
          </button>
          <span style={{ fontSize: 12, color: '#9CA3AF' }}>or</span>
          <label style={{
            padding: '8px 16px', fontSize: 13, background: '#F3F4F6', border: '1px solid #E5E7EB',
            borderRadius: 6, cursor: 'pointer', fontWeight: 500,
          }}>
            Upload CSV
            <input
              type="file"
              accept=".csv"
              style={{ display: 'none' }}
              onChange={async e => {
                const f = e.target.files[0]
                if (!f) return
                setBulkFile(f)
                setBulkResults(null)
                setBulkLoading(true)
                try {
                  const res = await api.batchLookup(f)
                  setBulkResults(res)
                } catch (err) { setError(err.message) }
                finally { setBulkLoading(false) }
              }}
            />
          </label>
          {bulkFile && <span style={{ fontSize: 12, color: '#6B7280' }}>{bulkFile.name}</span>}
        </div>

        {bulkResults && (
          <div style={{ marginTop: 16 }}>
            <div style={{ display: 'flex', gap: 16, fontSize: 13, marginBottom: 12, alignItems: 'center' }}>
              <span>Total: <strong>{bulkResults.total}</strong></span>
              <span style={{ color: '#16A34A' }}>Found: <strong>{bulkResults.found}</strong></span>
              <span style={{ color: '#EF4444' }}>Not found: <strong>{bulkResults.not_found}</strong></span>
              <button
                onClick={exportBulkCSV}
                style={{ marginLeft: 'auto', padding: '4px 12px', fontSize: 12, background: '#F3F4F6', border: '1px solid #E5E7EB', borderRadius: 4, cursor: 'pointer' }}
              >
                ↓ Export CSV
              </button>
            </div>
            <div style={{ overflowX: 'auto', maxHeight: 500, overflowY: 'auto' }}>
              <table className="data-table" style={{ fontSize: 12 }}>
                <thead>
                  <tr>
                    <th>Customer ID</th>
                    <th>Phone</th>
                    <th>Segment</th>
                    <th>Growth Prob</th>
                    <th>Action</th>
                    <th>Offer</th>
                    <th>Upgrade Date</th>
                    <th>Before (MB)</th>
                    <th>After (MB)</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {bulkResults.results.map((r, i) => (
                    <tr key={i} style={{ opacity: r.found ? 1 : 0.5 }}>
                      <td style={{ fontWeight: 600, cursor: r.found ? 'pointer' : 'default', color: r.found ? '#2E75B6' : undefined }}
                          onClick={() => r.found && loadCustomer(r.user_id)}>
                        {r.user_id}
                      </td>
                      <td>{r.phone_number ?? '—'}</td>
                      <td>{r.segment ? <SegPill segment={r.segment} /> : '—'}</td>
                      <td>{r.prob_growth != null ? `${Math.round(r.prob_growth * 100)}%` : '—'}</td>
                      <td style={{ fontSize: 11 }}>{r.suggested_action ?? '—'}</td>
                      <td style={{ fontSize: 11 }}>{r.offer_type ?? '—'}</td>
                      <td>{r.upgrade_date ? r.upgrade_date.slice(0, 10) : '—'}</td>
                      <td>{r.data_before_upgrade != null ? fmt(r.data_before_upgrade) : '—'}</td>
                      <td>{r.data_after_upgrade != null ? fmt(r.data_after_upgrade) : '—'}</td>
                      <td>
                        {r.found
                          ? <span style={{ color: '#16A34A', fontWeight: 600 }}>✓</span>
                          : <span style={{ color: '#EF4444', fontWeight: 600 }}>Not found</span>
                        }
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {!customer && !loading && !notFound && !error && !bulkResults && (
        <div style={{ textAlign: 'center', padding: '60px 20px', color: '#6B7280' }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 16 }}>
            <Search size={48} strokeWidth={1.2} />
          </div>
          <div style={{ fontSize: 15, fontWeight: 500, marginBottom: 8 }}>Search for a customer</div>
          <div style={{ fontSize: 13 }}>Enter a customer ID above, paste multiple numbers in the bulk section, or upload a CSV.</div>
        </div>
      )}
    </div>
  )
}
