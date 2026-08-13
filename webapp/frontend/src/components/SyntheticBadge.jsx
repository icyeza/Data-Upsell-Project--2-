import { AlertTriangle } from 'lucide-react'

export default function SyntheticBadge() {
  return (
    <span className="synthetic-badge" title="This number is derived from synthetically generated data and illustrates the method only">
      <AlertTriangle size={12} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 3 }} />
      Synthetic data
    </span>
  )
}
