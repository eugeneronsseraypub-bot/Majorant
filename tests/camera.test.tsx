// @vitest-environment jsdom
/** Petite fenêtre caméra. La vraie caméra et la netteté ne se jugent que sur un téléphone : elles sont simulées ici. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteAllData } from '../src/backup/backup-service'
import { canUseCamera, openCamera } from '../src/camera/camera'
import { relayDb } from '../src/data/relay-db'
import { connectRelay } from '../src/relay/relay-service'
import { App } from '../src/ui/App'

vi.mock('../src/documents/photo-pages', async (original) => ({
  ...(await original<object>()),
  lightenPhoto: async (photo: Blob) => new File([photo], 'nette.jpg', { type: 'image/jpeg' }),
}))
vi.mock('../src/relay/photo', () => ({ preparePhoto: async (file: File) => btoa(file.name) }))

class Track extends EventTarget {
  stopped = false
  stop() { this.stopped = true }
}
let tracks: Track[]
let ask: ReturnType<typeof vi.fn>
const refuse = (name: string) => ask.mockRejectedValueOnce(Object.assign(new Error('non'), { name }))
const phone = (coarse: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: coarse, addEventListener: () => undefined, removeEventListener: () => undefined }))

beforeEach(() => {
  tracks = []
  ask = vi.fn(async () => {
    const track = new Track()
    tracks.push(track)
    return { getVideoTracks: () => [track], getTracks: () => [track] }
  })
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: ask }, configurable: true })
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: () => undefined } as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['image de la vidéo'])))
  phone(true)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  Reflect.deleteProperty(navigator, 'mediaDevices')
})

describe('prise de vue', () => {
  const view = Object.assign(document.createElement('video'), {})
  Object.defineProperties(view, { videoWidth: { value: 1440 }, videoHeight: { value: 1920 } })
  const withCapture = (takePhoto: (settings?: object) => Promise<Blob>) =>
    vi.stubGlobal('ImageCapture', class { getPhotoCapabilities = async () => ({ imageWidth: { max: 4032 }, imageHeight: { max: 3024 } }); takePhoto = takePhoto })

  it('demande une vraie photo, à la plus grande taille', async () => {
    const takePhoto = vi.fn(async () => new Blob(['photo']))
    withCapture(takePhoto)
    const camera = await openCamera()
    expect(ask.mock.calls[0]![0]).toMatchObject({ audio: false, video: { facingMode: { ideal: 'environment' } } })
    expect((await camera.shoot(view)).name).toBe('nette.jpg')
    expect(takePhoto).toHaveBeenCalledWith({ imageWidth: 4032, imageHeight: 3024 })
    camera.close()
    expect(tracks[0]!.stopped).toBe(true)
  })
  it('se rabat sur l’image de la vidéo si la photo échoue ou n’existe pas', async () => {
    const camera = await openCamera()
    expect((await camera.shoot(view)).name).toBe('photo.jpg')
    withCapture(async () => { throw new Error('non') })
    expect(await (await camera.shoot(view)).text()).toBe('image de la vidéo')
  })
  it('explique un refus, et laisse l’ordinateur choisir un fichier', async () => {
    refuse('NotAllowedError')
    await expect(openCamera()).rejects.toThrow('Autoriser')
    refuse('NotFoundError')
    await expect(openCamera()).rejects.toThrow('Aucune caméra')
    phone(false)
    expect(canUseCamera()).toBe(false)
  })
})

describe('petite fenêtre', () => {
  const user = userEvent.setup({ applyAccept: false })
  const photo = (name: string) => new File(['x'], name, { type: 'image/jpeg' })
  const panel = async () => within(await screen.findByRole('dialog', { name: 'Appareil photo' }))
  const start = () => act(async () => { fireEvent.playing(await screen.findByLabelText('Caméra en direct')) })
  beforeEach(async () => {
    await deleteAllData()
    await relayDb.link.clear()
    await relayDb.messages.clear()
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:essai', revokeObjectURL: () => undefined }))
    vi.stubGlobal('fetch', async (url: string) => Response.json(url.endsWith('/appairage') ? { appareil: 'd1' } : { actions: [], reponses: [] }))
  })
  const openChat = async () => {
    await connectRelay('https://relais.test#bon', 'iPhone')
    window.location.hash = '#/jarvis'
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Ajouter une photo' }))
    return panel()
  }

  it('prend plusieurs pages sans quitter la conversation, puis éteint la caméra', async () => {
    const camera = await openChat()
    const shutter = camera.getByRole<HTMLButtonElement>('button', { name: 'Prendre la photo' })
    expect(shutter.disabled).toBe(true)
    await waitFor(() => expect(tracks).toHaveLength(1))
    await start()
    Object.defineProperties(HTMLVideoElement.prototype, { videoWidth: { value: 1440, configurable: true }, videoHeight: { value: 1920, configurable: true } })
    await user.click(shutter)
    expect(await camera.findByText('1 ajoutée')).toBeTruthy()
    await waitFor(() => expect(shutter.disabled).toBe(false))
    await user.click(shutter)
    expect(await camera.findByText('2 ajoutées')).toBeTruthy()
    expect(tracks[0]!.stopped).toBe(false)
    await user.click(camera.getByRole('button', { name: 'Terminé' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(tracks[0]!.stopped).toBe(true)
    expect(screen.getAllByAltText(/à envoyer$/)).toHaveLength(2)
  })

  it('demande la caméra pendant l’appui : l’iPhone garde alors son accord plus longtemps', async () => {
    await connectRelay('https://relais.test#bon', 'iPhone')
    window.location.hash = '#/jarvis'
    render(<StrictMode><App /></StrictMode>)
    const button = await screen.findByRole('button', { name: 'Ajouter une photo' })
    let during = 0
    const count = () => { during = ask.mock.calls.length }
    window.addEventListener('click', count, { once: true })
    fireEvent.click(button)
    expect(during).toBe(1)
    await panel()
    await start()
    // Une seule demande, et la caméra reste allumée.
    expect(ask).toHaveBeenCalledTimes(1)
    expect(tracks.map((t) => t.stopped)).toEqual([false])
  })

  it('se rallume seule après une courte absence, et attend un appui après une longue', async () => {
    const camera = await openChat()
    await waitFor(() => expect(tracks).toHaveLength(1))
    let now = Date.now()
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const screenIs = (state: 'hidden' | 'visible') => act(async () => {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await screenIs('hidden')
    expect(tracks[0]!.stopped).toBe(true)
    now += 20_000
    await screenIs('visible')
    expect(ask).toHaveBeenCalledTimes(2)
    await screenIs('hidden')
    now += 5 * 60_000
    await screenIs('visible')
    expect(ask).toHaveBeenCalledTimes(2)
    expect(tracks[1]!.stopped).toBe(true)
    await user.click(camera.getByRole('button', { name: 'Relancer la caméra' }))
    await waitFor(() => expect(tracks).toHaveLength(3))
    expect(tracks[2]!.stopped).toBe(false)
  })

  it('propose de relancer une caméra perdue, avec une vue neuve', async () => {
    const camera = await openChat()
    await waitFor(() => expect(tracks).toHaveLength(1))
    await start()
    const first = screen.getByLabelText('Caméra en direct')
    act(() => { tracks[0]!.dispatchEvent(new Event('ended')) })
    expect(camera.getByRole('alert').textContent).toContain('arrêtée')
    expect(tracks[0]!.stopped).toBe(true)
    await user.click(camera.getByRole('button', { name: 'Relancer la caméra' }))
    await waitFor(() => expect(tracks).toHaveLength(2))
    expect(screen.getByLabelText('Caméra en direct')).not.toBe(first)
    expect(camera.queryByRole('alert')).toBeNull()
  })

  it('laisse la place aux photos de l’iPhone, et revient si rien n’est choisi', async () => {
    const camera = await openChat()
    await waitFor(() => expect(tracks).toHaveLength(1))
    const files = camera.getByLabelText<HTMLInputElement>('Choisir dans mes photos')
    fireEvent.click(files)
    await waitFor(() => expect(tracks[0]!.stopped).toBe(true))
    act(() => { files.dispatchEvent(new Event('cancel', { bubbles: true })) })
    await waitFor(() => expect(tracks).toHaveLength(2))
    expect(screen.getByRole('dialog', { name: 'Appareil photo' })).toBeTruthy()
    await user.upload(files, photo('copie.jpg'))
    expect(await screen.findByAltText('Photo 1 à envoyer')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('dit quoi faire quand la caméra est refusée', async () => {
    refuse('NotAllowedError')
    const camera = await openChat()
    expect((await camera.findByRole('alert')).textContent).toContain('touche « Autoriser »')
    expect(camera.getByLabelText<HTMLInputElement>('Choisir dans mes photos').disabled).toBe(false)
  })

  it('garde le cours en photos ouvert quand le choix d’un fichier est abandonné', async () => {
    phone(false)
    window.location.hash = '#/documents'
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /photos/i }))
    const files = await screen.findByLabelText('Ajouter des photos')
    act(() => { files.dispatchEvent(new Event('cancel', { bubbles: true })) })
    expect(screen.getByRole('dialog', { name: 'Cours en photos' })).toBeTruthy()
  })
})
