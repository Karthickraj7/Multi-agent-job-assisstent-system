import { useCallback, useEffect, useRef, useState } from 'react'
import { api, errorMessage } from '@/api/client'

export function useApi<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(Boolean(path))
  const [error, setError] = useState<string | null>(null)
  const mounted = useRef(true)
  const depKey = JSON.stringify(deps)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const load = useCallback(async () => {
    if (!path) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const payload = await api.get<T>(path)
      if (mounted.current) setData(payload)
    } catch (err) {
      if (mounted.current) setError(errorMessage(err))
    } finally {
      if (mounted.current) setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, depKey])

  useEffect(() => {
    void load()
  }, [load])

  return { data, loading, error, refetch: load, setData }
}

export function useMutation<TArgs extends unknown[], TResult>(fn: (...args: TArgs) => Promise<TResult>) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = useCallback(
    async (...args: TArgs) => {
      setLoading(true)
      setError(null)
      try {
        return await fn(...args)
      } catch (err) {
        setError(errorMessage(err))
        throw err
      } finally {
        setLoading(false)
      }
    },
    [fn],
  )
  return { run, loading, error, setError }
}
