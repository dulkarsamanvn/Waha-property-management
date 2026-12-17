import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { api, errorMessage } from './api'

type Params = Record<string, string | number | boolean | null | undefined>

function clean(params?: Params) {
  if (!params) return undefined
  return Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined))
}

/** GET with caching. The query key is the URL + params, so changing a filter refetches. */
export function useGet<T>(url: string | null, params?: Params, options: { enabled?: boolean } = {}) {
  const cleaned = clean(params)
  return useQuery<T>({
    queryKey: [url, cleaned],
    queryFn: async () => (await api.get<T>(url as string, { params: cleaned })).data,
    enabled: url !== null && options.enabled !== false,
    placeholderData: keepPreviousData, // keep the old page visible while the next one loads
  })
}

/**
 * POST/PATCH helper. After any successful write, every cached query is refetched,
 * so the dashboard, building stats and lists always match the database.
 */
export function useWrite<TBody, TResult = unknown>(
  method: 'post' | 'patch',
  url: string | ((body: TBody) => string),
  { success, onSuccess }: { success?: string | ((r: TResult) => string); onSuccess?: (r: TResult) => void } = {},
) {
  const qc = useQueryClient()
  return useMutation<TResult, unknown, TBody>({
    mutationFn: async (body) => {
      const path = typeof url === 'function' ? url(body) : url
      return (await api[method]<TResult>(path, body)).data
    },
    onSuccess: async (result) => {
      await qc.invalidateQueries()
      if (success) toast.success(typeof success === 'function' ? success(result) : success)
      onSuccess?.(result)
    },
    onError: (err) => {
      // field errors are shown next to inputs by the form; still give a summary toast
      toast.error(errorMessage(err))
    },
  })
}
