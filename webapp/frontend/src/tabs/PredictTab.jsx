import { useEffect, useState, useRef } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Cell,
} from 'recharts'
import { TrendingUp, CheckCircle, XCircle, Search, Loader } from 'lucide-react'
import { api } from '../api.js'

const DEFAULTS = {
  data_before_upgrade:   3,
  data_before_std:       2,
  days_used_before:      15,
  voice_traffic_before:  5,
  voice_share_before:    0.5,
  data_revenue_before:   0,
  recharge_count_before: 2,
  recharge_amt_before:   500,
  tenure_days:           60,
}

function SliderField({ label, field, min, max, step, value, onChange, unit }) {
  return (
    <div className="form-group">
      <label className="form-label">
        {label} <span className="range-hint">({min}–{max}{unit})</span>
      </label>
      <input
        type="range"
        className="form-slider"
        min={min} max={max} step={step || 1}
        value={value}
        onChange={e => onChange(field, Number(e.target.value))}
      />
      <div className="slider-value">{value}{unit}</div>
    </div>
  )
}

function GaugeDisplay({ prob }) {
  const pct   = Math.round(prob * 100)
  const color = pct >= 70 ? '#16A34A' : pct >= 50 ? '#FFCB05' : '#EF4444'
  const grows = pct >= 50
  return (
    <div className="gauge-wrap">
      <div className="gauge-pct" style={{ color }}>{pct}%</div>
      <div className="gauge-label">Probability of ≥50% data-usage growth</div>
      <div>
        <span className={`verdict-badge ${grows ? 'grow' : 'no-grow'}`}>
          {grows
            ? <><CheckCircle size={14} style={{ display:'inline', verticalAlign:'middle', marginRight:4 }} />Likely to grow</>
            : <><XCircle    size={14} style={{ display:'inline', verticalAlign:'middle', marginRight:4 }} />Unlikely to grow</>
          }
        </span>
      </div>
    </div>
  )
}

export default function PredictTab() {
  const [ranges,        setRanges]        = useState(null)
  const [importance,    setImportance]    = useState(null)
  const [metrics,       setMetrics]       = useState(null)
  const [form,          setForm]          = useState(DEFAULTS)
  const [result,        setResult]        = useState(null)
  const [loading,       setLoading]       = useState(false)
  const [error,         setError]         = useState(null)
  const [initErr,       setInitErr]       = useState(null)
  const [custQuery,     setCustQuery]     = useState('')
  const [custSuggs,     setCustSuggs]     = useState([])
  const [showDrop,      setShowDrop]      = useState(false)
  const [custLoading,   setCustLoading]   = useState(false)
  const [custError,     setCustError]     = useState(null)
  const [loadedCust,    setLoadedCust]    = useState(null)
  const debRef = useRef(null)

  useEffect(() => {
    Promise.all([api.featureRanges(), api.featureImportance(), api.modelMetrics()])
      .then(([r, imp, m]) => {
        setRanges(r)
        setImportance(imp.features)
        setMetrics(m)
        setForm(f => ({
          ...f,
          data_before_upgrade:   r.data_before_upgrade?.median   ?? f.data_before_upgrade,
          data_before_std:       r.data_before_std?.median       ?? f.data_before_std,
          days_used_before:      r.days_used_before?.median      ?? f.days_used_before,
          voice_traffic_before:  r.voice_traffic_before?.median  ?? f.voice_traffic_before,
          voice_share_before:    r.voice_share_before?.median    ?? f.voice_share_before,
          data_revenue_before:   r.data_revenue_before?.median   ?? f.data_revenue_before,
          recharge_count_before: r.recharge_count_before?.median ?? f.recharge_count_before,
          recharge_amt_before:   r.recharge_amt_before?.median   ?? f.recharge_amt_before,
          tenure_days:           r.tenure_days?.median           ?? f.tenure_days,
        }))
      })
      .catch(e => setInitErr(e.message))
  }, [])

  const handleChange = (field, val) => setForm(f => ({ ...f, [field]: val }))

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true); setError(null)
    try   { setResult(await api.predict(form)) }
    catch (err) { setError(err.message) }
    finally { setLoading(false) }
  }

  const handleCustSearch = (val) => {
    setCustQuery(val); setCustError(null)
    clearTimeout(debRef.current)
    if (val.length < 1) { setCustSuggs([]); setShowDrop(false); return }
    debRef.current = setTimeout(async () => {
      try { const r = await api.autocomplete(val); setCustSuggs(r); setShowDrop(r.length > 0) }
      catch { setCustSuggs([]) }
    }, 250)
  }

  const loadById = async (id) => {
    if (!id.trim()) return
    setCustLoading(true); setCustError(null); setLoadedCust(null); setResult(null)
    setShowDrop(false); setCustSuggs([])
    try {
      const cust = await api.customer(id.trim())
      setLoadedCust(cust)

      const f = cust.features || {}
      const nf = {
        data_before_upgrade:   f.data_before_upgrade   ?? DEFAULTS.data_before_upgrade,
        data_before_std:       f.data_before_std       ?? DEFAULTS.data_before_std,
        days_used_before:      f.days_used_before != null ? Math.round(f.days_used_before) : DEFAULTS.days_used_before,
        voice_traffic_before:  f.voice_traffic_before  ?? DEFAULTS.voice_traffic_before,
        voice_share_before:    f.voice_share_before    ?? DEFAULTS.voice_share_before,
        data_revenue_before:   f.data_revenue_before   ?? DEFAULTS.data_revenue_before,
        recharge_count_before: f.recharge_count_before != null ? Math.round(f.recharge_count_before) : DEFAULTS.recharge_count_before,
        recharge_amt_before:   f.recharge_amt_before   ?? DEFAULTS.recharge_amt_before,
        tenure_days:           f.tenure_days != null ? Math.round(f.tenure_days) : DEFAULTS.tenure_days,
      }
      setForm(nf)
      setLoading(true); setError(null)
      try   { setResult(await api.predict(nf)) }
      catch (err) { setError(err.message) }
      finally { setLoading(false) }
    } catch (err) {
      setCustError(err.message.includes('404') ? `Customer "${id.trim()}" not found` : err.message)
    } finally { setCustLoading(false) }
  }

  if (initErr) return <div className="error-state">Could not load model data: {initErr}</div>
  if (!ranges)  return <div className="loading-state">Loading model…</div>

  const impTop12 = importance?.slice(0, 12).reverse() ?? []
  const r = ranges

  return (
    <div>
      <div className="section-heading">
        Predict Data Growth
        <span className="section-sub">Enter pre-upgrade customer features or load by Customer ID</span>
      </div>

      <div style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 8, padding: '12px 16px', marginBottom: 20, fontSize: 13, color: '#1E40AF' }}>
        <strong>Real data model</strong> — trained on 30 genuine FeaturePhone→Smartphone upgraders.
        Evaluation: Leave-One-Out CV (LOO AUC <strong>{metrics?.auc ?? '…'}</strong>).
        n=30 is small — interpret probabilities as directional signals, not precise estimates.
      </div>

      {/* Customer ID lookup */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-title">Load from Customer ID</div>
        <p style={{ fontSize: 13, color: '#6B7280', marginBottom: 10 }}>
          Enter a Customer ID to pre-fill all inputs from their real data and run prediction automatically.
        </p>
        <div style={{ display: 'flex', gap: 10, position: 'relative' }}>
          <div style={{ flex: 1, position: 'relative' }}>
            <input
              className="search-input" type="text"
              placeholder="Customer ID or phone number…"
              value={custQuery}
              onChange={e => handleCustSearch(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); loadById(custQuery) } if (e.key === 'Escape') setShowDrop(false) }}
              onBlur={() => setTimeout(() => setShowDrop(false), 150)}
              onFocus={() => custSuggs.length > 0 && setShowDrop(true)}
              autoComplete="off"
            />
            {showDrop && (
              <div className="autocomplete-dropdown">
                {custSuggs.map(s => (
                  <div key={s.user_id} className="autocomplete-item" onMouseDown={() => { setCustQuery(s.user_id); loadById(s.user_id) }}>
                    <span className="autocomplete-id">{s.user_id}</span>
                    <span className="autocomplete-phone">{s.phone_number}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <button type="button" className="btn-primary"
            onClick={() => loadById(custQuery)}
            disabled={custLoading || !custQuery.trim()}
            style={{ whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 6 }}>
            {custLoading
              ? <><Loader size={14} style={{ animation: 'spin 1s linear infinite' }} /> Loading…</>
              : <><Search size={14} /> Load & Predict</>}
          </button>
        </div>
        {custError && <div className="error-state" style={{ marginTop: 8 }}>{custError}</div>}
        {loadedCust && loadedCust.recent_upgrader && (
          <div style={{ marginTop: 10, padding: '8px 12px', background: '#D1FAE5', borderRadius: 6, fontSize: 13, color: '#065F46', display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <span><strong>Loaded:</strong> {loadedCust.user_id}</span>
            {loadedCust.upgrade_date && <span>Upgrade: {loadedCust.upgrade_date}</span>}
            {loadedCust.segment && <span>Segment: {loadedCust.segment}</span>}
            <span style={{ color: '#047857', fontStyle: 'italic' }}>Form pre-filled · prediction run automatically</span>
          </div>
        )}
        {loadedCust && !loadedCust.recent_upgrader && (
          <div style={{ marginTop: 10, padding: '8px 12px', background: '#FFF7ED', border: '1px solid #FDE68A', borderRadius: 6, fontSize: 13, color: '#92400E' }}>
            <strong>{loadedCust.user_id}</strong> has not upgraded yet (device: {loadedCust.features?.real_device_label ?? 'unknown'}) — prediction is based on their current usage patterns as a hypothetical upgrade candidate.
          </div>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
        {/* Left: form */}
        <div>
          <form onSubmit={handleSubmit}>
            <div className="card" style={{ marginBottom: 20 }}>
              <div className="card-title">Pre-Upgrade Data Usage</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <SliderField label="Avg data usage before upgrade" field="data_before_upgrade"
                  min={0} max={Math.ceil(r.data_before_upgrade?.max ?? 20)} step={0.5}
                  value={form.data_before_upgrade} onChange={handleChange} unit=" MB/day" />
                <SliderField label="Usage variability (std dev)" field="data_before_std"
                  min={0} max={Math.ceil(r.data_before_std?.max ?? 15)} step={0.5}
                  value={form.data_before_std} onChange={handleChange} unit=" MB" />
                <SliderField label="Days with non-zero data use" field="days_used_before"
                  min={0} max={60} step={1}
                  value={form.days_used_before} onChange={handleChange} unit=" days" />
              </div>
            </div>

            <div className="card" style={{ marginBottom: 20 }}>
              <div className="card-title">Voice & Revenue Behaviour</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <SliderField label="Avg voice usage before upgrade" field="voice_traffic_before"
                  min={0} max={Math.ceil(r.voice_traffic_before?.max ?? 30)} step={0.5}
                  value={form.voice_traffic_before} onChange={handleChange} unit=" mins/day" />
                <SliderField label="Voice revenue share (0–1)" field="voice_share_before"
                  min={0} max={1} step={0.05}
                  value={form.voice_share_before} onChange={handleChange} unit="" />
                <SliderField label="Avg daily data revenue" field="data_revenue_before"
                  min={0} max={Math.ceil(r.data_revenue_before?.max ?? 50)} step={1}
                  value={form.data_revenue_before} onChange={handleChange} unit=" RWF" />
              </div>
            </div>

            <div className="card" style={{ marginBottom: 20 }}>
              <div className="card-title">Recharge & Tenure</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <SliderField label="Recharge count before upgrade" field="recharge_count_before"
                  min={0} max={Math.ceil(r.recharge_count_before?.max ?? 20)} step={1}
                  value={form.recharge_count_before} onChange={handleChange} unit="" />
                <SliderField label="Total recharge amount before" field="recharge_amt_before"
                  min={0} max={Math.ceil(r.recharge_amt_before?.max ?? 5000)} step={100}
                  value={form.recharge_amt_before} onChange={handleChange} unit=" RWF" />
                <SliderField label="Days observed before upgrade" field="tenure_days"
                  min={0} max={Math.ceil(r.tenure_days?.max ?? 154)} step={1}
                  value={form.tenure_days} onChange={handleChange} unit=" days" />
              </div>
            </div>

            <button type="submit" className="btn-primary" disabled={loading} style={{ width: '100%' }}>
              {loading ? 'Predicting…' : 'Predict Growth Probability'}
            </button>
            {error && <div className="error-state" style={{ marginTop: 12 }}>{error}</div>}
          </form>
        </div>

        {/* Right: result + importance */}
        <div>
          {result ? (
            <div className="predict-result" style={{ marginBottom: 20 }}>
              <GaugeDisplay prob={result.prob_growth} />
              <div className="interpretation-box" style={{ marginTop: 16 }}>{result.interpretation}</div>
              <div className="action-box">
                <div style={{ flex: 1 }}>
                  <div className="action-label">Recommended Action</div>
                  <div className="action-value">{result.recommended_action}</div>
                </div>
                <div style={{ flex: 1 }}>
                  <div className="action-label">Offer</div>
                  <div className="action-value">{result.offer}</div>
                </div>
              </div>
            </div>
          ) : (
            <div className="card" style={{ marginBottom: 20, textAlign: 'center', padding: 32, color: '#6B7280' }}>
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}>
                <TrendingUp size={40} strokeWidth={1.5} />
              </div>
              <div>Load a Customer ID above or fill in the form and click Predict.</div>
            </div>
          )}

          {metrics && (
            <div className="card" style={{ marginBottom: 20 }}>
              <div className="card-title">Model Performance</div>
              <div style={{ fontSize: 12, color: '#6B7280', marginBottom: 8 }}>{metrics.note ?? metrics.evaluation ?? 'LOO CV'}</div>
              <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', marginBottom: 12 }}>
                <div><span style={{ color: '#6B7280', fontSize: 12 }}>LOO AUC </span><strong style={{ fontSize: 18 }}>{metrics.auc}</strong></div>
                <div><span style={{ color: '#6B7280', fontSize: 12 }}>Base rate </span><strong style={{ fontSize: 18 }}>{Math.round((metrics.base_rate ?? 0) * 100)}%</strong></div>
                <div><span style={{ color: '#6B7280', fontSize: 12 }}>Cohort n </span><strong style={{ fontSize: 18 }}>{metrics.cohort_size}</strong></div>
              </div>
              {metrics.confusion_matrix && (
                <div style={{ fontSize: 12 }}>
                  <div style={{ fontWeight: 600, marginBottom: 6, color: '#6B7280' }}>Confusion Matrix (LOO predictions)</div>
                  <table style={{ borderCollapse: 'collapse', fontSize: 12 }}>
                    <thead>
                      <tr>
                        <th style={{ padding: '4px 12px', background: '#F7F7F7', border: '1px solid #E5E7EB' }}></th>
                        <th style={{ padding: '4px 12px', background: '#F7F7F7', border: '1px solid #E5E7EB' }}>Pred: No Growth</th>
                        <th style={{ padding: '4px 12px', background: '#F7F7F7', border: '1px solid #E5E7EB' }}>Pred: Growth</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td style={{ padding: '4px 12px', background: '#F7F7F7', border: '1px solid #E5E7EB', fontWeight: 600 }}>Actual: No Growth</td>
                        <td style={{ padding: '4px 12px', border: '1px solid #E5E7EB', background: '#D1FAE5', textAlign: 'center', fontWeight: 700 }}>{metrics.confusion_matrix.tn}</td>
                        <td style={{ padding: '4px 12px', border: '1px solid #E5E7EB', background: '#FEE2E2', textAlign: 'center' }}>{metrics.confusion_matrix.fp}</td>
                      </tr>
                      <tr>
                        <td style={{ padding: '4px 12px', background: '#F7F7F7', border: '1px solid #E5E7EB', fontWeight: 600 }}>Actual: Growth</td>
                        <td style={{ padding: '4px 12px', border: '1px solid #E5E7EB', background: '#FEE2E2', textAlign: 'center' }}>{metrics.confusion_matrix.fn}</td>
                        <td style={{ padding: '4px 12px', border: '1px solid #E5E7EB', background: '#D1FAE5', textAlign: 'center', fontWeight: 700 }}>{metrics.confusion_matrix.tp}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {impTop12.length > 0 && (
            <div className="card">
              <div className="card-title">Feature Importance (Random Forest)</div>
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={impTop12} layout="vertical" margin={{ top: 0, right: 20, left: 160, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 10 }} />
                  <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={160} />
                  <Tooltip formatter={(v) => [v.toFixed(4), 'Importance']} />
                  <Bar dataKey="importance" fill="#FFCB05" radius={[0, 4, 4, 0]}>
                    {impTop12.map((_, i) => (
                      <Cell key={i} fill={i >= impTop12.length - 3 ? '#FFCB05' : '#6B7280'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
