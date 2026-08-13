const BASE = '/api'

async function get(path) {
  const res = await fetch(`${BASE}${path}`)
  if (!res.ok) throw new Error(`API error ${res.status}: ${path}`)
  return res.json()
}

async function post(path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.detail || `API error ${res.status}`)
  }
  return res.json()
}

export const api = {
  realOverview: () => get('/overview/real'),
  cohortOverview: (qs = '') => get(`/overview/cohort${qs}`),
  customers: (params = {}) => {
    const q = new URLSearchParams(params).toString()
    return get(`/customers${q ? '?' + q : ''}`)
  },
  autocomplete: (q) => get(`/customers/autocomplete?q=${encodeURIComponent(q)}`),
  customer: (id, qs = '') => get(`/customers/${encodeURIComponent(id)}${qs}`),
  featureImportance: () => get('/model/feature-importance'),
  modelMetrics: () => get('/model/metrics'),
  featureRanges: () => get('/model/feature-ranges'),
  predict: (body) => post('/model/predict', body),
  targets: (params = {}) => {
    const q = new URLSearchParams(params).toString()
    return get(`/targets${q ? '?' + q : ''}`)
  },
  batchLookup: async (file) => {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch(`${BASE}/customers/batch`, { method: 'POST', body: form })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.detail || `API error ${res.status}`)
    }
    return res.json()
  },
}
