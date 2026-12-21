/** Réduit une photo avant l'envoi. La redessiner retire aussi le lieu et la date que l'iPhone y inscrit. */
import { MAX_PHOTO_LENGTH } from '../domain/relay'

const MAX_SIDE = 1600

export async function preparePhoto(file: Blob): Promise<string> {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    // Assez net pour une copie manuscrite ; on réduit encore si la photo reste trop lourde.
    for (const [side, quality] of [[MAX_SIDE, 0.82], [MAX_SIDE, 0.65], [1200, 0.6]] as const) {
      const scale = Math.min(1, side / Math.max(image.width, image.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(image.width * scale)
      canvas.height = Math.round(image.height * scale)
      const context = canvas.getContext('2d')!
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const base64 = canvas.toDataURL('image/jpeg', quality).split(',')[1] ?? ''
      canvas.width = 0 // Libère la mémoire tout de suite, limitée sur iPhone.
      if (base64.startsWith('/9j/') && base64.length <= MAX_PHOTO_LENGTH) return base64
    }
  } finally {
    image.close()
  }
  throw new Error('Photo trop lourde.')
}
