import { useEffect } from 'react'

export function useUnloadWarning(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [enabled])
}
