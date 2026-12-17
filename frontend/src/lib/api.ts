import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios'

/**
 * One axios instance for the whole app.
 * - Same origin (/api, proxied to Django), so the httpOnly JWT cookies are sent automatically.
 * - Django's CSRF token is read from the `csrftoken` cookie and echoed in X-CSRFToken on writes.
 * - A 401 triggers one silent POST /auth/refresh/ (new cookies), then the request is retried.
 */
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? '/api',
  withCredentials: true,
  xsrfCookieName: 'csrftoken',
  xsrfHeaderName: 'X-CSRFToken',
  withXSRFToken: true,
})

export const AUTH_EXPIRED_EVENT = 'waha:auth-expired'

let refreshing: Promise<void> | null = null

function refreshSession() {
  // share one refresh between all requests that failed at the same time
  refreshing ??= api.post('/auth/refresh/').then(() => undefined).finally(() => (refreshing = null))
  return refreshing
}

api.interceptors.response.use(
  (res) => res,
  async (error: AxiosError) => {
    const original = error.config as (InternalAxiosRequestConfig & { _retried?: boolean }) | undefined
    const isAuthCall = original?.url?.startsWith('/auth/')
    if (error.response?.status === 401 && original && !original._retried && !isAuthCall) {
      original._retried = true
      try {
        await refreshSession()
        return api(original)
      } catch {
        window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT))
      }
    }
    return Promise.reject(error)
  },
)

/** Sets the csrftoken cookie. Called once when the app starts. */
export function ensureCsrf() {
  return api.get('/auth/csrf/')
}

// ---------------------------------------------------------------- error helpers
type DrfErrorBody = Record<string, unknown> & { detail?: string }

export function errorStatus(err: unknown): number | undefined {
  return axios.isAxiosError(err) ? err.response?.status : undefined
}

/** Human-readable message from a DRF error response. */
export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (!axios.isAxiosError(err)) return fallback
  if (!err.response) return 'Cannot reach the server. Check your connection.'
  // 502/503/504 come from the dev proxy or hosting edge when the API itself is down
  if ([502, 503, 504].includes(err.response.status)) return 'The server is not responding. Please try again in a moment.'
  if (err.response.status >= 500) return 'Server error. Please try again.'
  const data = err.response.data as DrfErrorBody | undefined
  if (data?.detail) return String(data.detail)
  if (data && typeof data === 'object') {
    const first = Object.entries(data)[0]
    if (first) {
      const [field, value] = first
      const msg = Array.isArray(value) ? value[0] : typeof value === 'object' ? Object.values(value ?? {})[0] : value
      const text = Array.isArray(msg) ? msg[0] : msg
      return field === 'non_field_errors' ? String(text) : `${humanize(field)}: ${String(text)}`
    }
  }
  return fallback
}

/** DRF 400 body → flat { 'tenant.full_name': 'message' } map, for react-hook-form setError. */
export function fieldErrors(err: unknown): Record<string, string> {
  if (!axios.isAxiosError(err) || err.response?.status !== 400) return {}
  const out: Record<string, string> = {}
  const walk = (obj: unknown, prefix: string) => {
    if (Array.isArray(obj)) {
      if (obj.length && typeof obj[0] === 'string') out[prefix] = obj[0]
      return
    }
    if (obj && typeof obj === 'object') {
      for (const [k, v] of Object.entries(obj)) walk(v, prefix ? `${prefix}.${k}` : k)
    } else if (typeof obj === 'string' && prefix) {
      out[prefix] = obj
    }
  }
  walk(err.response.data, '')
  return out
}

function humanize(field: string) {
  return field.replace(/[._]/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
}
