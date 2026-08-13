import { useEffect, useMemo, useState } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  ResponsiveContainer, LineChart, Line, PieChart, Pie,
  ScatterChart, Scatter, ReferenceLine, Label, Cell, LabelList,
} from 'recharts'
import { api } from '../api.js'
import KPICard from '../components/KPICard.jsx'
import MonthCards from '../components/MonthCards.jsx'
import {
  CAT, DEVICE_COLORS, deviceColor, SEGMENT_COLORS, SEGMENT_ORDER,
  REVENUE_COLORS, WINDOW_COLORS, DIVERGING, CONTEXT, GRID, AXIS, ALERT,
} from '../theme.js'

function fmt(n, dec = 1) {
  if (n == null) return '—'
  return Number(n).toLocaleString(undefined, { maximumFractionDigits: dec })
}

/** Compact RWF: 1 234 567 -> 1.23M. Axis ticks and dense tables only. */
function fmtK(n) {
  if (n == null) return '—'
  const v = Number(n)
  if (Math.abs(v) >= 1e6) return `${(v / 1e6).toFixed(2)}M`
  if (Math.abs(v) >= 1e3) return `${Math.round(v / 1e3)}k`
  return fmt(v, 0)
}

const Tip = ({ active, payload, label, unit = '', dec = 1, total = false }) => {
  if (!active || !payload?.length) return null
  const rows = payload.filter(p => p.value != null)
  const sum = rows.reduce((s, p) => s + (Number(p.value) || 0), 0)
  return (
    <div style={{
      background: '#fff', border: `1px solid ${GRID}`, borderRadius: 6,
      padding: '9px 12px', fontSize: 12, boxShadow: '0 2px 10px rgba(0,0,0,0.10)',
    }}>
      {label != null && <div style={{ fontWeight: 600, marginBottom: 5 }}>{label}</div>}
      {rows.map((p, i) => (
        <div key={i} style={{ display: 'flex', gap: 10, justifyContent: 'space-between', lineHeight: 1.7 }}>
          <span style={{ color: '#4B5563' }}>
            <span className="swatch" style={{ background: p.color }} />
            {p.name}
          </span>
          <strong>{typeof p.value === 'number' ? fmt(p.value, dec) : p.value}{unit}</strong>
        </div>
      ))}
      {total && rows.length > 1 && (
        <div style={{ display: 'flex', gap: 10, justifyContent: 'space-between',
                      borderTop: `1px solid ${GRID}`, marginTop: 5, paddingTop: 5 }}>
          <span style={{ color: '#4B5563' }}>Total</span>
          <strong>{fmt(sum, dec)}{unit}</strong>
        </div>
      )}
    </div>
  )
}

const Empty = ({ children }) => <div className="empty-note">{children}</div>

export default function InsightsTab({ dateRange }) {
  const [cohort, setCohort] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [segMonth, setSegMonth] = useState(null)   // null = all months

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    const params = {}
    if (dateRange?.from) params.date_from = dateRange.from
    if (dateRange?.to) params.date_to = dateRange.to
    const q = new URLSearchParams(params).toString()
    api.cohortOverview(q ? `?${q}` : '')
      .then(c => { if (!cancelled) { setCohort(c); setSegMonth(null); setError(null) } })
      .catch(e => { if (!cancelled) setError(e.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [dateRange?.from, dateRange?.to])

  const win = cohort?.date_range
  const rev = cohort?.revenue_totals
  const wa = cohort?.window_adoption
  const wc = cohort?.window_comparison
  const monthly = cohort?.monthly_metrics ?? []
  const deviceTypes = cohort?.device_types ?? []
  const segMonths = cohort?.segments_by_month ?? []

  /** Adoption segments for the selected month card (or the whole window). */
  const activeSegments = useMemo(() => {
    if (!cohort) return []
    if (segMonth == null) return cohort.segment_counts ?? []
    return segMonths.find(m => m.month === segMonth)?.segment_counts ?? []
  }, [cohort, segMonth, segMonths])

  const segTotal = activeSegments.reduce((s, x) => s + x.count, 0)
  const segLabel = segMonth == null
    ? 'all upgraders in window'
    : segMonths.find(m => m.month === segMonth)?.label ?? segMonth

  const windowCompareData = useMemo(() => {
    if (!wc?.before || !wc?.after) return []
    return [
      { metric: 'Data MB / day',     Before: wc.before.data_mb_per_day,       After: wc.after.data_mb_per_day },
      { metric: 'Voice mins / day',  Before: wc.before.voice_mins_per_day,    After: wc.after.voice_mins_per_day },
      { metric: 'Data revenue / day', Before: wc.before.data_revenue_per_day, After: wc.after.data_revenue_per_day },
      { metric: 'Voice revenue / day', Before: wc.before.voice_revenue_per_day, After: wc.after.voice_revenue_per_day },
      { metric: 'Recharge RWF / day', Before: wc.before.recharge_per_day,     After: wc.after.recharge_per_day },
      { metric: '% days with data',  Before: wc.before.active_data_day_pct,   After: wc.after.active_data_day_pct },
    ]
  }, [wc])

  /** Before/after histograms share one set of bin edges — zip them into one series. */
  const usageDist = useMemo(() => {
    const before = cohort?.before_dist ?? []
    const after = cohort?.after_dist ?? []
    return before.map((b, i) => ({ bin: b.bin, Before: b.count, After: after[i]?.count ?? 0 }))
  }, [cohort])

  /** The y=x guide must span the plotted range, not a hard-coded 400. */
  const scatterMax = useMemo(() => {
    const pts = cohort?.scatter_data ?? []
    return pts.reduce((m, p) => Math.max(m, p.before ?? 0, p.after ?? 0), 10)
  }, [cohort])

  // Only tear the page down on the very first load. On a date change we keep the
  // previous charts mounted and dim them — unmounting collapses the page height,
  // which yanks the scroll position back to the top mid-interaction.
  if (loading && !cohort) return <div className="loading-state">Loading insights…</div>
  if (error && !cohort) return <div className="error-state">Error: {error}</div>

  const nonDataCount = cohort?.segment_counts?.find(s => s.segment === 'Non-data user')?.count

  return (
    <div style={{ opacity: loading ? 0.55 : 1, transition: 'opacity 0.15s' }} aria-busy={loading}>
      {error && (
        <div className="error-state" style={{ marginTop: 0 }}>
          Couldn't refresh for this range: {error} — showing the previous result.
        </div>
      )}
      {/* Provenance */}
      <div style={{
        background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 8,
        padding: '10px 16px', marginBottom: 14, fontSize: 13, color: '#1E40AF',
      }}>
        <strong>Real data.</strong> {fmt(cohort?.all_customers_count, 0)} customers × 154 days of the daily telco panel.
        Cohort: {cohort?.cohort_size ?? '—'} confirmed FeaturePhone/Basic→Smartphone upgraders.
        Statistical noise is high at small n — treat cohort-level numbers as directional.
      </div>

      {/* Active window */}
      <div className="window-note">
        <span>
          Window: <strong>{win?.from ?? '—'} → {win?.to ?? '—'}</strong> ({win?.days ?? 0} days,
          {' '}{cohort?.months?.length ?? 0} month{(cohort?.months?.length ?? 0) === 1 ? '' : 's'})
        </span>
        <span style={{ color: '#9CA3AF' }}>·</span>
        <span>
          {win?.filtered
            ? <>Filtered — usage, recharges and the upgrade cohort are all clipped to this range.</>
            : <>Full panel. Use the date range in the header to narrow every chart below.</>}
        </span>
      </div>

      {/* ── KPI Row ── */}
      <div className="kpi-grid">
        <KPICard label="Total Customers" value={fmt(cohort?.all_customers_count, 0)} sub="In daily panel" />
        <KPICard label="Upgraders in Window" value={fmt(cohort?.cohort_size, 0)} sub="FP/Basic→SP transitions" accent={CAT[0]} />
        <KPICard label="Active Data Users" value={fmt(cohort?.active_data_users, 0)} sub={`${fmt(cohort?.active_data_user_pct)}% of ${fmt(cohort?.active_users, 0)} active`} accent={CAT[2]} />
        <KPICard label="Total Revenue" value={`${fmtK(rev ? rev.data + rev.voice + rev.sms : null)}`} sub="RWF in window" accent={CAT[0]} />
        <KPICard label="Data Revenue Share" value={rev ? `${rev.data_share_pct}%` : '—'} sub={`${fmtK(rev?.data)} RWF of data`} accent={CAT[0]} />
        <KPICard label="Recharges" value={fmtK(cohort?.recharge_totals?.amount)} sub={`${fmt(cohort?.recharge_totals?.count, 0)} events · ${fmt(cohort?.recharge_totals?.users, 0)} users`} accent={CAT[1]} />
        <KPICard label="Data Traffic" value={`${fmt((cohort?.total_data_mb ?? 0) / 1024, 0)} GB`} sub="All customers in window" accent={CAT[2]} />
        <KPICard label="Flagged: Onboarding" value={fmt(nonDataCount, 0)} sub="Non-data users in cohort" accent={ALERT} />
      </div>

      {/* ══════════════ DEVICES ══════════════ */}
      <div className="section-heading" style={{ marginTop: 24 }}>
        Device Base Over Time
        <span className="section-sub">Reconstructed month by month from upgrade dates</span>
      </div>

      {/* 1 — Device mix per month */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-title">Device-Type Distribution by Month</div>
        <p style={{ fontSize: 12, color: AXIS, marginBottom: 10 }}>
          One group of bars per month — each bar is a device type, so you can watch the base shift as
          customers upgrade. A customer counts as a Smartphone from their upgrade month onward.
        </p>
        {cohort?.device_mix_monthly?.length ? (
          <ResponsiveContainer width="100%" height={330}>
            <BarChart data={cohort.device_mix_monthly} margin={{ top: 8, right: 12, left: -12, bottom: 34 }} barGap={2}>
              <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={{ stroke: GRID }}>
                <Label value="Month" offset={-22} position="insideBottom" style={{ fontSize: 11, fill: AXIS }} />
              </XAxis>
              <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={46}>
                <Label value="Customers" angle={-90} position="insideLeft" offset={22} style={{ fontSize: 11, fill: AXIS, textAnchor: 'middle' }} />
              </YAxis>
              <Tooltip cursor={{ fill: 'rgba(0,0,0,0.035)' }} content={<Tip dec={0} total />} />
              <Legend verticalAlign="top" height={30} iconType="square" iconSize={9} wrapperStyle={{ fontSize: 12 }} />
              {deviceTypes.map(d => (
                <Bar key={d} dataKey={d} name={d} fill={deviceColor(d)} radius={[3, 3, 0, 0]} maxBarSize={22} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        ) : <Empty>No months in the selected range.</Empty>}
        <p className="chart-note">
          Origin device comes from <code>transition_type</code> for upgraders and <code>real_device_label</code> for
          everyone else; customers are only counted in months they were observed. Jun 2026 covers 1–3 Jun only.
        </p>
      </div>

      {/* 3 — Device movement per month */}
      <div className="chart-grid chart-grid-2" style={{ marginBottom: 20 }}>
        <div className="card">
          <div className="card-title">Device Movement per Month</div>
          <p style={{ fontSize: 12, color: AXIS, marginBottom: 10 }}>
            Upgrades completed in each month, split by the device they came from.
            {cohort?.peak_move_month ? <> Peak: <strong>{cohort.peak_move_month}</strong>.</> : null}
          </p>
          {cohort?.device_movement_monthly?.length ? (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={cohort.device_movement_monthly} margin={{ top: 8, right: 12, left: -18, bottom: 8 }} barGap={2}>
                <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={{ stroke: GRID }} />
                <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip cursor={{ fill: 'rgba(0,0,0,0.035)' }} content={<Tip dec={0} total />} />
                <Legend verticalAlign="top" height={30} iconType="square" iconSize={9} wrapperStyle={{ fontSize: 12 }} />
                {(cohort.transition_types ?? []).map((t, i) => (
                  <Bar key={t} dataKey={t} name={t} fill={CAT[i]} radius={[3, 3, 0, 0]} maxBarSize={30}>
                    <LabelList dataKey={t} position="top" style={{ fontSize: 10, fill: AXIS }} />
                  </Bar>
                ))}
              </BarChart>
            </ResponsiveContainer>
          ) : <Empty>No upgrades in the selected range.</Empty>}
          <p className="chart-note">
            {fmt(cohort?.total_device_moves, 0)} upgrades in this window.
          </p>
        </div>

        <div className="card">
          <div className="card-title">Net Change in Device Base</div>
          <p style={{ fontSize: 12, color: AXIS, marginBottom: 10 }}>
            Same events seen from the fleet's side: smartphones gained above the line,
            feature/basic handsets retired below it.
          </p>
          {cohort?.device_net_movement?.length ? (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={cohort.device_net_movement} margin={{ top: 8, right: 12, left: -18, bottom: 8 }} barGap={2} stackOffset="sign">
                <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip cursor={{ fill: 'rgba(0,0,0,0.035)' }} content={<Tip dec={0} />} />
                <Legend verticalAlign="top" height={30} iconType="square" iconSize={9} wrapperStyle={{ fontSize: 12 }} />
                <ReferenceLine y={0} stroke="#9CA3AF" strokeWidth={1.5} />
                <Bar dataKey="Smartphone" name="Smartphone +" fill={DIVERGING.positive} radius={[3, 3, 0, 0]} maxBarSize={20} />
                <Bar dataKey="FeaturePhone" name="FeaturePhone −" fill={DIVERGING.negative} radius={[0, 0, 3, 3]} maxBarSize={20} />
                <Bar dataKey="Basic" name="Basic −" fill={CAT[4]} radius={[0, 0, 3, 3]} maxBarSize={20} />
              </BarChart>
            </ResponsiveContainer>
          ) : <Empty>No movement in the selected range.</Empty>}
        </div>
      </div>

      {/* Device mix snapshot at end of window */}
      <div className="chart-grid chart-grid-2" style={{ marginBottom: 20 }}>
        <div className="card">
          <div className="card-title">Device Mix at {win?.to ?? 'end of window'}</div>
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={cohort?.device_distribution} margin={{ top: 8, right: 16, left: -12, bottom: 46 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
              <XAxis dataKey="device" tick={{ fontSize: 11 }} angle={-32} textAnchor="end" interval={0} tickLine={false} axisLine={{ stroke: GRID }} />
              <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={44} />
              <Tooltip cursor={{ fill: 'rgba(0,0,0,0.035)' }} content={<Tip dec={0} />} />
              <Bar dataKey="count" name="Customers" radius={[4, 4, 0, 0]} maxBarSize={54}>
                <LabelList dataKey="count" position="top" style={{ fontSize: 11, fill: AXIS }} />
                {cohort?.device_distribution?.map((d, i) => (
                  <Cell key={d.device} fill={deviceColor(d.device, i)} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          <p className="chart-note">
            Snapshot of the last month in the window — this is the same reconstruction as the chart above,
            not the frozen first-known label.
          </p>
        </div>

        {/* Revenue mix */}
        <div className="card">
          <div className="card-title">Revenue Mix — all customers in window</div>
          {rev ? (
            <>
              <ResponsiveContainer width="100%" height={210}>
                <BarChart
                  data={[
                    { type: 'Data', total: rev.data, share: rev.data_share_pct, fill: REVENUE_COLORS.data },
                    { type: 'Voice', total: rev.voice, share: rev.voice_share_pct, fill: REVENUE_COLORS.voice },
                    { type: 'SMS', total: rev.sms, share: rev.sms_share_pct, fill: REVENUE_COLORS.sms },
                  ]}
                  margin={{ top: 8, right: 16, left: 0, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
                  <XAxis dataKey="type" tick={{ fontSize: 12 }} tickLine={false} axisLine={{ stroke: GRID }} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={fmtK} tickLine={false} axisLine={false} width={52} />
                  <Tooltip cursor={{ fill: 'rgba(0,0,0,0.035)' }} content={<Tip dec={0} unit=" RWF" />} />
                  <Bar dataKey="total" name="Revenue" radius={[4, 4, 0, 0]} maxBarSize={64}>
                    <LabelList dataKey="share" position="top" formatter={v => `${v}%`} style={{ fontSize: 11, fill: AXIS }} />
                    <Cell fill={REVENUE_COLORS.data} />
                    <Cell fill={REVENUE_COLORS.voice} />
                    <Cell fill={REVENUE_COLORS.sms} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
              <p className="chart-note">
                Voice still dominates; Data at {rev.data_share_pct}% is the upsell headroom.
              </p>
            </>
          ) : <Empty>No revenue rows in this window.</Empty>}
        </div>
      </div>

      {/* ══════════════ MONEY & TRAFFIC ══════════════ */}
      <div className="section-heading" style={{ marginTop: 8 }}>
        Revenue, Recharges &amp; Traffic
        <span className="section-sub">All customers, month by month</span>
      </div>

      <div className="chart-grid chart-grid-2" style={{ marginBottom: 20 }}>
        <div className="card">
          <div className="card-title">Revenue by Month</div>
          {monthly.length ? (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={monthly} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={{ stroke: GRID }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={fmtK} tickLine={false} axisLine={false} width={52} />
                <Tooltip cursor={{ fill: 'rgba(0,0,0,0.035)' }} content={<Tip dec={0} unit=" RWF" total />} />
                <Legend verticalAlign="top" height={30} iconType="square" iconSize={9} wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="data_revenue" name="Data" stackId="rev" fill={REVENUE_COLORS.data} stroke="#fff" strokeWidth={1.5} maxBarSize={54} />
                <Bar dataKey="voice_revenue" name="Voice" stackId="rev" fill={REVENUE_COLORS.voice} stroke="#fff" strokeWidth={1.5} maxBarSize={54} />
                <Bar dataKey="sms_revenue" name="SMS" stackId="rev" fill={REVENUE_COLORS.sms} stroke="#fff" strokeWidth={1.5} radius={[4, 4, 0, 0]} maxBarSize={54} />
              </BarChart>
            </ResponsiveContainer>
          ) : <Empty>No revenue in the selected range.</Empty>}
          <p className="chart-note">Jun 2026 is a partial month (1–3 Jun), hence the short bar.</p>
        </div>

        <div className="card">
          <div className="card-title">Recharges by Month</div>
          {monthly.length ? (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={monthly} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={{ stroke: GRID }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={fmtK} tickLine={false} axisLine={false} width={52} />
                <Tooltip
                  cursor={{ fill: 'rgba(0,0,0,0.035)' }}
                  content={({ active, payload, label }) => {
                    if (!active || !payload?.length) return null
                    const d = payload[0].payload
                    return (
                      <div style={{ background: '#fff', border: `1px solid ${GRID}`, borderRadius: 6, padding: '9px 12px', fontSize: 12 }}>
                        <div style={{ fontWeight: 600, marginBottom: 5 }}>{label}</div>
                        <div>Recharged: <strong>{fmt(d.recharge_amount, 0)} RWF</strong></div>
                        <div>Events: <strong>{fmt(d.recharge_count, 0)}</strong></div>
                        <div>Customers recharging: <strong>{fmt(d.recharge_users, 0)}</strong></div>
                        <div>Average top-up: <strong>{fmt(d.avg_recharge, 0)} RWF</strong></div>
                      </div>
                    )
                  }}
                />
                <Bar dataKey="recharge_amount" name="Recharged (RWF)" fill={CAT[1]} radius={[4, 4, 0, 0]} maxBarSize={54}>
                  <LabelList dataKey="recharge_amount" position="top" formatter={fmtK} style={{ fontSize: 10, fill: AXIS }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : <Empty>No recharges in the selected range.</Empty>}
          <p className="chart-note">
            Hover for event count, distinct customers and average top-up size.
          </p>
        </div>
      </div>

      <div className="chart-grid chart-grid-2" style={{ marginBottom: 20 }}>
        <div className="card">
          <div className="card-title">Active Data Users by Month</div>
          <p style={{ fontSize: 12, color: AXIS, marginBottom: 10 }}>
            Customers with any data traffic in the month, against everyone active on the network.
          </p>
          {monthly.length ? (
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={monthly} margin={{ top: 8, right: 12, left: -18, bottom: 8 }} barGap={2}>
                <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={{ stroke: GRID }} />
                <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <Tooltip cursor={{ fill: 'rgba(0,0,0,0.035)' }} content={<Tip dec={0} />} />
                <Legend verticalAlign="top" height={30} iconType="square" iconSize={9} wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="active_users" name="Active customers" fill={CONTEXT} radius={[3, 3, 0, 0]} maxBarSize={30} />
                <Bar dataKey="active_data_users" name="Used data" fill={CAT[2]} radius={[3, 3, 0, 0]} maxBarSize={30}>
                  <LabelList dataKey="data_user_pct" position="top" formatter={v => `${v}%`} style={{ fontSize: 10, fill: AXIS }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : <Empty>Nothing in the selected range.</Empty>}
        </div>

        <div className="card">
          <div className="card-title">Data Traffic by Month</div>
          <p style={{ fontSize: 12, color: AXIS, marginBottom: 10 }}>
            Total gigabytes carried. Per-user intensity is in the tooltip — it is a different scale,
            so it is not plotted on this axis.
          </p>
          {monthly.length ? (
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={monthly} margin={{ top: 8, right: 12, left: -8, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={{ stroke: GRID }} />
                <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={54}
                  label={{ value: 'GB', angle: -90, position: 'insideLeft', offset: 16, style: { fontSize: 11, fill: AXIS } }} />
                <Tooltip
                  cursor={{ fill: 'rgba(0,0,0,0.035)' }}
                  content={({ active, payload, label }) => {
                    if (!active || !payload?.length) return null
                    const d = payload[0].payload
                    return (
                      <div style={{ background: '#fff', border: `1px solid ${GRID}`, borderRadius: 6, padding: '9px 12px', fontSize: 12 }}>
                        <div style={{ fontWeight: 600, marginBottom: 5 }}>{label}</div>
                        <div>Traffic: <strong>{fmt(d.data_gb)} GB</strong></div>
                        <div>Per data user: <strong>{fmt(d.mb_per_data_user)} MB</strong></div>
                        <div>Data revenue: <strong>{fmt(d.data_revenue, 0)} RWF</strong></div>
                        <div>ARPU: <strong>{fmt(d.arpu, 0)} RWF</strong></div>
                      </div>
                    )
                  }}
                />
                <Bar dataKey="data_gb" name="Data traffic (GB)" fill={CAT[0]} radius={[4, 4, 0, 0]} maxBarSize={54}>
                  <LabelList dataKey="data_gb" position="top" formatter={v => fmt(v, 0)} style={{ fontSize: 10, fill: AXIS }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : <Empty>Nothing in the selected range.</Empty>}
        </div>
      </div>

      {/* Device money */}
      <div className="chart-grid chart-grid-2" style={{ marginBottom: 20 }}>
        <div className="card">
          <div className="card-title">Money per Device Type</div>
          <p style={{ fontSize: 12, color: AXIS, marginBottom: 10 }}>
            Average revenue per customer over the window, split by stream.
          </p>
          {cohort?.device_money?.length ? (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart
                data={cohort.device_money.map(d => ({
                  device: d.device,
                  Data: d.users ? Math.round(d.data_revenue / d.users) : 0,
                  Voice: d.users ? Math.round(d.voice_revenue / d.users) : 0,
                  SMS: d.users ? Math.round(d.sms_revenue / d.users) : 0,
                }))}
                layout="vertical"
                margin={{ top: 8, right: 20, left: 24, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={GRID} horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={fmtK} tickLine={false} axisLine={false}>
                  <Label value="RWF per customer" offset={-4} position="insideBottom" style={{ fontSize: 11, fill: AXIS }} />
                </XAxis>
                <YAxis type="category" dataKey="device" tick={{ fontSize: 11 }} width={92} tickLine={false} axisLine={false} />
                <Tooltip cursor={{ fill: 'rgba(0,0,0,0.035)' }} content={<Tip dec={0} unit=" RWF" total />} />
                <Legend verticalAlign="top" height={30} iconType="square" iconSize={9} wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Data" stackId="m" fill={REVENUE_COLORS.data} stroke="#fff" strokeWidth={1.5} maxBarSize={22} />
                <Bar dataKey="Voice" stackId="m" fill={REVENUE_COLORS.voice} stroke="#fff" strokeWidth={1.5} maxBarSize={22} />
                <Bar dataKey="SMS" stackId="m" fill={REVENUE_COLORS.sms} stroke="#fff" strokeWidth={1.5} radius={[0, 4, 4, 0]} maxBarSize={22} />
              </BarChart>
            </ResponsiveContainer>
          ) : <Empty>No device revenue in this window.</Empty>}
        </div>

        <div className="card">
          <div className="card-title">Device Economics — figures</div>
          {cohort?.device_money?.length ? (
            <div style={{ overflowX: 'auto' }}>
              <table className="mini-table">
                <thead>
                  <tr>
                    <th>Device</th>
                    <th>Users</th>
                    <th>Revenue</th>
                    <th>Per user</th>
                    <th>Traffic</th>
                    <th>Data users</th>
                    <th>Recharged</th>
                  </tr>
                </thead>
                <tbody>
                  {cohort.device_money.map(d => (
                    <tr key={d.device}>
                      <td>
                        <span className="swatch" style={{ background: deviceColor(d.device) }} />
                        {d.device}
                      </td>
                      <td>{fmt(d.users, 0)}</td>
                      <td>{fmtK(d.total_revenue)}</td>
                      <td>{fmt(d.revenue_per_user, 0)}</td>
                      <td>{fmt(d.data_gb, 0)} GB</td>
                      <td>{fmt(d.active_data_users, 0)} ({fmt(d.data_user_pct, 0)}%)</td>
                      <td>{fmtK(d.recharge_amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty>No device revenue in this window.</Empty>}
          <p className="chart-note">
            All amounts in RWF for the selected window. Device is the customer's panel label, so a
            customer who upgraded mid-window is counted once under their recorded label.
          </p>
        </div>
      </div>

      {/* ══════════════ WINDOW FOR NEW SMARTPHONE USERS ══════════════ */}
      <div className="section-heading" style={{ marginTop: 8 }}>
        Window for New Smartphone Users
        <span className="section-sub">How long after upgrading before they touch data</span>
      </div>

      <div className="chart-grid chart-grid-2" style={{ marginBottom: 20 }}>
        <div className="card">
          <div className="card-title">Time to First Data Use</div>
          {wa?.buckets?.length ? (
            <>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={wa.buckets} margin={{ top: 8, right: 12, left: -18, bottom: 34 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
                  <XAxis dataKey="bucket" tick={{ fontSize: 10 }} angle={-30} textAnchor="end" interval={0} tickLine={false} axisLine={{ stroke: GRID }} />
                  <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip cursor={{ fill: 'rgba(0,0,0,0.035)' }} content={<Tip dec={0} />} />
                  <Bar dataKey="count" name="Upgraders" radius={[4, 4, 0, 0]} maxBarSize={44}>
                    <LabelList dataKey="count" position="top" style={{ fontSize: 10, fill: AXIS }} />
                    {wa.buckets.map(b => (
                      <Cell key={b.bucket} fill={b.bucket === 'Never' ? ALERT : CAT[0]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
              <div className="stat-row">
                <div><span className="stat-label">Median</span><span className="stat-value">{fmt(wa.median_days)} d</span></div>
                <div><span className="stat-label">Same day</span><span className="stat-value">{fmt(wa.pct_same_day)}%</span></div>
                <div><span className="stat-label">Within 7 d</span><span className="stat-value">{fmt(wa.pct_within_7)}%</span></div>
                <div><span className="stat-label">Never</span><span className="stat-value" style={{ color: ALERT }}>{fmt(wa.never, 0)}</span></div>
              </div>
            </>
          ) : <Empty>No upgraders in the selected range.</Empty>}
        </div>

        <div className="card">
          <div className="card-title">Cumulative Data Adoption After Upgrade</div>
          <p style={{ fontSize: 12, color: AXIS, marginBottom: 10 }}>
            Share of new smartphone users who have used data by day N. The curve flattens after
            ~day 14 — that plateau is the outreach window.
          </p>
          {wa?.cumulative?.length ? (
            <>
              <ResponsiveContainer width="100%" height={240}>
                <LineChart data={wa.cumulative} margin={{ top: 8, right: 16, left: -14, bottom: 26 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={GRID} />
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} tickLine={false} axisLine={{ stroke: GRID }}>
                    <Label value="Days since upgrade" offset={-16} position="insideBottom" style={{ fontSize: 11, fill: AXIS }} />
                  </XAxis>
                  <YAxis tick={{ fontSize: 11 }} domain={[0, 100]} unit="%" tickLine={false} axisLine={false} width={52} />
                  <Tooltip
                    content={({ active, payload, label }) => {
                      if (!active || !payload?.length) return null
                      const d = payload[0].payload
                      return (
                        <div style={{ background: '#fff', border: `1px solid ${GRID}`, borderRadius: 6, padding: '9px 12px', fontSize: 12 }}>
                          <div style={{ fontWeight: 600, marginBottom: 4 }}>Day {label}</div>
                          <div><strong>{fmt(d.pct_adopted)}%</strong> have used data</div>
                          <div style={{ color: AXIS }}>{d.customers} of {wa.n} upgraders</div>
                        </div>
                      )
                    }}
                  />
                  <ReferenceLine x={14} stroke={ALERT} strokeDasharray="5 3"
                    label={{ value: 'day 14', position: 'top', fontSize: 10, fill: ALERT }} />
                  <ReferenceLine y={wa.pct_within_30} stroke="#9CA3AF" strokeDasharray="3 3"
                    label={{ value: `ceiling ${wa.pct_within_30}%`, position: 'insideTopRight', fontSize: 10, fill: AXIS }} />
                  <Line type="monotone" dataKey="pct_adopted" name="% adopted" stroke={CAT[0]} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                </LineChart>
              </ResponsiveContainer>
              <p className="chart-note">
                {fmt(wa.pct_within_14)}% are using data by day 14 and the curve only reaches {fmt(wa.pct_within_30)}%
                by day 30 — the remaining {fmt(100 - wa.pct_within_30)}% never start on their own.
              </p>
            </>
          ) : <Empty>No upgraders in the selected range.</Empty>}
        </div>
      </div>

      {/* Before vs after window */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-title">Before vs After the Upgrade — per customer-day</div>
        <p style={{ fontSize: 12, color: AXIS, marginBottom: 10 }}>
          Both windows normalised per customer per day, so the different window lengths
          ({fmt(wc?.before?.customer_days, 0)} vs {fmt(wc?.after?.customer_days, 0)} customer-days) don't distort the comparison.
        </p>
        {windowCompareData.length ? (
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={windowCompareData} layout="vertical" margin={{ top: 8, right: 40, left: 40, bottom: 8 }} barGap={2}>
              <CartesianGrid strokeDasharray="3 3" stroke={GRID} horizontal={false} />
              <XAxis type="number" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
              <YAxis type="category" dataKey="metric" tick={{ fontSize: 11 }} width={140} tickLine={false} axisLine={false} />
              <Tooltip cursor={{ fill: 'rgba(0,0,0,0.035)' }} content={<Tip dec={2} />} />
              <Legend verticalAlign="top" height={30} iconType="square" iconSize={9} wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="Before" fill={WINDOW_COLORS.before} radius={[0, 3, 3, 0]} maxBarSize={14}>
                <LabelList dataKey="Before" position="right" formatter={v => fmt(v)} style={{ fontSize: 10, fill: AXIS }} />
              </Bar>
              <Bar dataKey="After" fill={WINDOW_COLORS.after} radius={[0, 3, 3, 0]} maxBarSize={14}>
                <LabelList dataKey="After" position="right" formatter={v => fmt(v)} style={{ fontSize: 10, fill: AXIS }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        ) : <Empty>No before/after rows for the cohort in this range.</Empty>}
        <p className="chart-note">
          Mixed units on one axis by design — the point is the before→after direction per row, not
          cross-row comparison. Values are direct-labelled so no reading off the scale is required.
        </p>
      </div>

      {/* ══════════════ UPGRADE COHORT ══════════════ */}
      <div className="section-heading" style={{ marginTop: 8 }}>
        Upgrade Cohort Analysis
        <span className="section-sub">{cohort?.cohort_size ?? '—'} FeaturePhone/Basic→Smartphone upgraders in window</span>
      </div>

      {/* 4 — Adoption segments with month cards */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-title">Adoption Segments</div>
        <p style={{ fontSize: 12, color: AXIS, marginBottom: 12 }}>
          Where upgraders landed on post-upgrade data usage. Pick a month to see only the customers
          who upgraded then — the number on each card is that month's upgrader count.
        </p>

        <MonthCards
          months={segMonths.map(m => ({ month: m.month, label: m.label, value: m.count }))}
          value={segMonth}
          onChange={setSegMonth}
          allLabel="All months"
          allValue={cohort?.cohort_size}
        />

        {segTotal > 0 ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 32, flexWrap: 'wrap', marginTop: 4 }}>
            <ResponsiveContainer width={210} height={210}>
              <PieChart>
                <Pie
                  data={activeSegments}
                  dataKey="count"
                  nameKey="segment"
                  cx="50%" cy="50%"
                  innerRadius={58} outerRadius={92}
                  paddingAngle={2}
                  stroke="#fff"
                  strokeWidth={2}
                  isAnimationActive={false}
                >
                  {activeSegments.map(s => (
                    <Cell key={s.segment} fill={SEGMENT_COLORS[s.segment] ?? CAT[0]} />
                  ))}
                </Pie>
                <Tooltip content={<Tip dec={0} />} />
              </PieChart>
            </ResponsiveContainer>

            <div style={{ flex: '1 1 260px', minWidth: 240 }}>
              <div style={{ fontSize: 12, color: AXIS, marginBottom: 10 }}>
                <strong style={{ color: '#1A1A1A' }}>{segTotal}</strong> upgraders · {segLabel}
              </div>
              {SEGMENT_ORDER.filter(name => activeSegments.some(s => s.segment === name)).map(name => {
                const s = activeSegments.find(x => x.segment === name)
                return (
                  <div key={name} style={{ marginBottom: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                      <span className="swatch" style={{ background: SEGMENT_COLORS[name], marginRight: 0 }} />
                      <span style={{ flex: 1 }}>{name}</span>
                      <strong>{s.count}</strong>
                      <span style={{ color: AXIS, fontSize: 12, width: 46, textAlign: 'right' }}>{s.pct}%</span>
                    </div>
                    <div style={{ height: 4, background: '#F3F4F6', borderRadius: 2, marginTop: 4, overflow: 'hidden' }}>
                      <div style={{ width: `${s.pct}%`, height: '100%', background: SEGMENT_COLORS[name] }} />
                    </div>
                  </div>
                )
              })}
              <p className="chart-note" style={{ marginTop: 12 }}>
                Non-data user &lt; 2 MB/day · Low adopter 2–30 MB/day · High adopter ≥ 30 MB/day,
                measured after the upgrade.
              </p>
            </div>
          </div>
        ) : (
          <Empty>No upgraders {segMonth ? `in ${segLabel}` : 'in the selected range'}.</Empty>
        )}
      </div>

      <div className="chart-grid chart-grid-2" style={{ marginBottom: 20 }}>
        {/* Before/After scatter */}
        <div className="card">
          <div className="card-title">Before vs After Data Usage</div>
          <p style={{ fontSize: 12, color: AXIS, marginBottom: 8 }}>
            MB/day · each dot is one customer · dots above the dashed line grew.
          </p>
          {cohort?.scatter_data?.length ? (
            <ResponsiveContainer width="100%" height={230}>
              <ScatterChart margin={{ top: 8, right: 20, left: -6, bottom: 24 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={GRID} />
                <XAxis dataKey="before" name="Before" type="number" tick={{ fontSize: 10 }} tickLine={false} axisLine={{ stroke: GRID }}>
                  <Label value="Before (MB/day)" offset={-14} position="insideBottom" style={{ fontSize: 11, fill: AXIS }} />
                </XAxis>
                <YAxis dataKey="after" name="After" type="number" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} width={50}
                  label={{ value: 'After', angle: -90, position: 'insideLeft', offset: 16, style: { fontSize: 11, fill: AXIS } }} />
                <Tooltip cursor={{ strokeDasharray: '3 3' }} content={({ active, payload }) => {
                  if (!active || !payload?.length) return null
                  const d = payload[0]?.payload
                  const delta = (d?.after ?? 0) - (d?.before ?? 0)
                  return (
                    <div style={{ background: '#fff', border: `1px solid ${GRID}`, borderRadius: 6, padding: '9px 12px', fontSize: 12 }}>
                      <div>Before: <strong>{fmt(d?.before)} MB</strong></div>
                      <div>After: <strong>{fmt(d?.after)} MB</strong></div>
                      <div style={{ color: delta >= 0 ? CAT[2] : ALERT }}>
                        {delta >= 0 ? '+' : ''}{fmt(delta)} MB/day
                      </div>
                    </div>
                  )
                }} />
                <ReferenceLine segment={[{ x: 0, y: 0 }, { x: scatterMax, y: scatterMax }]} stroke="#9CA3AF" strokeDasharray="4 4" />
                <Scatter data={cohort.scatter_data} fill={CAT[0]} fillOpacity={0.75} stroke="#fff" strokeWidth={1} r={5} />
              </ScatterChart>
            </ResponsiveContainer>
          ) : <Empty>No cohort members in the selected range.</Empty>}
        </div>

        {/* Usage distribution */}
        <div className="card">
          <div className="card-title">Usage Distribution — Before vs After</div>
          <p style={{ fontSize: 12, color: AXIS, marginBottom: 8 }}>
            How many upgraders sit in each MB/day band, before and after the upgrade.
          </p>
          {usageDist.length ? (
            <ResponsiveContainer width="100%" height={230}>
              <BarChart data={usageDist} margin={{ top: 8, right: 12, left: -18, bottom: 44 }} barGap={2}>
                <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
                <XAxis dataKey="bin" tick={{ fontSize: 9 }} angle={-35} textAnchor="end" interval={0} tickLine={false} axisLine={{ stroke: GRID }} />
                <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip cursor={{ fill: 'rgba(0,0,0,0.035)' }} content={<Tip dec={0} />} />
                <Legend verticalAlign="top" height={26} iconType="square" iconSize={9} wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Before" fill={WINDOW_COLORS.before} radius={[3, 3, 0, 0]} maxBarSize={22} />
                <Bar dataKey="After" fill={WINDOW_COLORS.after} radius={[3, 3, 0, 0]} maxBarSize={22} />
              </BarChart>
            </ResponsiveContainer>
          ) : <Empty>No cohort members in the selected range.</Empty>}
          <p className="chart-note">
            Bands are quantile-based over both series combined, so each band holds a similar slice of the
            cohort — post-upgrade usage is too skewed for equal-width bins to say anything.
          </p>
        </div>
      </div>

      {/* Trajectory */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-title">Average Daily Data Usage Around Upgrade Day</div>
        <p style={{ fontSize: 12, color: AXIS, marginBottom: 8 }}>
          Mean MB/day across the {cohort?.cohort_size ?? '—'} cohort members in this window · red line = average upgrade date.
        </p>
        {cohort?.trajectory?.length ? (
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={cohort.trajectory} margin={{ top: 8, right: 20, left: -8, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={GRID} />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} angle={-35} textAnchor="end" interval={6} height={70} tickLine={false} axisLine={{ stroke: GRID }} />
              <YAxis tick={{ fontSize: 11 }} unit=" MB" tickLine={false} axisLine={false} width={64} />
              <Tooltip content={<Tip unit=" MB/day" />} />
              <ReferenceLine x={cohort?.trajectory_upgrade_date} stroke={ALERT} strokeDasharray="5 3" strokeWidth={2}
                label={{ value: 'Avg upgrade', position: 'top', fontSize: 10, fill: ALERT }} />
              <Line type="monotone" dataKey="mean_mb" name="Avg MB/day"
                stroke={CAT[0]} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
            </LineChart>
          </ResponsiveContainer>
        ) : <Empty>No usage for cohort members in the selected range.</Empty>}
      </div>

      {/* Adopter traits */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-title">Low vs High Adopter Traits — before the upgrade</div>
        <p style={{ fontSize: 12, color: AXIS, marginBottom: 8 }}>
          What separated the two groups <em>before</em> they upgraded — the levers a pre-upgrade model can use.
        </p>
        {cohort?.adopter_traits ? (() => {
          const traits = [
            { key: 'voice_traffic_before', label: 'Voice mins/day' },
            { key: 'voice_share_before', label: 'Voice rev share (%)', scale: 100 },
            { key: 'recharge_count_before', label: 'Recharges before' },
            { key: 'data_before_upgrade', label: 'Data MB/day before' },
          ]
          const data = traits.map(t => ({
            trait: t.label,
            Low: Number(((cohort.adopter_traits.low[t.key] ?? 0) * (t.scale ?? 1)).toFixed(1)),
            High: Number(((cohort.adopter_traits.high[t.key] ?? 0) * (t.scale ?? 1)).toFixed(1)),
          }))
          return (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={data} layout="vertical" margin={{ top: 8, right: 46, left: 46, bottom: 8 }} barGap={2}>
                <CartesianGrid strokeDasharray="3 3" stroke={GRID} horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="trait" tick={{ fontSize: 11 }} width={150} tickLine={false} axisLine={false} />
                <Tooltip cursor={{ fill: 'rgba(0,0,0,0.035)' }} content={<Tip />} />
                <Legend verticalAlign="top" height={30} iconType="square" iconSize={9} wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Low" name="Low adopter" fill={SEGMENT_COLORS['Low adopter']} radius={[0, 3, 3, 0]} maxBarSize={16}>
                  <LabelList dataKey="Low" position="right" style={{ fontSize: 10, fill: AXIS }} />
                </Bar>
                <Bar dataKey="High" name="High adopter" fill={SEGMENT_COLORS['High adopter']} radius={[0, 3, 3, 0]} maxBarSize={16}>
                  <LabelList dataKey="High" position="right" style={{ fontSize: 10, fill: AXIS }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )
        })() : <Empty>Not enough cohort members in the selected range.</Empty>}
      </div>

      {/* Narrative */}
      <div className="narrative-panel">
        <h3>What This Means for the Campaign</h3>
        <p>
          <strong>The device base is turning over steadily.</strong> {fmt(cohort?.total_device_moves, 0)} customers
          moved from a feature or basic handset to a smartphone in this window
          {cohort?.peak_move_month ? <>, peaking in {cohort.peak_move_month}</>: null}. Each of those is a fresh
          data prospect the month it happens — the monthly movement chart is the campaign's intake queue.
        </p>
        <p>
          <strong>The outreach window is short.</strong> {fmt(wa?.pct_same_day)}% of new smartphone users touch data
          on day one and {fmt(wa?.pct_within_14)}% within two weeks, but the curve is essentially flat after that:
          only {fmt(wa?.pct_within_30)}% have started by day 30. Customers not converted inside the first fortnight
          mostly never convert on their own.
        </p>
        <p>
          <strong>A fifth of upgraders never start at all.</strong> {fmt(wa?.never, 0)} of {fmt(wa?.n, 0)} upgraders
          record no data use after the upgrade. A direct pack offer lands poorly for this group; internet
          education plus a free trial converts better than a discount.
        </p>
        <p>
          <strong>Data is the growth line, not the base.</strong> Data is {rev ? `${rev.data_share_pct}%` : '—'} of
          revenue in this window while voice is {rev ? `${rev.voice_share_pct}%` : '—'}, and only
          {' '}{fmt(cohort?.active_data_user_pct)}% of active customers used data at all. The monthly view shows where
          that share is moving.
        </p>
        <p style={{ fontSize: 11, color: AXIS, marginTop: 12 }}>
          Cohort: {cohort?.cohort_size ?? '—'} upgraders · LOO AUC ~0.62 · Interpret model scores as directional ranking, not probability estimates.
        </p>
      </div>
    </div>
  )
}
