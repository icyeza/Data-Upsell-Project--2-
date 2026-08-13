/**
 * MonthCards — a row of clickable month tiles used to slice a chart by month.
 *
 * Each tile carries its own headline number so the row doubles as a sparkline
 * of the metric: you can see where the volume is before you click.
 */
export default function MonthCards({ months = [], value, onChange, allLabel = 'All months', allValue = null, allSub = '' }) {
  if (!months.length) return null

  const max = Math.max(1, ...months.map(m => m.value ?? 0))

  const Tile = ({ active, label, val, sub, onClick, disabled }) => (
    <button
      type="button"
      className={`month-card${active ? ' active' : ''}`}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
    >
      <span className="month-card-label">{label}</span>
      <span className="month-card-value">{val}</span>
      {sub ? <span className="month-card-sub">{sub}</span> : null}
    </button>
  )

  return (
    <div className="month-cards" role="group" aria-label="Filter by month">
      <Tile
        active={value == null}
        label={allLabel}
        val={allValue ?? months.reduce((s, m) => s + (m.value ?? 0), 0)}
        sub={allSub}
        onClick={() => onChange(null)}
      />
      {months.map(m => (
        <button
          key={m.month}
          type="button"
          className={`month-card${value === m.month ? ' active' : ''}${(m.value ?? 0) === 0 ? ' empty' : ''}`}
          onClick={() => onChange(m.month)}
          disabled={(m.value ?? 0) === 0}
          aria-pressed={value === m.month}
        >
          <span className="month-card-label">{m.label}</span>
          <span className="month-card-value">{m.value ?? 0}</span>
          {m.sub ? <span className="month-card-sub">{m.sub}</span> : null}
          <span className="month-card-bar" aria-hidden="true">
            <span style={{ width: `${(100 * (m.value ?? 0)) / max}%` }} />
          </span>
        </button>
      ))}
    </div>
  )
}
