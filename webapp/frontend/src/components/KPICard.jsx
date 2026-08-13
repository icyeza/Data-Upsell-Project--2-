export default function KPICard({ label, value, sub, accent }) {
  return (
    <div className="kpi-card" style={accent ? { borderLeftColor: accent } : {}}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  )
}
