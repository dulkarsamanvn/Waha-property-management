import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react'

import { AUTH_EXPIRED_EVENT, api, ensureCsrf } from '@/lib/api'
import type { User } from '@/lib/types'

interface AuthState {
  user: User | null
  isLoading: boolean
  isOwner: boolean
  login: (email: string, password: string) => Promise<User>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)
const ME_KEY = ['me']

/** Drop every cached query except `me` (clearing everything would also delete an in-flight `me` query and leave the app spinning). */
function resetSession(qc: ReturnType<typeof useQueryClient>, user: User | null) {
  qc.removeQueries({ predicate: (q) => q.queryKey[0] !== ME_KEY[0] })
  qc.setQueryData(ME_KEY, user)
}

/**
 * The session lives in httpOnly cookies, so the browser can't "see" a token.
 * Instead we ask the API who we are (GET /me/). 401 → not signed in.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()

  const me = useQuery<User | null>({
    queryKey: ME_KEY,
    queryFn: async () => {
      await ensureCsrf()
      try {
        return (await api.get<User>('/me/')).data
      } catch {
        return null
      }
    },
    staleTime: Infinity,
    retry: false,
  })

  const login = useCallback(async (email: string, password: string) => {
    const { data } = await api.post<{ user: User }>('/auth/login/', { email, password })
    resetSession(qc, data.user)
    return data.user
  }, [qc])

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout/')
    } finally {
      resetSession(qc, null)
    }
  }, [qc])

  useEffect(() => {
    // refresh token expired or revoked → back to the login page
    const onExpired = () => resetSession(qc, null)
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired)
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired)
  }, [qc])

  const value = useMemo<AuthState>(() => {
    const user = me.data ?? null
    return { user, isLoading: me.isLoading, isOwner: user?.role === 'OWNER', login, logout }
  }, [me.data, me.isLoading, login, logout])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
