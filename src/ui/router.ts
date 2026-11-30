import { useEffect, useState } from 'react'

// Hash routing: works when the built file is opened straight from disk (file://), no server needed.
const read = () => (location.hash.replace(/^#/, '') || '/dashboard')

export function useRoute(): string {
  const [route, setRoute] = useState(read())
  useEffect(() => {
    const h = () => setRoute(read())
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])
  return route
}
export const go = (path: string) => { location.hash = path }
