export default function ScoreBar({ value }) {
  const pct = value != null ? Math.round(value * 100) : 0
  const color = pct >= 70 ? '#16A34A' : pct >= 50 ? '#FFCB05' : '#EF4444'
  return (
    <div className="score-bar-wrap">
      <div className="score-bar-bg">
        <div className="score-bar-fill" style={{ width: `${pct}%`, background: color }} />
      </div>
      <span className="score-text">{pct}%</span>
    </div>
  )
}
