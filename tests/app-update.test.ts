// @vitest-environment jsdom
/** Nouvelle version : cherchée au retour dans l'application, rechargée quand elle a pris la main. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CHECK_EVERY_MS, reloadOnTakeover, watchForUpdates } from '../src/ui/app-update'

const back = (state: DocumentVisibilityState = 'visible') => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  Reflect.deleteProperty(navigator, 'serviceWorker')
})

it('cherche une nouvelle version au retour dans l’application, pas en la quittant ni en rafale', () => {
  const update = vi.fn().mockRejectedValue(new Error('hors ligne'))
  const stop = watchForUpdates({ update })
  back()
  expect(update).not.toHaveBeenCalled()
  vi.advanceTimersByTime(CHECK_EVERY_MS)
  back('hidden')
  expect(update).not.toHaveBeenCalled()
  back()
  back()
  expect(update).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(CHECK_EVERY_MS)
  window.dispatchEvent(new Event('online'))
  expect(update).toHaveBeenCalledTimes(2)
  stop()
  vi.advanceTimersByTime(CHECK_EVERY_MS)
  back()
  expect(update).toHaveBeenCalledTimes(2)
})

it('recharge une seule fois, dès que la nouvelle version a pris la main', () => {
  const serviceWorker = new EventTarget()
  Object.defineProperty(navigator, 'serviceWorker', { value: serviceWorker, configurable: true })
  const reload = vi.fn()
  reloadOnTakeover(reload)
  vi.advanceTimersByTime(2000)
  expect(reload).not.toHaveBeenCalled()
  serviceWorker.dispatchEvent(new Event('controllerchange'))
  expect(reload).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(10_000)
  expect(reload).toHaveBeenCalledTimes(1)
})

it('recharge quand même si rien ne le signale', () => {
  const reload = vi.fn()
  reloadOnTakeover(reload)
  vi.advanceTimersByTime(10_000)
  expect(reload).toHaveBeenCalledTimes(1)
})
