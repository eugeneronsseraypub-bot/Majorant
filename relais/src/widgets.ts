/**
 * Widgets de l'iPhone, affichés par l'app Scriptable. Ils ne savent pas signer leurs requêtes :
 * chaque appareil peut donc créer un jeton, qui ne lit que ce que les widgets affichent.
 */
import type { WidgetData } from '../../src/domain/relay'
import type { Dossier } from '../../src/planning/dossier'
import { HttpError, sha256, toHex, type Env } from './common'

const fingerprint = async (token: string) => toHex(await sha256(token))

/** Crée le jeton de cet appareil. Un nouveau jeton remplace le précédent, qui cesse aussitôt de marcher. */
export async function createWidgetToken(device: string, env: Env): Promise<{ jeton: string }> {
  const jeton = toHex(crypto.getRandomValues(new Uint8Array(32)))
  await env.DB.prepare('INSERT INTO widgets (appareil, empreinte, cree_le) VALUES (?, ?, ?) ON CONFLICT (appareil) DO UPDATE SET empreinte = excluded.empreinte, cree_le = excluded.cree_le, vu_le = NULL')
    .bind(device, await fingerprint(jeton), new Date().toISOString())
    .run()
  return { jeton }
}

export async function widgetState(device: string, env: Env): Promise<{ widgets: { cree_le: string; vu_le: string | null } | null }> {
  return { widgets: await env.DB.prepare('SELECT cree_le, vu_le FROM widgets WHERE appareil = ?').bind(device).first<{ cree_le: string; vu_le: string | null }>() }
}

export async function stopWidgets(device: string, env: Env): Promise<object> {
  await env.DB.prepare('DELETE FROM widgets WHERE appareil = ?').bind(device).run()
  return {}
}

/** Données des widgets : le dossier de l'appareil qui a créé le jeton, réduit à ce qu'ils affichent. */
export async function readWidgets(request: Request, env: Env): Promise<WidgetData | { envoye_le: null }> {
  const token = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('Authorization') ?? '')?.[1]
  const row = token && (await env.DB.prepare('UPDATE widgets SET vu_le = ? WHERE empreinte = ? RETURNING appareil').bind(new Date().toISOString(), await fingerprint(token)).first<{ appareil: string }>())
  if (!row) throw new HttpError(401, 'Accès des widgets coupé.')
  const sent = await env.DB.prepare('SELECT contenu, maj_le FROM dossiers WHERE appareil = ?').bind(row.appareil).first<{ contenu: string; maj_le: string }>()
  return sent ? widgetData(JSON.parse(sent.contenu) as Dossier, sent.maj_le) : { envoye_le: null }
}

/** Liste explicite : un champ ajouté plus tard au dossier ne part pas dans les widgets. */
function widgetData(d: Omit<Dossier, 'widgets'> & Partial<Pick<Dossier, 'widgets'>>, sentAt: string): WidgetData {
  return {
    envoye_le: sentAt,
    jour: d.aujourdhui,
    echeances: d.echeances.map(({ date, heure, quoi, type, matiere }) => ({ date, heure, quoi, type, matiere })),
    regularite: { jours_notes: d.regularite.jours_notes, serie: d.regularite.serie, record: d.regularite.record },
    semaine: { jours: d.semaine.activeDays, exercices: d.semaine.attempts, seul: d.semaine.alone, minutes: d.semaine.minutes },
    defi: { titre: d.semaine.defi.title, fait: d.semaine.defi.done, but: d.semaine.defi.goal },
    chapitres: d.chapitres.map((c) => ({
      titre: c.titre,
      matiere: c.matiere,
      maitrise: c.maitrise_pct,
      competences: c.competences.length,
      testees: c.competences.filter((s) => s.essais > 0).length,
      solides: c.competences.filter((s) => s.niveau === 'Solide' || s.niveau === 'Maîtrisée').length,
      erreurs: d.erreurs_en_cours.filter((e) => e.chapitre === c.titre).length,
    })),
    erreurs: d.erreurs_en_cours.length,
    // Absents tant que l'iPhone n'a pas ouvert la version de Majorant qui les envoie.
    jours: d.widgets?.jours.map(({ date, mission, minutes_faites, minutes_restantes, mots, citation }) => ({ date, mission, minutes_faites, minutes_restantes, mots, citation: citation ?? null })) ?? null,
    progression: d.widgets?.progression ?? null,
  }
}
