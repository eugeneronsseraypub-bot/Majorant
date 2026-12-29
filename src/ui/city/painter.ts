/**
 * Pose des images à l'écran avec la puce graphique (WebGL 2). Une image de la ville tient en quelques dizaines d'ordres :
 * le téléphone ne dessine rien lui-même, donc rien ne se fige et la batterie tient.
 */
import type { Light } from './light'
import { blurFragment, castFragment, plainVertex, shadeFragment, skyFragment, spriteFragment, spriteVertex, veilFragment } from './shaders'
import { fetchPicture, sheets, spriteOf, type Picture, type Sprite } from './sheets'

/** Quatre coins par image ; un indice tient sur seize bits. */
const MAX_QUADS = 8000
const STRIDE = 24
/** Trois tampons à tour de rôle : la puce lit encore le précédent pendant qu'on écrit le suivant. */
const TURNS = 3
const RETRY = [400, 1500, 4000]

export interface Sky {
  /** Point (0, 0) de l'eau à l'écran, et pixels par unité. */
  x: number
  y: number
  u: number
  /** Ligne d'horizon. Négative : le ciel est hors de l'écran. */
  horizon: number
  time: number
  aurora: boolean
}
type Order = { kind: 'images'; sheet: number; from: number; count: number } | { kind: 'shade'; from: number; count: number } | { kind: 'sky' } | { kind: 'veil' }
interface Program {
  id: WebGLProgram
  at: (name: string) => WebGLUniformLocation | null
}
interface Texture {
  colors: WebGLTexture
  facts: WebGLTexture
}

/** Teinte et transparence dans un seul nombre. */
const inks = new Map<string, number>()
export function ink(color: string, alpha = 1): number {
  let known = inks.get(color)
  if (known === undefined) {
    const n = parseInt(color.replace('!', '').slice(1, 7), 16)
    known = (((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0
    inks.set(color, known)
  }
  return (known | (Math.round(Math.min(1, Math.max(0, alpha)) * 255) << 24)) >>> 0
}
export const WHITE = 0xffffffff
/** Lumière de l'heure, fenêtres allumées, lumière ajoutée, reflet : de 0 à 1. */
export const mode = (relight: number, lit = 0, add = 0, mirror = 0): number => (Math.round(relight * 255) | (Math.round(lit * 255) << 8) | (Math.round(add * 255) << 16) | (Math.round(mirror * 255) << 24)) >>> 0
export const RAW = mode(0)
export const LIT = mode(1)
export const ADD = mode(0, 0, 1)

const rgb = (color: string) => [1, 3, 5].map((k) => parseInt(color.slice(k, k + 2), 16) / 255) as [number, number, number]

export class Painter {
  private readonly gl: WebGL2RenderingContext
  private readonly programs: { sprite: Program; shade: Program; cast: Program; blur: Program; sky: Program; veil: Program }
  private readonly shapes: { buffer: WebGLBuffer; layout: WebGLVertexArrayObject }[]
  private turn = 0
  private readonly plainShape: WebGLVertexArrayObject
  private readonly floats: Float32Array
  private readonly words: Uint32Array
  private quads = 0
  private orders: Order[] = []
  private readonly textures: (Texture | null)[] = sheets.map(() => null)
  private readonly asked = new Set<number>()
  private readonly arrived: { sheet: number; colors: Picture; facts: Picture }[] = []
  private swell: WebGLTexture
  private clouds: WebGLTexture
  private shadow: { a: WebGLTexture; b: WebGLTexture; fa: WebGLFramebuffer; fb: WebGLFramebuffer; w: number; h: number } | null = null
  private light!: Light
  private sky!: Sky
  private width = 1
  private height = 1
  private dpr = 1
  private dead = false
  readonly white: Sprite = spriteOf('trait')
  /** Prévient qu'une feuille est arrivée. */
  onArrive: () => void = () => undefined
  /** Une feuille reste introuvable après plusieurs essais. */
  onMissing: (name: string) => void = () => undefined

  constructor(private readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'default' })
    if (!gl) throw new Error('Pas de puce graphique disponible.')
    this.gl = gl
    this.programs = {
      sprite: this.link(spriteVertex, spriteFragment),
      shade: this.link(spriteVertex, shadeFragment),
      cast: this.link(spriteVertex, castFragment),
      blur: this.link(plainVertex, blurFragment),
      sky: this.link(plainVertex, skyFragment),
      veil: this.link(plainVertex, veilFragment),
    }
    const store = new ArrayBuffer(MAX_QUADS * 4 * STRIDE)
    this.floats = new Float32Array(store)
    this.words = new Uint32Array(store)
    const order = new Uint16Array(MAX_QUADS * 6)
    for (let n = 0; n < MAX_QUADS; n++) for (let k = 0; k < 6; k++) order[n * 6 + k] = n * 4 + [0, 1, 2, 0, 2, 3][k]!
    const indices = gl.createBuffer()
    const field = (n: number, count: number, type: number, normal: boolean, from: number) => {
      gl.enableVertexAttribArray(n)
      gl.vertexAttribPointer(n, count, type, normal, STRIDE, from)
    }
    this.shapes = Array.from({ length: TURNS }, (_, turn) => {
      const [buffer, layout] = [gl.createBuffer(), gl.createVertexArray()]
      gl.bindVertexArray(layout)
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, store.byteLength, gl.DYNAMIC_DRAW)
      field(0, 2, gl.FLOAT, false, 0)
      field(1, 2, gl.FLOAT, false, 8)
      field(2, 4, gl.UNSIGNED_BYTE, true, 16)
      field(3, 4, gl.UNSIGNED_BYTE, true, 20)
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices)
      if (turn === 0) gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, order, gl.STATIC_DRAW)
      return { buffer, layout }
    })
    this.plainShape = gl.createVertexArray()
    gl.bindVertexArray(this.plainShape)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.bindVertexArray(null)
    this.swell = this.blank()
    this.clouds = this.blank()
    void this.pattern('houle').then((t) => (this.swell = t ?? this.swell))
    void this.pattern('nuages').then((t) => (this.clouds = t ?? this.clouds))
  }

  private link(vertex: string, fragment: string): Program {
    const { gl } = this
    const id = gl.createProgram()
    for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, text)
      gl.compileShader(shader)
      gl.attachShader(id, shader)
    }
    ;['spot', 'place', 'color', 'mode'].forEach((name, n) => gl.bindAttribLocation(id, n, name))
    gl.linkProgram(id)
    if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`Programme graphique refusé : ${gl.getAttachedShaders(id)?.map((s) => gl.getShaderInfoLog(s)).join(' ') ?? ''}`)
    const places = new Map<string, WebGLUniformLocation | null>()
    return { id, at: (name) => {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(id, name))
      return places.get(name)!
    } }
  }
  private blank(): WebGLTexture {
    const { gl } = this
    const made = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, made)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]))
    return made
  }
  private upload(picture: Picture, repeat = false): WebGLTexture {
    const { gl } = this
    const made = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, made)
    // Une image décodée d'avance porte déjà sa transparence dans ses couleurs.
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !('close' in picture))
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    const edge = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, edge)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, edge)
    // Au-delà, une image déborderait sur sa voisine.
    if (!repeat) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 4)
    gl.generateMipmap(gl.TEXTURE_2D)
    if ('close' in picture) picture.close()
    return made
  }
  private async pattern(name: string) {
    try {
      const picture = await fetchPicture(name)
      return this.dead ? null : this.upload(picture, true)
    } catch {
      return null
    }
  }

  // Feuilles

  /** Vrai quand la feuille est prête. Sinon elle est demandée, et arrivera sans bloquer l'écran. */
  ready(sheet: number): boolean {
    if (this.textures[sheet]) return true
    if (!this.asked.has(sheet)) {
      this.asked.add(sheet)
      void this.fetch(sheet, 0)
    }
    return false
  }
  private async fetch(sheet: number, turn: number): Promise<void> {
    const { name } = sheets[sheet]!
    try {
      const [colors, facts] = await Promise.all([fetchPicture(name), fetchPicture(`${name}-sens`)])
      if (this.dead) return
      this.arrived.push({ sheet, colors, facts })
      this.onArrive()
    } catch {
      if (this.dead) return
      const wait = RETRY[turn]
      if (wait === undefined) return this.onMissing(name)
      await new Promise((done) => setTimeout(done, wait))
      if (!this.dead) return this.fetch(sheet, turn + 1)
    }
  }
  /** Range une feuille arrivée dans la mémoire graphique : une seule par image affichée, pour ne jamais sauter. */
  settle(): boolean {
    const next = this.arrived.shift()
    if (!next) return false
    this.textures[next.sheet] = { colors: this.upload(next.colors), facts: this.upload(next.facts) }
    return true
  }
  /** Rend la mémoire des feuilles qui ne servent plus. */
  keep(used: ReadonlySet<number>) {
    this.textures.forEach((t, n) => {
      if (!t || used.has(n)) return
      this.gl.deleteTexture(t.colors)
      this.gl.deleteTexture(t.facts)
      this.textures[n] = null
      this.asked.delete(n)
    })
  }

  // Images

  resize(width: number, height: number, dpr: number) {
    ;[this.width, this.height, this.dpr] = [width, height, dpr]
    const [w, h] = [Math.round(width * dpr), Math.round(height * dpr)]
    if (this.canvas.width !== w) this.canvas.width = w
    if (this.canvas.height !== h) this.canvas.height = h
  }
  begin(light: Light, sky: Sky) {
    this.light = light
    this.sky = sky
    this.quads = 0
    this.orders = [{ kind: 'sky' }]
  }
  private room(kind: 'images' | 'shade', sheet: number): boolean {
    if (this.quads >= MAX_QUADS) return false
    const last = this.orders[this.orders.length - 1]
    if (last && last.kind === kind && (last.kind === 'shade' || (last.kind === 'images' && last.sheet === sheet))) last.count += 1
    else this.orders.push(kind === 'shade' ? { kind, from: this.quads, count: 1 } : { kind, sheet, from: this.quads, count: 1 })
    return true
  }
  private corner(n: number, x: number, y: number, u: number, v: number, tint: number, how: number) {
    const k = (this.quads * 4 + n) * 6
    this.floats[k] = x
    this.floats[k + 1] = y
    this.floats[k + 2] = u
    this.floats[k + 3] = v
    this.words[k + 4] = tint
    this.words[k + 5] = how
  }
  /** Pose une image. `a` et `b` : où vont une unité vers la droite et une unité vers le bas de l'image. `x0`… : la partie montrée. */
  affine(s: Sprite, x: number, y: number, ax: number, ay: number, bx: number, by: number, tint = WHITE, how = LIT, x0 = 0, y0 = 0, x1 = s.w, y1 = s.h) {
    if (!this.textures[s.sheet] || !this.room('images', s.sheet)) return
    const [l, t, r, b] = [(x0 - s.ax) / s.scale, (y0 - s.ay) / s.scale, (x1 - s.ax) / s.scale, (y1 - s.ay) / s.scale]
    const [ku, kv] = [(s.u1 - s.u0) / s.w, (s.v1 - s.v0) / s.h]
    const [u0, v0, u1, v1] = [s.u0 + x0 * ku, s.v0 + y0 * kv, s.u0 + x1 * ku, s.v0 + y1 * kv]
    this.corner(0, x + l * ax + t * bx, y + l * ay + t * by, u0, v0, tint, how)
    this.corner(1, x + r * ax + t * bx, y + r * ay + t * by, u1, v0, tint, how)
    this.corner(2, x + r * ax + b * bx, y + r * ay + b * by, u1, v1, tint, how)
    this.corner(3, x + l * ax + b * bx, y + l * ay + b * by, u0, v1, tint, how)
    this.quads += 1
  }
  image(s: Sprite, x: number, y: number, u: number, tint = WHITE, how = LIT) {
    this.affine(s, x, y, u, 0, 0, u, tint, how)
  }
  /** Quatre points quelconques, d'une seule couleur. */
  solid(p: readonly (readonly [number, number])[], tint: number, how: number) {
    const { white } = this
    if (!this.textures[white.sheet] || !this.room('images', white.sheet)) return
    const [u, v] = [(white.u0 + white.u1) / 2, (white.v0 + white.v1) / 2]
    for (let n = 0; n < 4; n++) this.corner(n, p[n]![0], p[n]![1], u, v, tint, how)
    this.quads += 1
  }
  /** Ombre sur une dalle : quatre points de l'écran, et leur place sur le dessin des ombres. */
  shade(p: readonly (readonly [number, number])[], at: readonly (readonly [number, number])[]) {
    if (!this.shadow || !this.room('shade', -1)) return
    for (let n = 0; n < 4; n++) this.corner(n, p[n]![0], p[n]![1], at[n]![0], at[n]![1], WHITE, 0)
    this.quads += 1
  }
  veil() {
    this.orders.push({ kind: 'veil' })
  }

  // Ombres

  /** Peint les ombres de toute la ville, puis les adoucit. `casts` et `closes` : polygones convexes, en pixels de ce dessin. */
  castShadows(w: number, h: number, casts: (readonly [number, number])[][], closes: (readonly [number, number])[][]) {
    const { gl } = this
    const target = () => {
      const texture = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, name, value)
      const frame = gl.createFramebuffer()
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
      return { texture, frame }
    }
    if (!this.shadow || this.shadow.w !== w || this.shadow.h !== h) {
      this.dropShadow()
      const [one, two] = [target(), target()]
      this.shadow = { a: one.texture, b: two.texture, fa: one.frame, fb: two.frame, w, h }
    }
    const { a, b, fa, fb } = this.shadow
    // Chaque polygone devient une suite de quadrilatères partant de son premier point.
    this.quads = 0
    for (const [list, tint] of [[casts, 0xff0000ff], [closes, 0xff00ff00]] as const) for (const p of list) for (let k = 1; k + 1 < p.length && this.quads < MAX_QUADS; k += 2) {
      const four = [p[0]!, p[k]!, p[k + 1]!, p[k + 2] ?? p[k + 1]!]
      four.forEach(([x, y], n) => this.corner(n, x, y, 0, 0, tint, 0))
      this.quads += 1
    }
    gl.viewport(0, 0, w, h)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fa)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    gl.useProgram(this.programs.cast.id)
    gl.uniform2f(this.programs.cast.at('size'), w, h)
    gl.bindVertexArray(this.send())
    gl.drawElements(gl.TRIANGLES, this.quads * 6, gl.UNSIGNED_SHORT, 0)
    gl.disable(gl.BLEND)
    gl.useProgram(this.programs.blur.id)
    gl.bindVertexArray(this.plainShape)
    gl.activeTexture(gl.TEXTURE0)
    gl.uniform1i(this.programs.blur.at('colors'), 0)
    for (const [from, to, x, y] of [[a, fb, 1 / w, 0], [b, fa, 0, 1 / h]] as const) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to)
      gl.bindTexture(gl.TEXTURE_2D, from)
      gl.uniform2f(this.programs.blur.at('toward'), x, y)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    this.quads = 0
  }
  private dropShadow() {
    if (!this.shadow) return
    const { gl } = this
    for (const t of [this.shadow.a, this.shadow.b]) gl.deleteTexture(t)
    for (const f of [this.shadow.fa, this.shadow.fb]) gl.deleteFramebuffer(f)
    this.shadow = null
  }

  // Envoi

  private send(): WebGLVertexArrayObject {
    const { gl } = this
    this.turn = (this.turn + 1) % TURNS
    const { buffer, layout } = this.shapes[this.turn]!
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    // Six valeurs par coin, quatre coins par image.
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.floats, 0, this.quads * 24)
    return layout
  }
  private bind(unit: number, texture: WebGLTexture) {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit)
    this.gl.bindTexture(this.gl.TEXTURE_2D, texture)
  }
  private paintPlain({ id, at }: Program, blend: boolean) {
    const { gl, light, sky, width, height, dpr } = this
    gl.useProgram(id)
    const far = Math.max(0, sky.horizon)
    gl.uniform2f(at('size'), width, height)
    gl.uniform1f(at('dpr'), dpr)
    gl.uniform1f(at('time'), sky.time)
    gl.uniform1f(at('night'), light.night)
    gl.uniform3f(at('glow'), ...rgb(light.sky.glow))
    gl.uniform3f(at('orb'), width * (0.5 + light.orb.x * 0.4), sky.horizon * (0.92 - 0.72 * light.orb.y), light.orb.moon ? 1 : 0)
    gl.uniform1f(at('side'), light.orb.x)
    gl.uniform1f(at('beams'), light.beams)
    if (!blend) {
      for (const name of ['top', 'mid', 'low', 'water', 'deep'] as const) gl.uniform3f(at(name), ...rgb(light.sky[name]))
      gl.uniform2f(at('origin'), sky.x, sky.y)
      gl.uniform1f(at('unit'), sky.u)
      gl.uniform1f(at('horizon'), far > 0 ? sky.horizon : 0)
      gl.uniform1f(at('aurora'), sky.aurora ? Math.max(0, light.night - 0.4) / 0.6 : 0)
      gl.uniform1i(at('swell'), 0)
      gl.uniform1i(at('clouds'), 1)
      this.bind(0, this.swell)
      this.bind(1, this.clouds)
    }
    if (blend) gl.enable(gl.BLEND)
    else gl.disable(gl.BLEND)
    gl.bindVertexArray(this.plainShape)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  end() {
    const { gl, light, programs } = this
    if (gl.isContextLost()) return
    const layout = this.send()
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    const { id, at } = programs.sprite
    gl.useProgram(id)
    gl.uniform2f(at('size'), this.width, this.height)
    gl.uniform1i(at('colors'), 0)
    gl.uniform1i(at('facts'), 1)
    gl.uniform3f(at('ambient'), ...light.ambient)
    gl.uniform3f(at('sun'), ...light.sun)
    gl.uniform3f(at('dir'), Math.max(0, light.dir[1]), Math.max(0, light.dir[0]), light.dir[2] * 1.1)
    gl.uniform3f(at('water'), ...rgb(light.sky.water))
    gl.uniform1f(at('night'), light.night)
    gl.uniform1f(at('time'), this.sky.time)
    gl.uniform1f(at('grain'), 1 / this.dpr)
    for (const order of this.orders) {
      if (order.kind === 'sky' || order.kind === 'veil') {
        this.paintPlain(programs[order.kind], order.kind === 'veil')
        continue
      }
      gl.enable(gl.BLEND)
      gl.bindVertexArray(layout)
      if (order.kind === 'images') {
        const t = this.textures[order.sheet]!
        gl.useProgram(id)
        this.bind(0, t.colors)
        this.bind(1, t.facts)
      } else {
        const { shade } = programs
        gl.useProgram(shade.id)
        gl.uniform2f(shade.at('size'), this.width, this.height)
        gl.uniform1i(shade.at('colors'), 0)
        gl.uniform1f(shade.at('strength'), light.shadow.alpha)
        this.bind(0, this.shadow!.a)
      }
      gl.drawElements(gl.TRIANGLES, order.count * 6, gl.UNSIGNED_SHORT, order.from * 12)
    }
    gl.bindVertexArray(null)
  }
  /** Rend toute la mémoire graphique, sans attendre que le navigateur y pense. */
  destroy() {
    this.dead = true
    for (const { colors, facts } of this.arrived) for (const p of [colors, facts]) if ('close' in p) p.close()
    this.arrived.length = 0
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
