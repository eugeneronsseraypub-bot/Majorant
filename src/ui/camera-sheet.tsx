/** Petite fenêtre en bas de l'écran : la caméra en direct, sans quitter la conversation. */
import { Images, RotateCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CameraError, openCamera, type Camera } from '../camera/camera'
import { PhotoFiles } from './photo-files'

/** Dans une appli de l'écran d'accueil, l'iPhone laisse parfois la caméra allumée sans rien montrer. */
const START_MS = 6000
/** Une coupure brève (appel, autre appli) se répare d'elle-même. */
const MUTED_MS = 1500
/** Sans appui, l'iPhone redemande l'autorisation après une minute d'arrêt : au-delà, on attend que l'étudiant relance. */
const SILENT_MS = 50_000

export function CameraSheet({ first, busy, onFiles, onClose }: {
  /** Caméra demandée dans l'appui qui ouvre la fenêtre. */
  first: Promise<Camera>
  /** Photo précédente encore en préparation. */
  busy: boolean
  onFiles: (files: File[]) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  /** Absente pendant que l'iPhone montre ses photos ou une autre appli : son appareil photo en a besoin. */
  const [opening, setOpening] = useState<Promise<Camera> | null>(first)
  /** Celle qui sert encore, à tout instant : toute autre est éteinte dès qu'elle répond. */
  const held = useRef<Promise<Camera> | null>(null)
  const pausedAt = useRef(0)
  const [camera, setCamera] = useState<Camera | null>(null)
  const [live, setLive] = useState(false)
  const [problem, setProblem] = useState('')
  /** Change à chaque ouverture de la caméra, et avec elle la vue : sous iOS 27, une vue réutilisée rétrécit l'image. */
  const [attempt, setAttempt] = useState(0)
  const paused = opening === null
  const [shooting, setShooting] = useState(false)
  const [taken, setTaken] = useState(0)
  const [last, setLast] = useState('')

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [])

  useEffect(() => {
    if (!opening) return
    held.current = opening
    let closed = false
    let opened: Camera | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    const lost = () => {
      if (closed) return
      opened?.close()
      setProblem('La caméra s’est arrêtée.')
    }
    setCamera(null)
    setLive(false)
    setProblem('')
    opening.then(
      (camera) => {
        if (closed) return
        opened = camera
        camera.track.addEventListener('ended', lost)
        camera.track.addEventListener('mute', () => { timer = setTimeout(lost, MUTED_MS) })
        camera.track.addEventListener('unmute', () => clearTimeout(timer))
        setCamera(camera)
      },
      (cause: unknown) => {
        if (!closed) setProblem(cause instanceof CameraError ? cause.message : 'La caméra ne répond pas.')
      },
    )
    return () => {
      closed = true
      clearTimeout(timer)
      held.current = null
      void opening.then((camera) => {
        if (held.current !== opening) camera.close()
      }, () => undefined)
    }
  }, [opening])

  const reopen = () => {
    setAttempt((n) => n + 1)
    setOpening(openCamera())
  }
  const pause = () => {
    if (held.current) pausedAt.current = Date.now()
    setOpening(null)
  }
  const resume = () => {
    if (Date.now() - pausedAt.current < SILENT_MS) reopen()
  }

  // Majorant quitte l'écran : la caméra s'éteint, et se rallume au retour.
  useEffect(() => {
    const change = () => {
      if (document.visibilityState === 'visible') resume()
      else pause()
    }
    document.addEventListener('visibilitychange', change)
    return () => document.removeEventListener('visibilitychange', change)
  }, [])

  useEffect(() => {
    const view = video.current
    if (!camera || !view) return
    view.srcObject = camera.stream
    void view.play()?.catch(() => undefined)
    return () => {
      view.srcObject = null
    }
  }, [camera])
  useEffect(() => {
    if (!camera || live || paused) return
    const timer = setTimeout(() => setProblem('La caméra ne démarre pas.'), START_MS)
    return () => clearTimeout(timer)
  }, [camera, live, paused])
  useEffect(() => () => {
    if (last) URL.revokeObjectURL(last)
  }, [last])

  const shoot = async () => {
    if (!camera || !video.current || shooting) return
    setShooting(true)
    try {
      const file = await camera.shoot(video.current)
      setLast(URL.createObjectURL(file))
      setTaken((n) => n + 1)
      onFiles([file])
    } catch {
      setProblem('La photo n’a pas marché.')
    } finally {
      setShooting(false)
    }
  }
  // Hors du formulaire qui l'ouvre : un appui ici ne doit rien y déclencher.
  return createPortal(
    <dialog
      ref={dialog}
      aria-label="Appareil photo"
      className="sheet backdrop:bg-[rgb(12_5_3/0.4)]"
      onCancel={(event) => {
        event.stopPropagation()
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="flex gap-3 p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">
        <div className="relative grid aspect-[3/4] max-h-[46dvh] min-w-0 flex-1 place-items-center overflow-hidden rounded-2xl bg-black text-white">
          {/* Entière, jamais rognée : ce qu'on voit est ce qui est pris. Jamais masquée non plus : Safari ne la lancerait pas. */}
          <video key={attempt} ref={video} autoPlay muted playsInline aria-label="Caméra en direct" className="absolute inset-0 size-full object-contain" onPlaying={() => setLive(true)} />
          {problem || paused ? (
            <div className="relative grid size-full content-center justify-items-center gap-2 bg-black px-4 text-center text-[15px]">
              {problem && <p role="alert">{problem}</p>}
              <button type="button" className="inline-flex min-h-11 items-center gap-2 font-semibold" onClick={reopen}><RotateCw size={17} aria-hidden />Relancer la caméra</button>
              {problem && <p className="text-white/75">Sinon, « Photos » ouvre l’appareil photo de l’iPhone.</p>}
            </div>
          ) : !live && <p role="status" className="relative text-[15px]">Ouverture de la caméra…</p>}
          {shooting && <p role="status" className="absolute inset-x-0 bottom-3 text-center"><span className="rounded-full bg-black/65 px-3 py-1.5 text-[15px] font-medium">Ne bouge pas…</span></p>}
        </div>
        <div className="flex w-20 shrink-0 flex-col items-center justify-between">
          <button type="button" className="min-h-11 w-full text-[15px] font-semibold text-accent" onClick={onClose}>{taken > 0 ? 'Terminé' : 'Fermer'}</button>
          {/* Place réservée : le déclencheur ne bouge pas entre deux pages. */}
          <p role="status" className="grid h-[70px] content-start justify-items-center gap-1 text-[13px] font-medium whitespace-nowrap">
            {taken > 0 && <><img src={last} alt="" className="h-12 rounded-md" /><span>{taken === 1 ? '1 ajoutée' : `${taken} ajoutées`}</span></>}
          </p>
          <button type="button" aria-label="Prendre la photo" disabled={!camera || !live || Boolean(problem) || paused || shooting || busy} className="grid size-[72px] place-items-center rounded-full border-4 border-ink disabled:opacity-40" onClick={() => void shoot()}>
            <span className="size-[54px] rounded-full fill" />
          </button>
          <PhotoFiles
            label="Choisir dans mes photos"
            className="grid min-h-11 w-full justify-items-center gap-0.5 text-[13px] font-medium"
            disabled={shooting || busy}
            onOpen={pause}
            onCancel={resume}
            onFiles={(files) => {
              onFiles(files)
              onClose()
            }}
          >
            <Images size={24} aria-hidden /><span aria-hidden>Photos</span>
          </PhotoFiles>
        </div>
      </div>
    </dialog>,
    document.body,
  )
}
