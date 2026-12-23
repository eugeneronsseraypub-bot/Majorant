/**
 * La citation du widget : une par jour, courte, choisie selon ce qui se passe pour l'étudiant.
 * Auteurs du domaine public, phrase et source réelles ; les textes étrangers sont traduits ici.
 * `jarvis` est écrit pour cette citation : ce qu'elle change aujourd'hui, pas un slogan.
 * Rien de ce qu'il a confié n'y paraît, sauf son but : l'écran peut être vu par d'autres. Fonctions pures.
 */
import { daysBetween, type ISODate } from '../domain/dates'
import type { Workspace } from '../domain/schema'
import { aboutOf, factOf, formOn } from '../pedagogy/acquaintance'
import { streak, weekRecap } from '../pedagogy/mascot'
import { isProof } from '../pedagogy/mastery'

/** Au-delà, la phrase serait coupée dans le widget. */
export const QUOTE_MAX = 95
export const LINE_MAX = 64

export const quoteThemes = ['commencer', 'resister', 'epreuve', 'elan', 'souffler', 'sens'] as const
export type QuoteTheme = (typeof quoteThemes)[number]

export interface Quote {
  texte: string
  auteur: string
  /** Œuvre et passage : pour vérifier, pas pour l'écran. */
  source: string
  jarvis: string
  /** Phrase de Jarvis quand l'étudiant a donné son but et qu'il tient sur la ligne. */
  avecBut?: (but: string) => string
}

export const quotes: Record<QuoteTheme, Quote[]> = {
  commencer: [
    { texte: 'C’est parce que nous n’osons pas que les choses sont difficiles.', auteur: 'Sénèque', source: 'Lettres à Lucilius, 104, 26', jarvis: 'Ouvre l’énoncé avant de décider qu’il est dur.' },
    { texte: 'Commencer, c’est avoir fait la moitié. Ose penser : commence.', auteur: 'Horace', source: 'Épîtres, I, 2, 40', jarvis: 'La moitié dont il parle dure cinq minutes.' },
    { texte: 'Pendant qu’on la remet à plus tard, la vie passe.', auteur: 'Sénèque', source: 'Lettres à Lucilius, 1', jarvis: 'Qu’est-ce qui te soulagerait, une fois commencé ?' },
    { texte: 'Au commencement était l’action.', auteur: 'Goethe', source: 'Faust, première partie', jarvis: 'L’envie vient souvent après la première ligne, pas avant.' },
    { texte: 'Le matin, quand il t’en coûte de te lever, pense : je me lève pour faire mon œuvre.', auteur: 'Marc Aurèle', source: 'Pensées, V, 1', jarvis: 'Même un empereur négociait avec sa couette.' },
    { texte: 'Ne te trouble pas en imaginant ta vie entière d’un seul coup.', auteur: 'Marc Aurèle', source: 'Pensées, VIII, 36', jarvis: 'Pas l’année : cette page. Pas la page : cette ligne.' },
    { texte: 'Le vent se lève !… Il faut tenter de vivre !', auteur: 'Paul Valéry', source: 'Le Cimetière marin', jarvis: 'Tenter suffit. Personne n’a dit réussir du premier coup.' },
  ],
  resister: [
    { texte: 'Ce qui barrait la route devient la route.', auteur: 'Marc Aurèle', source: 'Pensées, V, 20', jarvis: 'L’endroit où tu bloques te montre quoi apprendre.' },
    { texte: 'Diviser chacune des difficultés […] en autant de parcelles qu’il se pourrait.', auteur: 'Descartes', source: 'Discours de la méthode, II', jarvis: 'Quel est le plus petit morceau que tu sais déjà faire ?' },
    { texte: 'Il faut porter encore en soi un chaos pour mettre au monde une étoile dansante.', auteur: 'Nietzsche', source: 'Ainsi parlait Zarathoustra, prologue, 5', jarvis: 'Ton brouillon a le droit d’être un chaos. C’est son métier.' },
    { texte: 'Essayez d’aimer les questions elles-mêmes.', auteur: 'Rilke', source: 'Lettres à un jeune poète, 16 juillet 1903', jarvis: 'Ne pas savoir encore, c’est déjà être en train de chercher.' },
    { texte: 'Vingt fois sur le métier remettez votre ouvrage.', auteur: 'Boileau', source: 'L’Art poétique, chant I', jarvis: 'La deuxième fois est la plus courageuse des vingt.' },
    { texte: 'Si tu n’espères pas l’inespéré, tu ne le trouveras pas.', auteur: 'Héraclite', source: 'fragment 18', jarvis: 'Une preuve paraît impossible jusqu’à la ligne qui l’ouvre.' },
    { texte: 'La patience est l’art d’espérer.', auteur: 'Vauvenargues', source: 'Réflexions et maximes, 1746', jarvis: 'Comprendre lentement, ce n’est pas être en retard.' },
  ],
  epreuve: [
    { texte: 'Nous souffrons plus souvent de l’idée des choses que des choses.', auteur: 'Sénèque', source: 'Lettres à Lucilius, 13, 4', jarvis: 'Le sujet que tu imagines est souvent pire que le vrai.' },
    { texte: 'Le hasard ne favorise que les esprits préparés.', auteur: 'Pasteur', source: 'Discours de Douai, 7 décembre 1854', jarvis: 'Un point de plus ce soir, et la chance a une adresse.' },
    { texte: 'Ils peuvent, parce qu’ils croient pouvoir.', auteur: 'Virgile', source: 'Énéide, V, 231', jarvis: 'Commence par ce que tu sais faire. Le reste suit mieux.' },
    { texte: 'Quand je danse, je danse ; quand je dors, je dors.', auteur: 'Montaigne', source: 'Essais, III, 13', jarvis: 'Quand tu révises, révise. Et cette nuit, dors.' },
    { texte: 'Ce que l’on conçoit bien s’énonce clairement.', auteur: 'Boileau', source: 'L’Art poétique, chant I', jarvis: 'Explique-le à voix haute : le trou s’entendra tout de suite.' },
    { texte: 'Ce qui trouble les hommes, ce ne sont pas les choses, mais leurs opinions sur les choses.', auteur: 'Épictète', source: 'Manuel, V', jarvis: 'Une note mesure une copie. Jamais une personne.' },
    { texte: 'Ce n’est pas assez d’avoir l’esprit bon, mais le principal est de l’appliquer bien.', auteur: 'Descartes', source: 'Discours de la méthode, I', jarvis: 'Lis l’énoncé deux fois. Beaucoup de points sont déjà là.' },
  ],
  elan: [
    { texte: 'On ne remarque jamais ce qui a été fait ; on ne voit que ce qui reste à faire.', auteur: 'Marie Curie', source: 'lettre à son frère, mars 1894', jarvis: 'Alors regarde une minute derrière toi. J’ai gardé la trace.' },
    { texte: 'C’est par la logique qu’on démontre, c’est par l’intuition qu’on invente.', auteur: 'Henri Poincaré', source: 'Science et méthode, livre II', jarvis: 'Ton intuition, c’est tout ce que tu as déjà cherché.' },
    { texte: 'Si j’ai vu plus loin, c’est en montant sur les épaules de géants.', auteur: 'Newton', source: 'lettre à Hooke, 5 février 1675', jarvis: 'Chaque théorème compris te fait monter d’un cran.' },
    { texte: 'Ce n’est pas de savoir, mais d’apprendre, qui donne la plus grande joie.', auteur: 'Gauss', source: 'lettre à Bolyai, 2 septembre 1808', jarvis: 'Tu te rappelles la dernière fois où ça s’est débloqué ?' },
    { texte: 'Ceux qui ne marchent que fort lentement peuvent avancer beaucoup davantage […].', auteur: 'Descartes', source: 'Discours de la méthode, I', jarvis: 'Sa condition : garder le bon chemin. Tu y es.' },
    { texte: 'Deviens qui tu es, quand tu l’auras appris.', auteur: 'Pindare', source: 'Pythiques, II, 72', jarvis: 'Tu te découvres aussi dans ce que tu travailles.' },
    { texte: 'Les grandes pensées viennent du cœur.', auteur: 'Vauvenargues', source: 'Réflexions et maximes, 1746', jarvis: 'La rigueur passe ensuite, pour vérifier.' },
  ],
  souffler: [
    { texte: 'Il faut donner du relâche à l’esprit : reposé, il se relèvera meilleur.', auteur: 'Sénèque', source: 'De la tranquillité de l’âme, 17, 5', jarvis: 'Te reposer fait partie du travail. C’est écrit.' },
    { texte: 'Je ne peins pas l’être. Je peins le passage.', auteur: 'Montaigne', source: 'Essais, III, 2', jarvis: 'Une journée n’est pas un portrait de toi.' },
    { texte: 'La pensée n’est qu’un éclair au milieu d’une longue nuit. Mais c’est cet éclair qui est tout.', auteur: 'Henri Poincaré', source: 'La Valeur de la science, XI', jarvis: 'Une seule idée claire, et la journée est gagnée.' },
    { texte: 'L’homme n’est qu’un roseau, le plus faible de la nature ; mais c’est un roseau pensant.', auteur: 'Pascal', source: 'Pensées', jarvis: 'Plier un peu n’a jamais empêché de penser grand.' },
    { texte: 'Plus de choses nous effraient qu’il n’y en a qui nous écrasent.', auteur: 'Sénèque', source: 'Lettres à Lucilius, 13, 4', jarvis: 'Écris ce qui t’inquiète. Sur le papier, ça rétrécit.' },
  ],
  sens: [
    { texte: 'Qui a un pourquoi dans la vie supporte presque tous les comment.', auteur: 'Nietzsche', source: 'Crépuscule des idoles, Maximes et traits, 12', jarvis: 'Et toi, ton pourquoi ? Raconte-le-moi dans Majorant.', avecBut: (but) => `Ton pourquoi à toi : ${but}.` },
    { texte: 'L’esprit n’est pas un vase à remplir, mais un bois à enflammer.', auteur: 'Plutarque', source: 'Comment écouter, 48 C', jarvis: 'Cherche ce qui t’étonne dans le cours, pas que ce qui tombe.' },
    { texte: 'Nous devons savoir. Nous saurons.', auteur: 'David Hilbert', source: 'discours de Königsberg, 8 septembre 1930', jarvis: 'Entre les deux phrases, il y a « je ne sais pas encore ».' },
    { texte: 'Travaillons donc à bien penser.', auteur: 'Pascal', source: 'Pensées', jarvis: 'Il n’a pas dit vite. Il a dit bien.' },
    { texte: 'Aucun vent n’est favorable à qui ne sait pas vers quel port il va.', auteur: 'Sénèque', source: 'Lettres à Lucilius, 71, 3', jarvis: 'Pour aujourd’hui, un port suffit : une question à résoudre.', avecBut: (but) => `Ton port : ${but}. Garde le cap.` },
    { texte: 'L’univers est écrit dans la langue mathématique.', auteur: 'Galilée', source: 'L’Essayeur, 6', jarvis: 'Tu apprends à lire le monde dans le texte.' },
    { texte: 'Une accumulation de faits n’est pas plus une science qu’un tas de pierres n’est une maison.', auteur: 'Henri Poincaré', source: 'La Science et l’Hypothèse, IX', jarvis: 'Ce théorème, il te sert à construire quoi ?' },
  ],
}

const FORCED_EXAM_DAYS = 2
const EXAM_DAYS = 10
const RECENT_DAYS = 7

/** Thèmes qui parlent à l'étudiant ce jour-là. Un jour difficile ou une épreuve toute proche passe seul. */
export function themesFor(ws: Workspace, date: ISODate): QuoteTheme[] {
  const form = formOn(aboutOf(ws), date)
  if (form === 'a_plat' || form === 'stress') return ['souffler']
  const exam = Math.min(...ws.deadlines.filter((d) => d.kind !== 'autre' && d.date >= date).map((d) => daysBetween(date, d.date)))
  if (exam <= FORCED_EXAM_DAYS) return ['epreuve']
  // Seulement la veille et avant : noter un exercice ne change pas la citation en cours de journée.
  const before = { ...ws, attempts: ws.attempts.filter((a) => a.date < date) }
  const last = [...before.attempts].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)
  const themes: (QuoteTheme | false)[] = [
    Boolean(last && !isProof(last) && daysBetween(last.date, date) <= RECENT_DAYS) && 'resister',
    exam <= EXAM_DAYS && 'epreuve',
    (streak(before, date) >= 2 || weekRecap(before, date).skillsUp > 0) && 'elan',
    // Se mettre au travail est ce qu'il dit trouver le plus dur : ce thème revient toujours.
    'commencer',
    'sens',
  ]
  return themes.filter((t): t is QuoteTheme => t !== false)
}

export interface DayQuote { texte: string; auteur: string; jarvis: string }

/** Une citation par jour : dans un même thème, elle ne revient qu'après toutes les autres. */
export function quoteFor(ws: Workspace, date: ISODate): DayQuote {
  const day = Math.abs(daysBetween('2026-01-05', date))
  const themes = themesFor(ws, date)
  const pool = quotes[themes[day % themes.length]!]
  const { texte, auteur, jarvis, avecBut } = pool[day % pool.length]!
  const goal = factOf(aboutOf(ws), 'but')?.replace(/[.!\s]+$/, '')
  const own = goal && avecBut ? avecBut(goal) : null
  return { texte, auteur, jarvis: own && own.length <= LINE_MAX ? own : jarvis }
}
