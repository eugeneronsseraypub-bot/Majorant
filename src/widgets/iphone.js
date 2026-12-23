// Majorant : widgets de l’iPhone. Colle ce script entier dans l’app Scriptable.
// Il contient ton accès en lecture : garde-le pour toi. Pour le couper : Majorant, Réglages, Widgets de l’iPhone.
//
// Un seul script pour tous les widgets. Le champ « Parameter » du widget choisit lequel :
//   bonjour      le robot et la date (taille moyenne)
//   mission      ta mission du jour (moyenne)
//   progression  maîtrise des chapitres commencés (petite)
//   echeance     la prochaine échéance (petite)
//   citation     une citation par jour, choisie pour toi (moyenne)
//   epreuves     prochaines épreuves
//   regularite   jours où quelque chose est noté
//   maitrise     maîtrise des chapitres

const ADDRESS = '__ADRESSE__'
const TOKEN = '__JETON__'
const IMAGES = __IMAGES__

// Palette « Terre cuite » de Majorant : corail pour ce qui approche, sauge pour ce qui est acquis.
const GROUND = new Color('#1A0F0C')
const INK = new Color('#FFF3EA')
const SOFT = new Color('#F3CDBB')
const CORAL = new Color('#FFA57F')
const SAGE = new Color('#B4E08A')
const ORANGE = new Color('#FF9A3D')
const cream = (opacity) => new Color('#FFE5D3', opacity)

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
/** Plusieurs lignes, jamais coupées : les lettres rétrécissent si la place manque. */
function fitted(parent, value, font, color, lines) {
  text(parent, value, font, color, lines).minimumScaleFactor = 0.6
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
function heading(parent, title, aside, jarvis = false) {
  const line = row(parent, 6)
  if (jarvis) drawJarvis(line, 25)
  text(line, title, semi(13), SOFT)
  line.addSpacer()
  if (aside) text(line, aside, plain(12), cream(0.85))
}
const mainHeading = (parent, title, aside) => heading(parent, title, aside, true)

/** Remplit une forme : ['M', x, y], ['L', x, y] ou ['C', x1, y1, x2, y2, x, y], à l’échelle `k` depuis (left, top). */
function fillShape(draw, color, steps, k = 1, left = 0, top = 0) {
  const at = (x, y) => new Point((x - left) * k, (y - top) * k)
  const path = new Path()
  for (const [kind, ...n] of steps) {
    if (kind === 'M') path.move(at(n[0], n[1]))
    else if (kind === 'L') path.addLine(at(n[0], n[1]))
    else path.addCurve(at(n[4], n[5]), at(n[0], n[1]), at(n[2], n[3]))
  }
  path.closeSubpath()
  draw.addPath(path)
  draw.setFillColor(color)
  draw.fillPath()
}
function canvas(width, height, opaque) {
  const draw = new DrawContext()
  draw.size = new Size(width, height)
  draw.opaque = opaque
  draw.respectScreenScale = true
  return draw
}

/** Le casque de Jarvis, comme dans l’onglet de Majorant. */
function drawJarvis(parent, width) {
  const k = width / 158
  const height = k * 105
  const draw = canvas(width, height, false)
  const oval = (color, x, y, rx, ry) => {
    draw.setFillColor(color)
    draw.fillEllipse(new Rect((x - rx - 41) * k, (y - ry - 32) * k, 2 * rx * k, 2 * ry * k))
  }
  oval(new Color('#C4694D'), 54, 86, 13, 22)
  oval(new Color('#C4694D'), 186, 86, 13, 22)
  fillShape(draw, new Color('#FFF1E8'), [['M', 120, 32], ['C', 163, 32, 185, 52, 185, 87], ['C', 185, 121, 163, 137, 120, 137], ['C', 77, 137, 55, 121, 55, 87], ['C', 55, 52, 77, 32, 120, 32]], k, 41, 32)
  fillShape(draw, new Color('#26110C'), [['M', 120, 50], ['C', 154, 50, 171, 62, 171, 87], ['C', 171, 112, 154, 122, 120, 122], ['C', 86, 122, 69, 112, 69, 87], ['C', 69, 62, 86, 50, 120, 50]], k, 41, 32)
  oval(new Color('#FFC685'), 99, 86, 9, 13)
  oval(new Color('#FFC685'), 141, 86, 9, 13)
  const image = parent.addImage(draw.getImage())
  image.imageSize = new Size(width, height)
}

/** Fond : le soir sur les montagnes. Les crêtes restent sombres, le texte se lit partout. */
function backdrop(family) {
  const [width, height] = family === 'small' ? [158, 158] : family === 'medium' ? [338, 158] : [338, 354]
  const draw = canvas(width, height, true)
  const top = [26, 15, 12]
  const bottom = [156, 66, 41]
  const bands = height / 2
  for (let i = 0; i < bands; i++) {
    const t = (i / (bands - 1)) ** 1.4
    draw.setFillColor(new Color('#' + top.map((from, c) => Math.round(from + (bottom[c] - from) * t).toString(16).padStart(2, '0')).join('')))
    // Chaque bande descend jusqu’en bas : aucune couture entre deux.
    draw.fillRect(new Rect(0, (height * i) / bands, width, height))
  }
  // Étoiles, en haut à droite : jamais sous un grand chiffre.
  draw.setFillColor(cream(0.5))
  for (const [x, y, r] of [[0.58, 9, 0.8], [0.71, 26, 1], [0.86, 8, 0.7], [0.95, 38, 0.9], [0.8, 48, 0.7]]) draw.fillEllipse(new Rect(width * x - r, y - r, 2 * r, 2 * r))
  const ridge = (color, points) => fillShape(draw, new Color(color), [['M', 0, height], ...points.map(([x, up]) => ['L', width * x, height - up]), ['L', width, height]])
  const hill = (color, a, b, c) =>
    fillShape(draw, new Color(color), [['M', 0, height], ['L', 0, height - a], ['C', width * 0.2, height - a - 14, width * 0.35, height - b, width * 0.5, height - b], ['C', width * 0.7, height - b, width * 0.8, height - c - 12, width, height - c], ['L', width, height]])
  ridge('#6E2B1C', [[0, 34], [0.12, 54], [0.22, 40], [0.38, 70], [0.52, 44], [0.64, 60], [0.78, 38], [0.9, 58], [1, 42]])
  hill('#451B14', 30, 26, 34)
  hill('#2A120E', 12, 18, 14)
  return draw.getImage()
}
function bar(parent, share, width, height = 6, color = SAGE) {
  const draw = canvas(width, height, false)
  const strip = (length, color) => {
    const path = new Path()
    path.addRoundedRect(new Rect(0, 0, length, height), height / 2, height / 2)
    draw.addPath(path)
    draw.setFillColor(color)
    draw.fillPath()
  }
  strip(width, cream(0.2))
  if (share > 0) strip(Math.max(height, width * Math.min(1, share)), color)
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
  text(parent, daysLeft(left), bold(left === 0 ? size * 0.6 : left === 1 ? size * 0.75 : size), CORAL)
  parent.addSpacer(4)
  text(parent, exam.quoi, semi(15), INK, lines)
  parent.addSpacer(2)
  text(parent, when(exam), plain(13), SOFT)
}
function examRow(parent, exam) {
  const line = row(parent, 10)
  const badge = row(line)
  badge.size = new Size(42, 24)
  badge.backgroundColor = new Color('#FFA57F', 0.2)
  badge.cornerRadius = 7
  text(badge, exam.day === today ? 'Auj.' : exam.day === today + 1 ? 'Dem.' : `J−${exam.day - today}`, semi(13), new Color('#FFC4A6'))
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
    centered('LMMJVSD'[weekday(today + i)], plain(10), cream(0.75))
    centered(parts(today + i).getUTCDate(), busy ? bold(13) : plain(13), busy ? INK : cream(0.75))
    centered('●', plain(7), busy ? CORAL : cream(0))
  }
}

const exams = {
  home(widget, data, family) {
    const list = upcoming(data)
    if (list.length === 0) {
      mainHeading(widget, 'Épreuves')
      widget.addSpacer()
      text(widget, 'Rien de prévu', bold(20), INK, 2)
      widget.addSpacer(4)
      text(widget, 'Dans les 30 jours notés.', plain(13), SOFT, 2)
      widget.addSpacer()
      return
    }
    if (family === 'small') {
      mainHeading(widget, list[0].type === 'Autre' ? 'Échéance' : list[0].type)
      widget.addSpacer()
      nextExam(widget, list[0], 34, 2)
    } else if (family === 'medium') {
      const body = row(widget, 12)
      body.topAlignContent()
      const left = column(body)
      left.size = new Size(114, 0)
      mainHeading(left, 'Prochaine')
      left.addSpacer(9)
      nextExam(left, list[0], 34, 2)
      const right = column(body, 8)
      heading(right, 'Ensuite')
      for (const exam of list.slice(1, 4)) examRow(right, exam)
      if (list.length === 1) text(right, 'Rien d’autre de prévu.', plain(13), SOFT, 2)
      right.addSpacer()
    } else {
      mainHeading(widget, 'Prochaine épreuve', asOf(data))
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
  const draw = canvas(size(weeks), size(7), false)
  for (let w = 0; w < weeks; w++) {
    for (let d = 0; d < 7; d++) {
      const state = mark(data, noted, monday - 7 * (weeks - 1 - w) + d)
      if (state === null) continue
      const path = new Path()
      path.addRoundedRect(new Rect(w * (cell + gap), d * (cell + gap), cell, cell), 3, 3)
      draw.addPath(path)
      draw.setFillColor(state ? SAGE : cream(0.16))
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
    text(cell, state === null ? '·' : state ? '●' : '○', plain(size), state === 0 ? cream(0.65) : state ? SAGE : SOFT)
    text(cell, 'LMMJVSD'[weekday(day)], plain(size - 3), cream(0.85))
  }
}

const regularity = {
  home(widget, data, family) {
    const [count, words] = rhythm(data)
    if (family === 'small') {
      mainHeading(widget, 'Régularité', asOf(data))
      widget.addSpacer()
      text(widget, count, bold(40))
      text(widget, words, semi(14))
      widget.addSpacer()
      lastSevenDays(widget, data, 13)
    } else if (family === 'medium') {
      const body = row(widget)
      const left = column(body)
      mainHeading(left, 'Régularité')
      left.addSpacer()
      text(left, count, bold(40))
      text(left, words, semi(14))
      left.addSpacer()
      text(left, asOf(data) || `Record : ${plural(data.regularite.record, 'jour')}`, plain(13), SOFT)
      calendar(body, data, 10, 13, 4)
    } else {
      mainHeading(widget, 'Régularité', asOf(data))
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
      mainHeading(widget, 'Maîtrise')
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
      mainHeading(widget, 'Compétences')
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
    mainHeading(widget, family === 'medium' ? 'À consolider d’abord' : 'Maîtrise des chapitres', asOf(data) || `${solid} sur ${total} solides`)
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

// --- Les cinq widgets au robot ------------------------------------------------------

const LONG_DAYS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi']
const LONG_MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const longDate = () => `${LONG_DAYS[now.getDay()]} ${now.getDate() === 1 ? '1er' : now.getDate()} ${LONG_MONTHS[now.getMonth()]}`
/** Prévu d’avance par Majorant ; rien au-delà de deux jours sans l’ouvrir. */
const dayOf = (data) => (data.jours || []).find((d) => dayNumber(d.date) === today)
const STALE = 'Ouvre Majorant : je n’ai plus de nouvelles récentes.'

function symbol(parent, name, size, color = ORANGE) {
  const image = parent.addImage(SFSymbol.named(name).image)
  image.imageSize = new Size(size, size)
  image.tintColor = color
}
function titled(parent, icon, title, color = SOFT) {
  const line = row(parent, 6)
  symbol(line, icon, 17)
  text(line, title, semi(13), color)
}
/** Anneau du travail noté aujourd’hui ; au milieu, les minutes. */
function ring(parent, done, total, size) {
  const thick = 8
  const middle = size / 2
  const radius = middle - thick / 2
  const box = parent.addStack()
  box.size = new Size(size, size)
  box.layoutVertically()
  const draw = canvas(size, size, false)
  const at = (angle, r) => [middle + r * Math.sin(angle), middle - r * Math.cos(angle)]
  const arc = (share, color) => {
    const end = share * 2 * Math.PI
    const steps = 72
    const edge = (r) => Array.from({ length: steps + 1 }, (_, i) => at((end * i) / steps, r))
    const points = [...edge(middle), ...edge(middle - thick).reverse()]
    fillShape(draw, color, points.map(([x, y], i) => [i ? 'L' : 'M', x, y]))
    if (share < 1) for (const angle of [0, end]) {
      const [x, y] = at(angle, radius)
      draw.fillEllipse(new Rect(x - thick / 2, y - thick / 2, thick, thick))
    }
  }
  arc(1, new Color('#5B443B'))
  if (done > 0 && total > 0) arc(Math.min(1, done / total), ORANGE)
  box.backgroundImage = draw.getImage()
  box.addSpacer()
  for (const [value, font, color] of [[done, bold(20), INK], [`/ ${total} min`, plain(10), SOFT]]) {
    const line = row(box)
    line.size = new Size(size, 0)
    line.addSpacer()
    text(line, value, font, color)
    line.addSpacer()
  }
  box.addSpacer()
}

const hello = {
  image: 'bonjour',
  home(widget, data, family) {
    widget.addSpacer()
    text(widget, longDate(), semi(13), SOFT)
    widget.addSpacer(2)
    text(widget, now.getHours() >= 18 || now.getHours() < 5 ? 'Bonsoir !' : 'Bonjour !', bold(family === 'small' ? 24 : 32))
    widget.addSpacer(2)
    text(widget, 'On avance ? 💪', plain(15), SOFT)
    widget.addSpacer()
  },
  lock: (widget) => text(widget, longDate(), semi(14)),
}

const mission = {
  image: 'mission',
  home(widget, data, family) {
    const day = dayOf(data)
    const first = day && day.mission
    titled(widget, 'target', 'Mission du jour', ORANGE)
    widget.addSpacer()
    const body = row(widget, 10)
    const words = column(body, 4)
    text(words, first ? first.quoi : day ? 'Rien de prévu aujourd’hui' : 'Mission inconnue', bold(family === 'small' ? 15 : 18), INK, family === 'large' ? 4 : 2)
    if (first) {
      const line = row(words, 5)
      symbol(line, 'clock', 13, SOFT)
      text(line, [duration(first.minutes), family !== 'small' && first.matiere].filter(Boolean).join(' • '), plain(13), SOFT)
    } else if (!day) text(words, 'Ouvre Majorant pour la recevoir.', plain(13), SOFT, 2)
    body.addSpacer()
    const total = day ? day.minutes_faites + day.minutes_restantes : 0
    if (family !== 'small' && total > 0) ring(body, day.minutes_faites, total, 70)
    widget.addSpacer()
    // Pas de faux bouton : iOS n’ouvre pas Majorant depuis un widget.
    if (family === 'small') return
    const band = row(widget)
    band.backgroundColor = new Color('#BF5A0C')
    band.cornerRadius = 13
    band.size = new Size(0, 26)
    band.addSpacer()
    text(band, first ? 'À lancer dans Majorant' : 'À voir dans Majorant', semi(13), new Color('#FFFFFF'))
    band.addSpacer()
  },
  lock(widget, data, family) {
    const day = dayOf(data)
    const first = day && day.mission
    if (family === 'accessoryCircular') return centeredPair(widget, first ? first.minutes : '–', first ? 'min' : '')
    text(widget, first ? first.quoi : day ? 'Rien de prévu aujourd’hui' : 'Mission : ouvre Majorant', semi(14), INK, family === 'accessoryInline' ? 1 : 2)
    if (first && family === 'accessoryRectangular') text(widget, [duration(first.minutes), first.matiere].filter(Boolean).join(' • '), plain(12))
  },
}

const points = (n) => (n === 0 ? 'Stable cette semaine' : `${n > 0 ? '+' : '−'}${plural(Math.abs(n), 'point')} en 7 jours`)
const progress = {
  image: 'progression',
  small: true,
  home(widget, data, family) {
    const p = data.progression
    titled(widget, 'chart.bar.fill', 'Ma progression')
    widget.addSpacer()
    text(widget, p ? `${p.pct} %` : 'À venir', bold(p ? 34 : 24))
    widget.addSpacer(6)
    bar(widget, p ? p.pct / 100 : 0, family === 'small' ? 122 : 300, 8, ORANGE)
    widget.addSpacer(8)
    text(widget, p ? asOf(data) || points(p.semaine) : 'Dès ton premier exercice noté', plain(12), SOFT, 2)
    widget.addSpacer()
  },
  lock(widget, data, family) {
    const p = data.progression
    if (family === 'accessoryCircular') return centeredPair(widget, p ? `${p.pct}%` : '–', 'maîtrise')
    text(widget, p ? `Maîtrise : ${p.pct} %` : 'Pas encore d’exercice noté', semi(14))
    if (p && family === 'accessoryRectangular') text(widget, points(p.semaine), plain(12))
  },
}

const nextDate = {
  image: 'echeance',
  small: true,
  home(widget, data) {
    const [first] = upcoming(data)
    titled(widget, 'calendar', 'Échéance')
    widget.addSpacer()
    if (first) {
      const left = first.day - today
      text(widget, daysLeft(left), bold(left === 0 ? 21 : left === 1 ? 26 : 34))
      widget.addSpacer(4)
      text(widget, first.quoi, semi(14), INK, 2)
      widget.addSpacer(2)
      text(widget, when(first), plain(12), SOFT)
    } else {
      text(widget, 'Rien de prévu', bold(18), INK, 2)
      widget.addSpacer(4)
      text(widget, 'Dans les 30 jours notés.', plain(12), SOFT, 2)
    }
    widget.addSpacer()
  },
  lock: (widget, data, family) => exams.lock(widget, data, family),
}

/** La citation du jour, en entier : les lettres suivent sa longueur, et rétrécissent plutôt que de couper. */
const quoteOf = (day) => (day ? day.citation || { texte: day.mots[0], auteur: '', jarvis: '' } : { texte: STALE, auteur: '', jarvis: '' })
const quote = {
  image: 'citation',
  home(widget, data, family) {
    const { texte, auteur, jarvis } = quoteOf(dayOf(data))
    const small = family === 'small'
    const words = column(row(widget), 5)
    if (!small) words.size = new Size(206, 0)
    symbol(words, 'quote.opening', 14)
    const size = family === 'large' ? 20 : texte.length > 64 ? (small ? 12 : 14) : small ? 14 : 16
    fitted(words, texte, semi(size), INK, small ? 7 : family === 'large' ? 8 : 4)
    if (auteur) text(words, auteur, plain(12), ORANGE)
    widget.addSpacer()
    if (!jarvis || small) return
    const said = column(row(widget))
    said.size = new Size(206, 0)
    fitted(said, jarvis, Font.italicSystemFont(12), SOFT, 2)
  },
  lock(widget, data, family) {
    if (family === 'accessoryCircular') return centeredPair(widget, 'J', 'Jarvis')
    const { texte, auteur } = quoteOf(dayOf(data))
    if (family === 'accessoryInline') return text(widget, texte, plain(12), INK)
    fitted(widget, texte, semi(12), INK, 4)
    if (auteur && texte.length <= 64) text(widget, auteur, plain(11))
  },
}

/** Mot du champ « Parameter », nom dans le menu, dessin. Un mot vide donne le premier. */
const KINDS = [
  ['epreuves', 'Prochaines épreuves', exams],
  ['regularite', 'Ma régularité', regularity],
  ['maitrise', 'Maîtrise des chapitres', skills],
  ['bonjour', 'Bonjour', hello],
  ['mission', 'Mission du jour', mission],
  ['progression', 'Ma progression', progress],
  ['echeance', 'Prochaine échéance', nextDate],
  ['citation', 'Citation du jour', quote],
]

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
    // En petit, le robot et la montagne seraient coupés : fond uni.
    const image = family === 'small' && !kind.small ? 'echeance' : kind.image
    widget.backgroundImage = kind.image && !problem ? Image.fromData(Data.fromBase64String(IMAGES[image])) : backdrop(family)
    widget.setPadding(PADDING, PADDING, PADDING, PADDING)
  }
  if (!problem) {
    kind[lock ? 'lock' : 'home'](widget, data, family)
  } else if (lock) {
    text(widget, family === 'accessoryCircular' ? '…' : `Majorant : ${problem[0].toLowerCase()}`, semi(13), INK, 2)
  } else {
    mainHeading(widget, 'Majorant')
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
  const asked = String(args.widgetParameter || '').trim().toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')
  const kind = (KINDS.find(([word]) => asked && (asked.startsWith(word) || word.startsWith(asked))) || KINDS[0])[2]
  Script.setWidget(build(kind, config.widgetFamily || 'medium', loaded))
} else {
  const menu = new Alert()
  menu.title = 'Majorant'
  menu.message = loaded.problem ? loaded.problem.join('. ') : 'Quel widget veux-tu voir ?'
  for (const [, name] of KINDS) menu.addAction(name)
  menu.addCancelAction('Fermer')
  const choice = await menu.presentSheet()
  if (choice >= 0) {
    const [, , kind] = KINDS[choice]
    if (kind.small) await build(kind, 'small', loaded).presentSmall()
    else await build(kind, 'medium', loaded).presentMedium()
  }
}
Script.complete()
