import { useEffect, useLayoutEffect, useState } from 'react'
import Moon from 'lucide-react/icons/moon'
import Sun from 'lucide-react/icons/sun'

type Theme = 'light' | 'dark'
const key = 'lichessdb.theme'
const preference = '(prefers-color-scheme: dark)'

function savedTheme(): Theme | null {
  try {
    const saved = window.localStorage.getItem(key)
    if (saved === 'dark' || saved === 'light') return saved
  } catch {
    // Storage may be unavailable in a private browser context.
  }
  return null
}

export function ThemeToggle() {
  const [override, setOverride] = useState(savedTheme)
  const [systemDark, setSystemDark] = useState(() => window.matchMedia(preference).matches)
  const theme = override ?? (systemDark ? 'dark' : 'light')
  const next = theme === 'dark' ? 'light' : 'dark'
  const label = `Switch to ${next} mode`

  useEffect(() => {
    const media = window.matchMedia(preference)
    const update = () => setSystemDark(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content',
      window.getComputedStyle(root).getPropertyValue('--canvas').trim())
  }, [theme])

  function toggle() {
    setOverride(next)
    try {
      window.localStorage.setItem(key, next)
    } catch {
      // Keep the selection for the current page when storage is unavailable.
    }
  }

  return <button type="button" className="control theme-toggle" aria-label={label} title={label} onClick={toggle}>
    {next === 'dark' ? <Moon aria-hidden="true" /> : <Sun aria-hidden="true" />}
  </button>
}
