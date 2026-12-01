import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { api, ApiError, errorMessage } from '@/api/client'
import type { AuthResponse, MeResponse, User } from '@/types'

interface AuthContextValue {
  user: User | null
  me: MeResponse | null
  loading: boolean
  login: (email: string, password: string, mfaCode?: string) => Promise<User>
  register: (payload: RegisterPayload) => Promise<User>
  logout: () => Promise<void>
  refresh: () => Promise<void>
}

export interface RegisterPayload {
  email: string
  password: string
  full_name: string
  role: 'candidate' | 'employer'
  company_name?: string
  accept_terms: boolean
}

const AuthContext = createContext<AuthContextValue | null>(null)

const SESSION_HINT = 'jobpilot.session'

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [me, setMe] = useState<MeResponse | null>(null)
  const [loading, setLoading] = useState(true)

  const loadMe = useCallback(async () => {
    const publicPath = ['/', '/login', '/register'].includes(window.location.pathname)
    if (publicPath && !localStorage.getItem(SESSION_HINT)) {
      // Anonymous visitor on a public page: skip the probe so no 401 is logged.
      setMe(null)
      setUser(null)
      setLoading(false)
      return
    }
    try {
      const payload = await api.get<MeResponse>('/auth/me')
      setMe(payload)
      setUser(payload.user)
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) {
        console.warn(errorMessage(error))
      }
      localStorage.removeItem(SESSION_HINT)
      setMe(null)
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadMe()
  }, [loadMe])

  const login = useCallback(async (email: string, password: string, mfaCode?: string) => {
    const payload = await api.post<AuthResponse>('/auth/login', { email, password, mfa_code: mfaCode || null })
    localStorage.setItem(SESSION_HINT, '1')
    setUser(payload.user)
    await loadMe()
    return payload.user
  }, [loadMe])

  const register = useCallback(async (payload: RegisterPayload) => {
    const response = await api.post<AuthResponse>('/auth/register', payload)
    localStorage.setItem(SESSION_HINT, '1')
    setUser(response.user)
    await loadMe()
    return response.user
  }, [loadMe])

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout')
    } finally {
      localStorage.removeItem(SESSION_HINT)
      setUser(null)
      setMe(null)
    }
  }, [])

  const value = useMemo(
    () => ({ user, me, loading, login, register, logout, refresh: loadMe }),
    [user, me, loading, login, register, logout, loadMe],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider')
  return context
}
