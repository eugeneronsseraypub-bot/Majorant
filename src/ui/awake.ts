import { useEffect, useRef } from 'react'

/** Garde l'écran allumé, là où le téléphone le permet. Renvoie si l'accord a été donné. */
export function useScreenAwake(active: boolean) {
  const granted = useRef(false)
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let stopped = false
    const ask = () => {
      if (document.visibilityState !== 'visible') return
      navigator.wakeLock.request('screen').then((sentinel) => {
        granted.current = true
        if (stopped) void sentinel.release()
        else lock = sentinel
      }, () => undefined)
    }
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', ask)
      void lock?.release().catch(() => undefined)
    }
  }, [active])
  return granted
}
