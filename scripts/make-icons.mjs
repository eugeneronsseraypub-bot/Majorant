// Génère les icônes PNG à partir du dessin ci-dessous, avec Chrome installé sur l'ordinateur.
// Icône de l'application : une courbe sous sa borne supérieure — un majorant —, version sombre de la palette « Terre cuite ».
// Notifications : Jarvis devant ses montagnes au soleil couchant.
// Changer les noms de fichiers à chaque nouveau dessin : une application installée ne relit pas une icône de même nom.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const CHROME = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find((path) => path && existsSync(path))
if (!CHROME) throw new Error('Chrome est introuvable : indique son chemin dans la variable CHROME.')

const HEAD = 'M120 32 C163 32 185 52 185 87 C185 121 163 137 120 137 C77 137 55 121 55 87 C55 52 77 32 120 32 Z'
const VISOR = 'M120 50 C154 50 171 62 171 87 C171 112 154 122 120 122 C86 122 69 112 69 87 C69 62 86 50 120 50 Z'

/** `head` : part de la largeur prise par Jarvis. `corner` : arrondi des coins, 0 quand le système découpe lui-même. */
const drawing = (head, corner) => {
  const scale = (512 * head) / 158
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="100%" height="100%" style="display:block">
  <defs>
    <clipPath id="coins"><rect width="512" height="512" rx="${corner}"/></clipPath>
    <linearGradient id="ciel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a2019"/><stop offset=".45" stop-color="#d95c33"/><stop offset=".8" stop-color="#ffb277"/></linearGradient>
    <radialGradient id="soleil"><stop offset="0" stop-color="#ffe9c4"/><stop offset=".5" stop-color="#ffd08a" stop-opacity=".75"/><stop offset="1" stop-color="#ffb277" stop-opacity="0"/></radialGradient>
    <linearGradient id="coque" x1=".2" y1="0" x2=".85" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".5" stop-color="#fdeee5"/><stop offset="1" stop-color="#dba691"/></linearGradient>
    <linearGradient id="oreille" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a8503a"/><stop offset="1" stop-color="#5a2419"/></linearGradient>
    <linearGradient id="visiere" x1=".2" y1="0" x2=".7" y2="1"><stop offset="0" stop-color="#5a2c20"/><stop offset=".5" stop-color="#26110c"/><stop offset="1" stop-color="#120706"/></linearGradient>
    <radialGradient id="halo"><stop offset="0" stop-color="#ff9a4d" stop-opacity=".6"/><stop offset="1" stop-color="#ff9a4d" stop-opacity="0"/></radialGradient>
  </defs>
  <g clip-path="url(#coins)">
    <rect width="512" height="512" fill="url(#ciel)"/>
    <circle cx="256" cy="300" r="290" fill="url(#soleil)"/>
    <path d="M-10 392 L92 268 L158 338 L236 250 L330 348 L418 256 L522 372 V522 H-10 Z" fill="#a5432c"/>
    <path d="M-10 432 Q90 372 190 412 Q320 456 522 388 V522 H-10 Z" fill="#6b2a1f"/>
    <path d="M-10 482 Q140 430 290 466 Q410 490 522 452 V522 H-10 Z" fill="#371611"/>
    <g transform="translate(256 ${corner || head > 0.7 ? 262 : 258}) scale(${scale}) translate(-120 -84.5)">
      <ellipse cx="120" cy="146" rx="52" ry="7" fill="#1a0805" opacity=".32"/>
      <rect x="42" y="64" width="24" height="44" rx="12" fill="url(#oreille)"/><rect x="174" y="64" width="24" height="44" rx="12" fill="url(#oreille)"/>
      <rect x="41" y="73" width="7" height="26" rx="3.5" fill="#ffd9a0"/><rect x="192" y="73" width="7" height="26" rx="3.5" fill="#ffd9a0"/>
      <path d="${HEAD}" fill="url(#coque)"/>
      <path d="M72 56 Q84 41 108 38" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/>
      <path d="${VISOR}" fill="url(#visiere)"/>
      <circle cx="98" cy="83" r="24" fill="url(#halo)"/><circle cx="142" cy="83" r="24" fill="url(#halo)"/>
      <ellipse cx="98" cy="82" rx="8.6" ry="11" fill="#ffcb8f"/><ellipse cx="142" cy="82" rx="8.6" ry="11" fill="#ffcb8f"/>
      <circle cx="101" cy="77.5" r="2.9" fill="#fff"/><circle cx="145" cy="77.5" r="2.9" fill="#fff"/>
      <path d="M106 101 Q120 112 134 101" fill="none" stroke="#ffcb8f" stroke-width="5" stroke-linecap="round"/>
    </g>
  </g></svg>`
}

/** Courbe croissante sous sa borne. Le motif tient dans les 80 % centraux, seule partie qu'Android garantit de montrer. */
const curve = Array.from({ length: 41 }, (_, i) => {
  const t = i / 40
  return [0.24 + 0.52 * t, 0.74 - 0.31 * (1 - Math.exp(-3.4 * t)) * 1.035].map((v) => (v * 512).toFixed(1)).join(' ')
}).join(' L')
const curveIcon = (corner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="100%" height="100%" style="display:block">
  <defs><linearGradient id="fond" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4d1f1b"/><stop offset="1" stop-color="#1f0f0b"/></linearGradient></defs>
  <rect width="512" height="512" rx="${corner}" fill="url(#fond)"/>
  <path d="M122.9 158.7 H389.1" stroke="#ffc873" stroke-width="24.6" stroke-linecap="round"/>
  <path d="M${curve}" fill="none" stroke="#ff9d70" stroke-width="34.8" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`

const icons = [
  // iOS et Android découpent eux-mêmes les coins : dessin plein.
  ['courbe-iphone-180', 180, curveIcon(0)],
  ['courbe-pleine-512', 512, curveIcon(0)],
  ['courbe-192', 192, curveIcon(112)],
  ['courbe-512', 512, curveIcon(112)],
  ['jarvis-192', 192, drawing(0.8, 112)],
]
mkdirSync('public/icons', { recursive: true })
const work = mkdtempSync(join(tmpdir(), 'majorant-icones-'))
try {
  for (const [name, size, svg] of icons) {
    const page = join(work, `${name}.html`)
    writeFileSync(page, `<!doctype html><style>html,body{margin:0;width:${size}px;height:${size}px;overflow:hidden}</style>${svg}`)
    execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--force-device-scale-factor=1', '--default-background-color=00000000', `--user-data-dir=${join(work, 'profil')}`, `--window-size=${size},${size}`, `--screenshot=${resolve(`public/icons/${name}.png`)}`, pathToFileURL(page).href], { stdio: 'ignore', timeout: 30000 })
  }
} finally {
  try {
    rmSync(work, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 })
  } catch {
    // Chrome tient encore un fichier : le système videra le dossier temporaire.
  }
}
