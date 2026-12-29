/**
 * Caméra en direct dans la page, pour ne pas quitter Majorant le temps d'une photo.
 * L'image reste sur l'appareil : rien ne part avant l'envoi. La caméra s'éteint avec le panneau.
 */
import { lightenPhoto } from '../documents/photo-pages'

export class CameraError extends Error {}

export interface Camera {
  stream: MediaStream
  track: MediaStreamTrack
  shoot(video: HTMLVideoElement): Promise<File>
  close(): void
}

/** Sur ordinateur, le bouton ouvre les fichiers comme avant : une webcam ne lit pas une copie. */
export const canUseCamera = (): boolean =>
  typeof window !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && Boolean(window.matchMedia?.('(pointer: coarse)').matches)

/** Prise de vue de la page, présente depuis iOS 18.4 : une vraie photo, bien plus nette qu'une image de la vidéo. */
interface PhotoCapture {
  getPhotoCapabilities(): Promise<{ imageWidth?: { max?: number }; imageHeight?: { max?: number } }>
  takePhoto(settings?: { imageWidth: number; imageHeight: number }): Promise<Blob>
}
type PhotoCaptureClass = new (track: MediaStreamTrack) => PhotoCapture

const CAPABILITIES_MS = 1500
const PHOTO_MS = 5000

function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Trop long.')), ms)
  })
  return Promise.race([promise, late]).finally(() => clearTimeout(timer))
}

async function realPhoto(track: MediaStreamTrack): Promise<Blob | null> {
  const Capture = (window as { ImageCapture?: PhotoCaptureClass }).ImageCapture
  if (!Capture) return null
  const capture = new Capture(track)
  const limits = await within(capture.getPhotoCapabilities(), CAPABILITIES_MS).catch(() => null)
  const [imageWidth, imageHeight] = [limits?.imageWidth?.max, limits?.imageHeight?.max]
  // Sans taille demandée, Safari rend la plus petite.
  return within(capture.takePhoto(imageWidth && imageHeight ? { imageWidth, imageHeight } : undefined), PHOTO_MS)
}

async function videoFrame(video: HTMLVideoElement): Promise<Blob> {
  const canvas = document.createElement('canvas')
  try {
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    if (!canvas.width || !canvas.height) throw new CameraError('La caméra n’est pas prête.')
    canvas.getContext('2d')!.drawImage(video, 0, 0)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92))
    if (!blob) throw new CameraError('La photo n’a pas marché.')
    return blob
  } finally {
    canvas.width = 0 // Libère la mémoire tout de suite, limitée sur iPhone.
  }
}

async function shoot(track: MediaStreamTrack, video: HTMLVideoElement): Promise<File> {
  try {
    const photo = await realPhoto(track)
    if (photo && photo.size > 0) return await lightenPhoto(photo)
  } catch {
    // L'image de la vidéo reste lisible : mieux vaut elle que rien.
  }
  return new File([await videoFrame(video)], 'photo.jpg', { type: 'image/jpeg' })
}

/**
 * À appeler dans l'appui lui-même. L'iPhone garde alors l'autorisation dix minutes après la dernière image ;
 * pour une caméra ouverte sans appui, une minute seulement (UserMediaPermissionRequestManagerProxy, WebKit).
 */
export async function openCamera(): Promise<Camera> {
  let stream: MediaStream
  try {
    // Proportions 4:3, celles d'une photo : ce qu'on voit est ce qui est pris.
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } } })
  } catch (cause) {
    const name = cause instanceof Error ? cause.name : ''
    if (name === 'NotAllowedError' || name === 'SecurityError') throw new CameraError('Majorant n’a pas accès à la caméra. Ferme l’application, rouvre-la et touche « Autoriser ».')
    if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new CameraError('Aucune caméra trouvée sur cet appareil.')
    throw new CameraError('La caméra ne répond pas.')
  }
  const track = stream.getVideoTracks()[0]
  const close = () => {
    for (const each of stream.getTracks()) each.stop()
  }
  if (!track) {
    close()
    throw new CameraError('La caméra ne répond pas.')
  }
  return { stream, track, close, shoot: (video) => shoot(track, video) }
}
