// Majorant : widgets de l’iPhone. Colle ce script entier dans l’app Scriptable.
// Il contient ton accès en lecture : garde-le pour toi. Pour le couper : Majorant, Réglages, Widgets de l’iPhone.
//
// Un seul script pour les trois widgets. Le champ « Parameter » du widget choisit lequel :
//   epreuves     prochaines épreuves
//   regularite   jours où quelque chose est noté
//   maitrise     maîtrise des chapitres

const ADDRESS = '__ADRESSE__'
const TOKEN = '__JETON__'

const GROUND = new Color('#0B3B2F')
const INK = new Color('#FFFFFF')
const SOFT = new Color('#B8F0DC')
const mint = (opacity) => new Color('#B8F0DC', opacity)

const PADDING = 16
const REFRESH_MINUTES = 30
/** Treize semaines au plus : au-delà, le dossier ne dit rien. */
const KNOWN_DAYS = 90
const HARMLESS_AGE = 1

// --- Dates : un numéro par jour, à l’heure de l’iPhone ------------------------

const DAY_MS = 86400000
const WEEKDAYS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.']
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']
const now = new Date()
const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY_MS
const dayNumber = (iso) => Date.parse(iso + 'T00:00:00Z') / DAY_MS
const parts = (day) => new Date(day * DAY_MS)
/** 0 pour lundi. */
const weekday = (day) => (parts(day).getUTCDay() + 6) % 7
const dayMonth = (day) => `${parts(day).getUTCDate() === 1 ? '1er' : parts(day).getUTCDate()} ${MONTHS[parts(day).getUTCMonth()]}`
const fullDay = (day) => `${WEEKDAYS[parts(day).getUTCDay()]} ${dayMonth(day)}`
const hour = (time) => (time ? time.replace(/^0/, '').replace(':00', ' h').replace(':', ' h ') : '')
const daysLeft = (count) => (count === 0 ? 'Aujourd’hui' : count === 1 ? 'Demain' : `J−${count}`)
const plural = (count, one, many = one + 's') => `${count} ${count > 1 ? many : one}`
const duration = (minutes) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ' ' + String(minutes % 60).padStart(2, '0') : ''}`)

// --- Données : le relais, sinon la dernière copie gardée sur l’iPhone ----------

async function load() {
  const files = FileManager.local()
  const copy = files.joinPath(files.documentsDirectory(), 'majorant-widgets.json')
  try {
    const request = new Request(ADDRESS + '/widget')
    request.headers = { Authorization: 'Bearer ' + TOKEN }
    request.timeoutInterval = 10
    const answer = await request.loadJSON()
    if (request.response.statusCode === 401) {
      if (files.fileExists(copy)) files.remove(copy)
      return { problem: ['Accès coupé', 'Refais le script dans Majorant, Réglages.'] }
    }
    if (request.response.statusCode !== 200) throw new Error('relais indisponible')
    if (!answer.envoye_le) return { problem: ['Presque prêt', 'Ouvre Majorant une fois sur cet iPhone.'] }
    files.writeString(copy, JSON.stringify(answer))
    return { data: answer }
  } catch (cause) {
    if (files.fileExists(copy)) return { data: JSON.parse(files.readString(copy)) }
    return { problem: ['Hors ligne', 'Le widget se remplira au retour du réseau.'] }
  }
}

// --- Dessin ------------------------------------------------------------------

function text(parent, value, font, color = INK, lines = 1) {
  const node = parent.addText(String(value))
  node.font = font
  node.textColor = color
  node.lineLimit = lines
  if (lines === 1) node.minimumScaleFactor = 0.7
  return node
}
const bold = (size) => Font.boldSystemFont(size)
const semi = (size) => Font.semiboldSystemFont(size)
const plain = (size) => Font.systemFont(size)

function row(parent, spacing = 0) {
  const stack = parent.addStack()
  stack.centerAlignContent()
  stack.spacing = spacing
  return stack
}
function column(parent, spacing = 0) {
  const stack = parent.addStack()
  stack.layoutVertically()
  stack.spacing = spacing
  return stack
}
/** Ligne de titre sur toute la largeur, avec une précision à droite. */
function heading(parent, title, aside) {
  const line = row(parent)
  text(line, title, semi(13), SOFT)
  line.addSpacer()
  if (aside) text(line, aside, plain(12), mint(0.8))
}
function bar(parent, share, width, height = 6) {
  const draw = new DrawContext()
  draw.size = new Size(width, height)
  draw.opaque = false
  draw.respectScreenScale = true
  const strip = (length, color) => {
    const path = new Path()
    path.addRoundedRect(new Rect(0, 0, length, height), height / 2, height / 2)
    draw.addPath(path)
    draw.setFillColor(color)
    draw.fillPath()
  }
  strip(width, mint(0.22))
  if (share > 0) strip(Math.max(height, width * Math.min(1, share)), SOFT)
  const image = parent.addImage(draw.getImage())
  image.imageSize = new Size(width, height)
}

/** « au 19 déc. » quand Majorant n’a pas été ouvert depuis : la suite n’est pas connue. */
const asOf = (data) => (today - dayNumber(data.jour) >= HARMLESS_AGE ? `au ${dayMonth(dayNumber(data.jour))}` : '')

// --- Prochaines épreuves -------------------------------------------------------

const upcoming = (data) =>
  data.echeances
    .map((e) => ({ ...e, day: dayNumber(e.date) }))
    .filter((e) => e.day >= today)
    .sort((a, b) => a.day - b.day || (a.heure || '').localeCompare(b.heure || ''))
const when = (e) => [fullDay(e.day), hour(e.heure)].filter(Boolean).join(', ')

function nextExam(parent, exam, size, lines) {
  const left = exam.day - today
  // « Aujourd’hui » est trois fois plus long que « J−3 ».
  text(parent, daysLeft(left), bold(left === 0 ? size * 0.6 : left === 1 ? size * 0.75 : size))
  parent.addSpacer(4)
  text(parent, exam.quoi, semi(15), INK, lines)
  parent.addSpacer(2)
  text(parent, when(exam), plain(13), SOFT)
}
function examRow(parent, exam) {
  const line = row(parent, 10)
  const badge = row(line)
  badge.size = new Size(42, 24)
  badge.backgroundColor = mint(0.16)
  badge.cornerRadius = 7
  text(badge, exam.day === today ? 'Auj.' : exam.day === today + 1 ? 'Dem.' : `J−${exam.day - today}`, semi(13), SOFT)
  const words = column(line)
  text(words, exam.quoi, semi(13))
  text(words, when(exam), plain(12), SOFT)
  line.addSpacer()
}
/** Les quatorze prochains jours : un point sous chaque jour d’épreuve. */
function twoWeeks(parent, exams) {
  const strip = row(parent)
  for (let i = 0; i < 14; i++) {
    if (i > 0) strip.addSpacer()
    const busy = exams.some((e) => e.day === today + i)
    const cell = column(strip, 3)
    cell.size = new Size(19, 0)
    const centered = (value, font, color) => {
      const line = row(cell)
      line.addSpacer()
      text(line, value, font, color)
      line.addSpacer()
    }
    centered('LMMJVSD'[weekday(today + i)], plain(10), mint(0.7))
    centered(parts(today + i).getUTCDate(), busy ? bold(13) : plain(13), busy ? INK : mint(0.7))
    centered('●', plain(7), busy ? SOFT : mint(0))
  }
}

const exams = {
  home(widget, data, family) {
    const list = upcoming(data)
    if (list.length === 0) {
      heading(widget, 'Épreuves')
      widget.addSpacer()
      text(widget, 'Rien de prévu', bold(20), INK, 2)
      widget.addSpacer(4)
      text(widget, 'Dans les 30 jours notés.', plain(13), SOFT, 2)
      widget.addSpacer()
      return
    }
    if (family === 'small') {
      heading(widget, list[0].type === 'Autre' ? 'Échéance' : list[0].type)
      widget.addSpacer()
      nextExam(widget, list[0], 34, 2)
    } else if (family === 'medium') {
      const body = row(widget, 12)
      body.topAlignContent()
      const left = column(body)
      left.size = new Size(114, 0)
      heading(left, 'Prochaine')
      left.addSpacer()
      nextExam(left, list[0], 34, 2)
      const right = column(body, 8)
      heading(right, 'Ensuite')
      for (const exam of list.slice(1, 4)) examRow(right, exam)
      if (list.length === 1) text(right, 'Rien d’autre de prévu.', plain(13), SOFT, 2)
      right.addSpacer()
    } else {
      heading(widget, 'Prochaine épreuve', asOf(data))
      widget.addSpacer(8)
      nextExam(widget, list[0], 40, 1)
      widget.addSpacer(14)
      twoWeeks(widget, list)
      widget.addSpacer(12)
      if (list.length > 1) heading(widget, 'Ensuite')
      for (const exam of list.slice(1, 5)) {
        widget.addSpacer(8)
        examRow(widget, exam)
      }
    }
    widget.addSpacer()
  },
  lock(widget, data, family) {
    const [first, second] = upcoming(data)
    if (!first) return text(widget, family === 'accessoryCircular' ? '–' : 'Aucune épreuve prévue', semi(14), INK, 2)
    const left = daysLeft(first.day - today)
    if (family === 'accessoryInline') return text(widget, `${left} · ${first.quoi}`, semi(14))
    if (family === 'accessoryCircular') return centeredPair(widget, first.day === today ? 'Auj.' : first.day === today + 1 ? 'Dem.' : `J−${first.day - today}`, first.type === 'Autre' ? '' : first.type)
    text(widget, first.quoi, semi(14))
    text(widget, [left, hour(first.heure)].filter(Boolean).join(', '), plain(13))
    if (second) text(widget, `Puis ${daysLeft(second.day - today).replace('D', 'd').replace('A', 'a')} : ${second.quoi}`, plain(12))
  },
}

// --- Ma régularité -------------------------------------------------------------

/** 1 : noté. 0 : rien de noté ce jour-là. null : pas connu, donc pas dessiné. */
function mark(data, noted, day) {
  if (day > dayNumber(data.jour) || day > today || today - day > KNOWN_DAYS) return null
  return noted.has(day) ? 1 : 0
}
function calendar(parent, data, weeks, cell, gap) {
  const noted = new Set(data.regularite.jours_notes.map(dayNumber))
  const monday = today - weekday(today)
  const size = (count) => count * (cell + gap) - gap
  const draw = new DrawContext()
  draw.size = new Size(size(weeks), size(7))
  draw.opaque = false
  draw.respectScreenScale = true
  for (let w = 0; w < weeks; w++) {
    for (let d = 0; d < 7; d++) {
      const state = mark(data, noted, monday - 7 * (weeks - 1 - w) + d)
      if (state === null) continue
      const path = new Path()
      path.addRoundedRect(new Rect(w * (cell + gap), d * (cell + gap), cell, cell), 3, 3)
      draw.addPath(path)
      draw.setFillColor(state ? SOFT : mint(0.18))
      draw.fillPath()
    }
  }
  const image = parent.addImage(draw.getImage())
  image.imageSize = new Size(size(weeks), size(7))
}
/** Série en cours, sinon jours notés sur la dernière semaine. Jamais un reproche. */
function rhythm(data) {
  const { serie } = data.regularite
  if (serie >= 2) return [serie, 'jours d’affilée']
  if (data.semaine.jours > 0) return [data.semaine.jours, data.semaine.jours > 1 ? 'jours notés sur 7' : 'jour noté sur 7']
  return ['0', 'jour noté sur 7']
}
function lastSevenDays(parent, data, size) {
  const noted = new Set(data.regularite.jours_notes.map(dayNumber))
  const line = row(parent)
  for (let day = today - 6; day <= today; day++) {
    if (day > today - 6) line.addSpacer()
    const state = mark(data, noted, day)
    const cell = column(line, 2)
    text(cell, state === null ? '·' : state ? '●' : '○', plain(size), state === 0 ? mint(0.6) : SOFT)
    text(cell, 'LMMJVSD'[weekday(day)], plain(size - 3), mint(0.8))
  }
}

const regularity = {
  home(widget, data, family) {
    const [count, words] = rhythm(data)
    if (family === 'small') {
      heading(widget, 'Régularité', asOf(data))
      widget.addSpacer()
      text(widget, count, bold(40))
      text(widget, words, semi(14))
      widget.addSpacer()
      lastSevenDays(widget, data, 13)
    } else if (family === 'medium') {
      const body = row(widget)
      const left = column(body)
      heading(left, 'Régularité')
      left.addSpacer()
      text(left, count, bold(40))
      text(left, words, semi(14))
      left.addSpacer()
      text(left, asOf(data) || `Record : ${plural(data.regularite.record, 'jour')}`, plain(13), SOFT)
      calendar(body, data, 10, 13, 4)
    } else {
      heading(widget, 'Régularité', asOf(data))
      widget.addSpacer(6)
      const line = row(widget, 8)
      line.bottomAlignContent()
      text(line, count, bold(36))
      text(line, words, semi(16))
      line.addSpacer()
      text(line, `Record : ${data.regularite.record}`, plain(13), SOFT)
      widget.addSpacer(10)
      calendar(widget, data, 13, 17, 5.5)
      widget.addSpacer()
      const week = data.semaine
      text(widget, ['7 derniers jours : ' + plural(week.exercices, 'exercice'), week.minutes > 0 && duration(week.minutes)].filter(Boolean).join(', '), plain(13), SOFT)
      // Un défi vaut pour sa semaine : le lundi suivant, il attend que Majorant soit ouvert.
      if (dayNumber(data.jour) >= today - weekday(today)) {
        widget.addSpacer(8)
        const goal = row(widget, 10)
        text(goal, data.defi.titre, semi(13), INK, 2)
        goal.addSpacer()
        const done = row(goal)
        done.size = new Size(52, 0)
        done.addSpacer()
        text(done, `${Math.min(data.defi.fait, data.defi.but)} sur ${data.defi.but}`, semi(13), SOFT)
      }
    }
  },
  lock(widget, data, family) {
    const [count, words] = rhythm(data)
    if (family === 'accessoryCircular') return centeredPair(widget, count, 'jours')
    text(widget, `${count} ${words}`, semi(14))
    if (family === 'accessoryRectangular') {
      widget.addSpacer(3)
      lastSevenDays(widget, data, 12)
    }
  },
}

// --- Maîtrise des chapitres ------------------------------------------------------

/** Les chapitres déjà testés d’abord, du plus fragile au plus solide ; puis ceux qui attendent un premier essai. */
const ranked = (data) =>
  data.chapitres
    .filter((c) => c.competences > 0)
    .map((c, i) => ({ ...c, i, known: c.maitrise !== null }))
    .sort((a, b) => b.known - a.known || a.maitrise - b.maitrise || a.i - b.i)
const mastery = (c) => (c.known ? `${c.maitrise} %` : 'pas d’essai')
const sum = (data, key) => data.chapitres.reduce((total, c) => total + c[key], 0)
const toFix = (data) => (data.erreurs > 0 ? `${plural(data.erreurs, 'erreur')} à corriger` : 'Aucune erreur en attente')

function chapterRow(parent, c, detailed) {
  const line = row(parent, 10)
  const words = column(line, 1)
  text(words, c.titre, semi(14))
  if (detailed) text(words, [c.matiere, c.erreurs > 0 && plural(c.erreurs, 'erreur')].filter(Boolean).join(', '), plain(12), SOFT)
  line.addSpacer()
  if (c.known) bar(line, c.maitrise / 100, 64)
  const value = row(line)
  value.size = new Size(c.known ? 40 : 74, 0)
  value.addSpacer()
  text(value, mastery(c), semi(13), c.known ? INK : SOFT)
}

const skills = {
  home(widget, data, family) {
    const list = ranked(data)
    if (list.length === 0) {
      heading(widget, 'Maîtrise')
      widget.addSpacer()
      text(widget, 'Pas encore de compétence', bold(18), INK, 2)
      widget.addSpacer(4)
      text(widget, 'Fais analyser un cours dans Majorant.', plain(13), SOFT, 2)
      widget.addSpacer()
      return
    }
    const solid = sum(data, 'solides')
    const total = sum(data, 'competences')
    if (family === 'small') {
      heading(widget, 'Compétences')
      widget.addSpacer()
      const line = row(widget, 4)
      line.bottomAlignContent()
      text(line, solid, bold(40))
      text(line, `sur ${total}`, semi(15), SOFT)
      line.addSpacer()
      text(widget, solid > 1 ? 'solides' : 'solide', semi(14))
      widget.addSpacer(8)
      bar(widget, solid / total, 122)
      widget.addSpacer()
      text(widget, toFix(data), plain(12), SOFT)
      return
    }
    const count = family === 'medium' ? 3 : 6
    heading(widget, family === 'medium' ? 'À consolider d’abord' : 'Maîtrise des chapitres', asOf(data) || `${solid} sur ${total} solides`)
    if (family === 'medium') {
      for (const c of list.slice(0, count)) {
        widget.addSpacer()
        chapterRow(widget, c, false)
      }
      widget.addSpacer()
      text(widget, toFix(data), plain(12), SOFT)
      return
    }
    for (const c of list.slice(0, count)) {
      widget.addSpacer(11)
      chapterRow(widget, c, true)
    }
    widget.addSpacer()
    text(widget, [list.length > count && `${plural(list.length - count, 'autre chapitre', 'autres chapitres')}`, toFix(data)].filter(Boolean).join(' · '), plain(12), SOFT)
  },
  lock(widget, data, family) {
    const [first] = ranked(data)
    const solid = sum(data, 'solides')
    const total = sum(data, 'competences')
    if (!first) return text(widget, family === 'accessoryCircular' ? '–' : 'Pas encore de compétence', semi(14), INK, 2)
    if (family === 'accessoryCircular') return centeredPair(widget, `${solid}/${total}`, 'solides')
    text(widget, family === 'accessoryInline' ? `${solid} sur ${total} compétences solides` : `Solides : ${solid} sur ${total}`, semi(14))
    if (family === 'accessoryRectangular') {
      text(widget, `${first.titre} : ${mastery(first)}`, plain(13))
      text(widget, toFix(data), plain(12))
    }
  },
}

// --- Assemblage ------------------------------------------------------------------

function centeredPair(widget, value, label) {
  widget.addAccessoryWidgetBackground = true
  for (const [content, font] of [[value, bold(18)], [label, plain(10)]]) {
    if (content === '') continue
    const line = row(widget)
    line.addSpacer()
    text(line, content, font)
    line.addSpacer()
  }
}

function build(kind, family, { data, problem }) {
  const widget = new ListWidget()
  const lock = family.startsWith('accessory')
  // Prochaine lecture dans une demi-heure, ou juste après minuit pour les « J− ».
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 1)
  widget.refreshAfterDate = new Date(Math.min(now.getTime() + REFRESH_MINUTES * 60000, midnight.getTime()))
  if (!lock) {
    widget.backgroundColor = GROUND
    widget.setPadding(PADDING, PADDING, PADDING, PADDING)
  }
  if (!problem) {
    kind[lock ? 'lock' : 'home'](widget, data, family)
  } else if (lock) {
    text(widget, family === 'accessoryCircular' ? '…' : `Majorant : ${problem[0].toLowerCase()}`, semi(13), INK, 2)
  } else {
    heading(widget, 'Majorant')
    widget.addSpacer()
    text(widget, problem[0], bold(18), INK, 2)
    widget.addSpacer(4)
    text(widget, problem[1], plain(13), SOFT, 3)
    widget.addSpacer()
  }
  return widget
}

const loaded = await load()
if (config.runsInWidget || config.runsInAccessoryWidget) {
  const asked = String(args.widgetParameter || '').trim().toLowerCase()
  const kind = asked.startsWith('r') ? regularity : asked.startsWith('m') ? skills : exams
  Script.setWidget(build(kind, config.widgetFamily || 'medium', loaded))
} else {
  const menu = new Alert()
  menu.title = 'Majorant'
  menu.message = loaded.problem ? loaded.problem.join('. ') : 'Quel widget veux-tu voir ?'
  for (const name of ['Prochaines épreuves', 'Ma régularité', 'Maîtrise des chapitres']) menu.addAction(name)
  menu.addCancelAction('Fermer')
  const choice = await menu.presentSheet()
  if (choice >= 0) await build([exams, regularity, skills][choice], 'medium', loaded).presentMedium()
}
Script.complete()
