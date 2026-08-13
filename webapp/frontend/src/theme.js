/**
 * theme.js — chart colour tokens.
 *
 * MTN yellow stays the *brand* colour (header, KPI accents, section rules, the
 * active-month highlight) but it is not used for data marks: at 1.5:1 against a
 * white card it is effectively invisible as a bar or line.
 *
 * The categorical slots below were validated for colour-blind separation
 * (protan/deutan/tritan, OKLab ΔE) and ≥3:1 contrast on a white surface. They
 * are assigned in fixed order and never cycled — the order IS the safety
 * mechanism, so don't reshuffle them.
 */

export const CAT = [
  '#2563EB', // 1 blue
  '#EA580C', // 2 orange
  '#059669', // 3 green
  '#9333EA', // 4 purple
  '#A16207', // 5 amber-brown
  '#DB2777', // 6 pink
  '#0891B2', // 7 cyan
]

/** Device identity. Keys follow the backend's DEVICE_ORDER. */
export const DEVICE_COLORS = {
  Smartphone:   CAT[0],
  FeaturePhone: CAT[1],
  Basic:        CAT[2],
  Modem:        CAT[3],
  Tablet:       CAT[4],
  Card:         CAT[5],
  M2M:          CAT[6],
}

export const deviceColor = (d, i = 0) => DEVICE_COLORS[d] ?? CAT[i % CAT.length]

/**
 * Adoption segments are ORDINAL (a ladder: none -> low -> high), so they take a
 * single-hue ramp with monotone lightness rather than three identity hues.
 */
export const SEGMENT_COLORS = {
  'Non-data user': '#93C5FD',
  'Low adopter':   '#3B82F6',
  'High adopter':  '#1E40AF',
}
export const SEGMENT_ORDER = ['Non-data user', 'Low adopter', 'High adopter']

/** Revenue streams — three identities, validated all-pairs (used in stacks/donuts). */
export const REVENUE_COLORS = { data: CAT[0], voice: CAT[1], sms: CAT[2] }

/**
 * Before/after upgrade, and any "context vs highlight" pair.
 *
 * The grey is deliberately a neutral, not a categorical slot: it marks the
 * baseline the eye should compare *against* (the past, or the enclosing total)
 * rather than a peer series. It is dark enough to clear 3:1 on white — the
 * lighter greys this replaced were effectively invisible in print.
 */
export const WINDOW_COLORS = { before: '#64748B', after: CAT[0] }
export const CONTEXT = '#64748B'

/** Diverging: device gains vs losses around a zero baseline. */
export const DIVERGING = { positive: CAT[0], negative: CAT[1], neutral: '#9CA3AF' }

export const GRID  = '#E5E7EB'
export const AXIS  = '#6B7280'
export const BRAND = '#FFCB05'
export const ALERT = '#DC2626'
