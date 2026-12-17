import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'

/**
 * Filters live in the URL (?building=4&tab=overdue), so dashboard drill-down links
 * open the page already filtered, and refresh / back keep the view.
 */
export function useUrlParams() {
  const [params, setParams] = useSearchParams()
  const get = useCallback((key: string, fallback = '') => params.get(key) ?? fallback, [params])
  const set = useCallback((patch: Record<string, string | number | null | undefined>, resetPage = true) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev)
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === undefined || v === '') next.delete(k)
        else next.set(k, String(v))
      }
      if (resetPage && !('page' in patch)) next.delete('page')
      return next
    }, { replace: true })
  }, [setParams])
  return { get, set, page: Number(params.get('page') ?? 1) }
}
