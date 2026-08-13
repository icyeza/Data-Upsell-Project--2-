export default function SegPill({ segment }) {
  const cls =
    segment === 'High adopter' ? 'high' :
    segment === 'Low adopter' ? 'low' :
    'non-data'
  return <span className={`seg-pill ${cls}`}>{segment || '—'}</span>
}
