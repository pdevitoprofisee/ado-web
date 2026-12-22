import { useCallback, useState } from 'react'

/** A choice of on or off that survives a reload. */
export function useRememberedFlag(key: string, fallback: boolean): readonly [boolean, (next: boolean) => void] {
  const [value, setValue] = useState(() => {
    try {
      const saved = localStorage.getItem(key)
      return saved === null ? fallback : saved === 'true'
    } catch {
      return fallback
    }
  })

  const choose = useCallback(
    (next: boolean) => {
      setValue(next)
      try {
        localStorage.setItem(key, String(next))
      } catch {
        // A browser that cannot save still honors the choice until a reload.
      }
    },
    [key],
  )

  return [value, choose]
}
