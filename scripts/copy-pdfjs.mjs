// Copie les ressources de PDF.js (polices, décodeurs d'images des scans, tables de
// caractères) dans public/ : elles sont servies par l'app, sans aucun CDN.
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

const source = 'node_modules/pdfjs-dist'
const target = 'public/pdfjs'
const { version } = JSON.parse(readFileSync(`${source}/package.json`, 'utf8'))
const stamp = `${target}/VERSION`

if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== version) {
  rmSync(target, { recursive: true, force: true })
  for (const folder of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
    cpSync(`${source}/${folder}`, `${target}/${folder}`, { recursive: true })
  }
  writeFileSync(stamp, version)
  console.log(`Ressources PDF.js ${version} copiées.`)
}
