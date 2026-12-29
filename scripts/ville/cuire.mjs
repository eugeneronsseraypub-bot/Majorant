// Peint les images de la ville avec Chrome et les range dans src/ui/city/feuilles. À relancer après un changement de dessin.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'vite'

const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find((p) => p && existsSync(p))
if (!chrome) throw new Error('Chrome est introuvable : indique son chemin dans la variable CHROME.')
const out = 'src/ui/city/feuilles'
const pause = (ms) => new Promise((done) => setTimeout(done, ms))

const server = await createServer({ server: { port: 5198, strictPort: true, hmr: false, watch: null }, logLevel: 'error' })
await server.listen()
const profile = mkdtempSync(join(tmpdir(), 'ville-'))
const browser = spawn(chrome, ['--headless=new', '--remote-debugging-port=9377', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' })
try {
  let page
  for (let k = 0; k < 60 && !page; k++) {
    await pause(250)
    page = await fetch('http://127.0.0.1:9377/json').then((r) => r.json()).then((l) => l.find((t) => t.type === 'page')).catch(() => undefined)
  }
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((done) => (socket.onopen = done))
  let id = 0
  const waiting = new Map()
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.id) waiting.get(message.id)?.(message.result ?? message.error)
    if (message.method === 'Runtime.exceptionThrown') console.error(message.params.exceptionDetails.exception?.description)
  }
  const send = (method, params = {}) => new Promise((done) => (waiting.set(++id, done), socket.send(JSON.stringify({ id, method, params }))))
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Page.navigate', { url: 'http://localhost:5198/scripts/ville/atelier.html' })
  const ask = (expression) => Promise.race([send('Runtime.evaluate', { expression, returnByValue: true }), pause(20_000)]).then((r) => r?.result?.value)
  let made
  for (let k = 0; k < 90 && !made; k++) {
    await pause(1000)
    const fault = await ask('window.faute')
    if (fault) throw new Error(fault)
    if (await ask('!!window.cuisson')) made = JSON.parse(await ask('window.cuisson'))
  }
  if (!made) throw new Error('L’atelier n’a rien rendu.')
  mkdirSync(out, { recursive: true })
  for (const f of readdirSync(out)) if (f.endsWith('.webp')) rmSync(join(out, f))
  const save = (name, data) => writeFileSync(join(out, `${name}.webp`), Buffer.from(data, 'base64'))
  for (const s of made.sheets) save(s.name, s.colors), save(`${s.name}-sens`, s.facts)
  for (const p of [...made.panels, ...made.noises]) save(p.name, p.image)
  const list = {
    sheets: made.sheets.map((s) => ({ name: s.name, w: s.w, h: s.h })),
    sprites: Object.assign({}, ...made.sheets.map((s) => s.sprites)),
    panels: Object.fromEntries(made.panels.map((p) => [p.name, { columns: p.columns, rows: p.rows, keys: p.keys }])),
  }
  writeFileSync(join(out, 'feuilles.json'), JSON.stringify(list))
  const files = readdirSync(out)
  for (const s of made.sheets) console.log(`${s.name.padEnd(12)} ${s.w} × ${s.h}  ${Object.keys(s.sprites).length} images`)
  console.log(`${files.length} fichiers, ${Math.round(files.reduce((sum, f) => sum + statSync(join(out, f)).size, 0) / 1024)} Ko`)
} finally {
  browser.kill()
  await server.close()
  await pause(500)
  rmSync(profile, { recursive: true, force: true })
}
