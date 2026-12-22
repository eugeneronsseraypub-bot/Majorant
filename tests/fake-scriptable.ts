/** Imite l'app Scriptable de l'iPhone : fait tourner le script des widgets et rend l'arbre qu'il a construit. */
export interface Node {
  type: 'widget' | 'stack' | 'text' | 'spacer' | 'image'
  children: Node[]
  props: Record<string, unknown>
}
export type Family = 'small' | 'medium' | 'large' | 'accessoryCircular' | 'accessoryRectangular' | 'accessoryInline'

export interface Phone {
  /** Fichiers gardés par Scriptable entre deux lectures. */
  files: Map<string, string>
  now: Date
  fetch: (url: string, headers: Record<string, string>) => Promise<{ status: number; text: string }>
}

const make = (type: Node['type'], props: Record<string, unknown> = {}): Node => ({ type, children: [], props })

/** Seuls les noms de la documentation existent : une faute de frappe dans le script lève une erreur, comme sur l'iPhone. */
function element(node: Node, settable: string[]): object {
  const add = (child: Node, api: object) => (node.children.push(child), api)
  const methods: Record<string, (...args: never[]) => unknown> = {
    addText: (text: string) => {
      if (typeof text !== 'string') throw new TypeError('addText attend un texte')
      const child = make('text', { text })
      return add(child, element(child, ['font', 'textColor', 'lineLimit', 'minimumScaleFactor', 'textOpacity']))
    },
    addSpacer: (length?: number) => add(make('spacer', { length: length ?? null }), {}),
    addStack: () => {
      const child = make('stack', { direction: 'row', align: 'top' })
      return add(child, element(child, ['spacing', 'size', 'backgroundColor', 'backgroundImage', 'cornerRadius']))
    },
    addImage: (image: object) => {
      const child = make('image', { image })
      return add(child, element(child, ['imageSize', 'resizable', 'tintColor']))
    },
    setPadding: (top: number, leading: number, bottom: number, trailing: number) => void (node.props.padding = [top, leading, bottom, trailing]),
  }
  if (node.type === 'stack') {
    methods.layoutVertically = () => void (node.props.direction = 'column')
    methods.centerAlignContent = () => void (node.props.align = 'center')
    methods.topAlignContent = () => void (node.props.align = 'top')
    methods.bottomAlignContent = () => void (node.props.align = 'bottom')
  }
  if (node.type === 'widget') {
    methods.presentSmall = methods.presentMedium = methods.presentLarge = () => Promise.resolve()
  }
  return new Proxy(node, {
    get(_, key) {
      if (key === 'then') return undefined
      if (node.type !== 'text' && node.type !== 'image' && typeof key === 'string' && key in methods) return methods[key]
      throw new TypeError(`Scriptable ne connaît pas « ${String(key)} » sur ${node.type}`)
    },
    set(_, key, value) {
      if (!settable.includes(String(key))) throw new TypeError(`Scriptable ne connaît pas « ${String(key)} » sur ${node.type}`)
      node.props[String(key)] = value
      return true
    },
  })
}

export async function runWidget(script: string, phone: Phone, run: { family: Family; parameter?: string | null } | { choice: number }): Promise<{ widget: Node | null; refreshAfter: Date | null; menu: string[] }> {
  let shown: Node | null = null
  const menu: string[] = []
  const widgets = new Map<object, Node>()
  const inWidget = 'family' in run

  class Size { constructor(readonly width: number, readonly height: number) {} }
  class Rect { constructor(readonly x: number, readonly y: number, readonly width: number, readonly height: number) {} }
  class Color { constructor(readonly hex: string, readonly alpha = 1) { if (!/^#[0-9A-F]{6}$/i.test(hex)) throw new Error('couleur') } }
  class Point { constructor(readonly x: number, readonly y: number) { if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('point') } }
  /** Gardé en tracé SVG : l'aperçu le redessine tel quel. */
  class Path {
    d = ''
    addRoundedRect({ x, y, width, height }: Rect, radius: number) {
      const r = Math.min(radius, width / 2, height / 2)
      this.d += `M${x + r} ${y}H${x + width - r}A${r} ${r} 0 0 1 ${x + width} ${y + r}V${y + height - r}A${r} ${r} 0 0 1 ${x + width - r} ${y + height}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + height - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`
    }
    move(p: Point) { this.d += `M${p.x} ${p.y}` }
    addLine(p: Point) { this.d += `L${p.x} ${p.y}` }
    addCurve(p: Point, a: Point, b: Point) { this.d += `C${a.x} ${a.y} ${b.x} ${b.y} ${p.x} ${p.y}` }
    closeSubpath() { this.d += 'Z' }
  }
  class DrawContext {
    size = new Size(0, 0); opaque = true; respectScreenScale = false
    private path: Path | null = null
    private color = new Color('#000000')
    private shapes: { d: string; color: Color }[] = []
    addPath(path: Path) { this.path = path }
    setFillColor(color: Color) { this.color = color }
    fillPath() { this.shapes.push({ d: this.path!.d, color: this.color }) }
    fillRect({ x, y, width, height }: Rect) { this.shapes.push({ d: `M${x} ${y}h${width}v${height}h${-width}Z`, color: this.color }) }
    fillEllipse({ x, y, width, height }: Rect) { this.shapes.push({ d: `M${x} ${y + height / 2}a${width / 2} ${height / 2} 0 1 0 ${width} 0a${width / 2} ${height / 2} 0 1 0 ${-width} 0Z`, color: this.color }) }
    getImage() { return { size: this.size, shapes: this.shapes } }
  }
  const ListWidget = function () {
    const node = make('widget', { direction: 'column' })
    const api = element(node, ['backgroundColor', 'backgroundImage', 'refreshAfterDate', 'spacing', 'addAccessoryWidgetBackground'])
    widgets.set(api, node)
    return api
  } as unknown as new () => object
  class Request {
    headers: Record<string, string> = {}; timeoutInterval = 60; response = { statusCode: 0 }
    constructor(readonly url: string) {}
    async loadJSON() {
      const { status, text } = await phone.fetch(this.url, this.headers)
      this.response = { statusCode: status }
      return JSON.parse(text) as unknown
    }
  }
  class Alert {
    title = ''; message = ''
    addAction(name: string) { menu.push(name) }
    addCancelAction() {}
    async presentSheet() { menu.unshift(this.message); return 'choice' in run ? run.choice : -1 }
  }
  const font = (weight: string) => (size: number) => ({ weight, size })
  const manager = {
    documentsDirectory: () => '/documents', joinPath: (a: string, b: string) => `${a}/${b}`,
    fileExists: (path: string) => phone.files.has(path), readString: (path: string) => phone.files.get(path)!,
    writeString: (path: string, text: string) => void phone.files.set(path, text), remove: (path: string) => void phone.files.delete(path),
  }
  class PhoneDate extends Date {
    constructor(...args: unknown[]) { super(...((args.length ? args : [phone.now.getTime()]) as [number])) }
  }
  const scope: Record<string, unknown> = {
    Size, Rect, Point, Color, Path, DrawContext, ListWidget, Request, Alert, Date: PhoneDate,
    Font: { boldSystemFont: font('bold'), semiboldSystemFont: font('semibold'), systemFont: font('regular'), italicSystemFont: font('italic') },
    Data: { fromBase64String: (base64: string) => ({ base64 }) },
    Image: { fromData: ({ base64 }: { base64: string }) => ({ base64 }) },
    SFSymbol: { named: (symbol: string) => ({ image: { symbol } }) },
    FileManager: { local: () => manager },
    Script: { setWidget: (widget: object) => void (shown = widgets.get(widget)!), complete: () => undefined },
    config: { runsInWidget: inWidget, runsInAccessoryWidget: inWidget && run.family.startsWith('accessory'), widgetFamily: inWidget ? run.family : null },
    args: { widgetParameter: inWidget ? (run.parameter ?? null) : null },
  }
  const AsyncFunction = Object.getPrototypeOf(async () => undefined).constructor as new (...args: string[]) => (...values: unknown[]) => Promise<void>
  await new AsyncFunction(...Object.keys(scope), script)(...Object.values(scope))
  const widget = shown ?? [...widgets.values()].at(-1) ?? null
  return { widget, refreshAfter: (widget?.props.refreshAfterDate as Date | undefined) ?? null, menu }
}

/** Tous les textes affichés, dans l'ordre. */
export const texts = (node: Node | null): string[] => (node ? [...(node.type === 'text' ? [node.props.text as string] : []), ...node.children.flatMap(texts)] : [])
