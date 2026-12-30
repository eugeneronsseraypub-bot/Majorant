/**
 * Comment travailler : une consigne courte par activité, fondée sur les méthodes les
 * mieux établies (rappel actif, espacement, alternance, correction de ses erreurs).
 */
import type { AttemptStage, ErrorEntry, Task } from '../domain/schema'

export const RECALL_METHOD = 'Cours fermé, écris chaque point de mémoire, puis compare mot à mot.'
export const CHAPTER_METHOD = 'Feuille blanche : écris le plan et les énoncés du chapitre, puis complète avec le cours.'
export const ERROR_METHOD = 'Refais sans regarder ta correction, puis nomme ce que tu changes.'
/** Transmis à Claude quand il choisit ou écrit un exercice. */
export const WANTED_LEVEL = 'Niveau voulu : fins de TD, annales de DS, puis hors programme. Ni question de cours ni application directe, sauf s’il vient de bloquer. Un exercice que tu écris vaut au moins une fin de TD ; s’il sort du programme, son titre commence par « Hors programme ».'
export const FINAL_METHOD = 'Comme en devoir : seul, sans cours, au chrono. Rédige tout, même incomplet.'
export const EXPLAIN_METHOD = 'Dis d’abord la ligne où tu bloques, avec tes mots.'

export const VARIANT_METHOD = 'Corrigé fermé : mêmes étapes, autres valeurs. Tout seul, jusqu’au bout.'
/** Ce que l'étudiant voit de sa demande, puis ce que Claude reçoit en plus de l'exercice. */
export const VARIANT_QUESTION = 'Explique-moi ce corrigé étape par étape, puis donne-moi le même exercice avec d’autres valeurs.'
export const VARIANT_REQUEST = [
  'Il a cherché, il bloque, et il lit le corrigé en ce moment. Fais ces deux choses, sans lire le dossier.',
  '1. « mettre_dans_la_liste » : écris le même exercice avec d’autres valeurs. Mêmes questions, même méthode, même difficulté, mais des données (nombres, fonction, suite, hypothèse) assez différentes pour que rien ne se recopie. Choisis-les pour que les calculs tombent juste, et refais-les en entier avant d’écrire. Énoncé complet, sans renvoi à l’original. Corrigé rédigé étape par étape.',
  '2. « repondre » : explique le corrigé de l’exercice d’origine, étape par étape : ce qu’on fait, pourquoi on y pense, et la ligne où l’on bloque d’habitude. Si le corrigé enregistré est faux, dis-le et corrige-le. Douze lignes au plus. Ne donne pas la variante dans la réponse.',
].join('\n')

const stageMethods: Record<AttemptStage, string> = {
  theorie: 'Récite d’abord le cours utile sans support, puis fais l’exercice.',
  comprehension: 'Explique la réponse à voix haute, avec un exemple et un contre-exemple.',
  application: 'Corrigé fermé : applique la méthode en entier et rédige chaque étape.',
  intermediaire: 'Cherche dix minutes seul et note les pistes essayées avant tout indice.',
  difficile: 'Chronomètre-toi et rédige comme en devoir, même si c’est incomplet.',
  transversal: 'Repère d’abord quels chapitres servent, puis rédige comme en devoir.',
}
export const practiceMethod = (stage: AttemptStage): string => stageMethods[stage]

export const taskMethods: Record<Task['kind'], string> = {
  cours: 'Relis une fois, puis referme et écris ce que tu as retenu.',
  td: 'Cherche chaque exercice sans corrigé avant de comparer.',
  dm: 'Cherche au brouillon un jour, rédige au propre un autre jour.',
  revision: 'Teste-toi avant de relire : tu verras ce qui manque.',
  colle: 'Récite les démonstrations au tableau ou à voix haute.',
  ds: 'Fais un sujet en temps limité, puis corrige-le le lendemain.',
  autre: 'Une seule chose à la fois, téléphone hors de portée.',
}

/** Que changer quand une même cause d'erreur revient. */
export const causeAdvice: Record<ErrorEntry['category'], string> = {
  cours: 'récite les énoncés utiles avant de commencer l’exercice.',
  methode: 'avant d’écrire, nomme la méthode et ce qui la rend possible ici.',
  calcul: 'une ligne, une opération, et vérifie sur un cas simple à la fin.',
  comprehension: 'reformule l’énoncé avec tes mots avant de chercher.',
  redaction: 'cite chaque théorème avec ses hypothèses, puis relis comme un correcteur.',
  etourderie: 'garde trois minutes pour relire signes, unités et recopies.',
  temps: 'fixe une durée par question et passe à la suivante quand elle est écoulée.',
}
