import { useState, useEffect, useCallback } from 'react'
import { Smartphone } from 'lucide-react'
import { api } from '../api.js'
import SyntheticBadge from '../components/SyntheticBadge.jsx'
import SegPill from '../components/SegPill.jsx'
import ScoreBar from '../components/ScoreBar.jsx'

function fmt(n, dec = 2) {
  if (n == null) return '—'
  return Number(n).toLocaleString(undefined, { maximumFractionDigits: dec })
}

const ACTION_COLORS = {
  'Premium upsell': '#0D9488',
  'Upsell — predicted to grow': '#16A34A',
  'Educate before upsell': '#F97316',
  'Onboarding campaign': '#EF4444',
  'Retain — light touch': '#6B7280',
}

function exportCSV(targets) {
  const header = ['user_id','phone_number','segment','prob_growth','priority_rank','suggested_action','offer_type','upgrade_date','transition_type','data_before_upgrade','data_after_upgrade']
  const rows = targets.map(t =>
    header.map(k => JSON.stringify(t[k] ?? '')).join(',')
  )
  const csv = [header.join(','), ...rows].join('\n')
  const blob = new Blob([csv], { type: 'text/csv' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'campaign_targets.csv'
  a.click()
  URL.revokeObjectURL(url)
}

export default function TargetsTab({ dateRange }) {
  const [data, setData] = useState(null)
  const [segment, setSegment] = useState('')
  const [sortBy, setSortBy] = useState('prob_growth')
  const [sortDir, setSortDir] = useState('desc')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const params = {
        ...(segment ? { segment } : {}),
        sort_by: sortBy,
        sort_dir: sortDir,
        page,
        page_size: 20,
      }
      if (dateRange?.from) params.upgrade_date_from = dateRange.from
      if (dateRange?.to) params.upgrade_date_to = dateRange.to
      const res = await api.targets(params)
      setData(res)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [segment, sortBy, sortDir, page, dateRange?.from, dateRange?.to])

  useEffect(() => { load() }, [load])

  const handleSort = (col) => {
    if (sortBy === col) setSortDir(d => d === 'desc' ? 'asc' : 'desc')
    else { setSortBy(col); setSortDir('desc') }
    setPage(1)
  }

  const sortIcon = (col) => sortBy === col ? (sortDir === 'desc' ? ' ↓' : ' ↑') : ''

  const totalPages = data ? Math.ceil(data.total / 20) : 1

  return (
    <div style={{ opacity: loading && data ? 0.55 : 1, transition: 'opacity 0.15s' }} aria-busy={loading}>
      <div className="section-heading">
        Campaign Targets
        <span className="section-sub">{data?.total} customers ranked by growth probability</span>
        {/* <SyntheticBadge /> */}
      </div>

      {/* Filter row */}
      <div className="filter-row">
        <select
          className="filter-select"
          value={segment}
          onChange={e => { setSegment(e.target.value); setPage(1) }}
        >
          <option value="">All segments</option>
          {data?.segments?.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        {data && (
          <span style={{ fontSize: 13, color: '#6B7280' }}>
            Showing {((page - 1) * 20) + 1}–{Math.min(page * 20, data.total)} of {data.total}
          </span>
        )}
        <div style={{ flex: 1 }} />
        {data?.targets?.length > 0 && (
          <button className="btn-secondary" onClick={() => exportCSV(data.targets)}>
            ↓ Export page as CSV
          </button>
        )}
      </div>

      {loading && !data && <div className="loading-state">Loading…</div>}
      {error && <div className="error-state">{error}</div>}

      {/* Keep the table mounted while refetching — unmounting it collapses the
          page height and throws the scroll position back to the top. */}
      {data && (
        <>
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th onClick={() => handleSort('priority_rank')}>Rank{sortIcon('priority_rank')}</th>
                  <th>Customer</th>
                  <th>Segment</th>
                  <th onClick={() => handleSort('prob_growth')}>Growth Prob{sortIcon('prob_growth')}</th>
                  <th onClick={() => handleSort('upgrade_date')}>Upgrade Date{sortIcon('upgrade_date')}</th>
                  <th>Recommended Action</th>
                  <th>Offer</th>
                  <th onClick={() => handleSort('data_before_upgrade')}>Before (MB){sortIcon('data_before_upgrade')}</th>
                  <th onClick={() => handleSort('data_after_upgrade')}>After (MB){sortIcon('data_after_upgrade')}</th>
                  <th>Region</th>
                  <th>Age</th>
                </tr>
              </thead>
              <tbody>
                {data.targets.map(t => (
                  <tr key={t.user_id}>
                    <td style={{ fontWeight: 600, color: '#6B7280' }}>#{t.priority_rank}</td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{t.user_id}</div>
                      <div style={{ fontSize: 11, color: '#6B7280' }}><Smartphone size={11} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 3 }} />{t.phone_number}</div>
                    </td>
                    <td><SegPill segment={t.segment} /></td>
                    <td><ScoreBar value={t.prob_growth} /></td>
                    <td style={{ fontSize: 12 }}>{t.upgrade_date ? t.upgrade_date.slice(0, 10) : '—'}</td>
                    <td>
                      <span style={{
                        fontSize: 12, fontWeight: 600,
                        color: ACTION_COLORS[t.suggested_action] || '#1A1A1A',
                      }}>
                        {t.suggested_action}
                      </span>
                    </td>
                    <td style={{ fontSize: 12, color: '#6B7280' }}>{t.offer_type}</td>
                    <td style={{ fontSize: 12 }}>{fmt(t.data_before_upgrade)}</td>
                    <td style={{ fontSize: 12, fontWeight: 600 }}>{fmt(t.data_after_upgrade)}</td>
                    <td style={{ fontSize: 12 }}>{t.region}</td>
                    <td style={{ fontSize: 12 }}>{t.age_band}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pagination">
            <button className="page-btn" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>← Prev</button>
            <span className="page-info">Page {page} of {totalPages}</span>
            <button className="page-btn" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>Next →</button>
          </div>
        </>
      )}
    </div>
  )
}
