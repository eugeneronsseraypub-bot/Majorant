# Modèle de données

Source de vérité : `src/domain/schema.ts`. Base IndexedDB `majorant`, schéma version 15.

## Champs communs

`id` (UUID), `createdAt`, `updatedAt` (ISO 8601, UTC), `demo` (présent et vrai sur les seules données de démonstration).

Les dates civiles sont au format `AAAA-MM-JJ` et les heures au format `HH:MM`, en heure locale.

## Tables

| Table | Champs propres |
| --- | --- |
| `subjects` | `name`, `color`, `weight` (importance 1 à 5), `order` |
| `chapters` | `subjectId`, `title`, `order`, `status`, `notes`, `reviewStage`, `nextReviewOn` |
| `skills` | `chapterId`, `label`, `level` (auto-évaluation de 0 à 4, sans valeur de preuve), `assessedAt`, `knowledgeIds` (cours nécessaire ; vide = celui du chapitre), et, facultatifs : `rank` (`essentiel`, `utile` ou `bonus`, d'après les DS et les TD), `serves` (où la méthode tombe), `cue` (réflexe : ce qu'il faut reconnaître et le premier geste), `example` (exemple corrigé : `statement`, `solution`) |
| `knowledge` | `chapterId`, `kind`, `title`, `content`, `origin`, `documentId`, `page`, `transcribed`, `figures` |
| `exercises` | `chapterId`, `title`, `stage`, `skillIds`, `statement`, `solution`, `targetMinutes`, `origin`, `documentId`, `page`, `transcribed`, `figures`, `picked` (mis dans la liste à faire, facultatif : `at`, `by` `etudiant` ou `claude`, `question` du chat, `removed`), et, facultatifs : `serves` (à quoi il sert, sinon celui de sa compétence), `example` (sinon celui de sa compétence), `final` (épreuve finale du chapitre), `variantOf` (exercice d'origine, pour le même exercice avec d'autres valeurs) |
| `attempts` | `chapterId`, `targetType` (`connaissance`, `exercice`), `targetId`, `label`, `skillIds`, `stage`, `result`, `autonomy`, `writing`, `minutes`, `targetMinutes`, `cause`, `errorId`, `date`, `origin` (`genere` si Claude a rempli la fiche, sinon absent), `variantOf` (recopié de l'exercice, facultatif) |
| `tasks` | `title`, `kind`, `status`, `priority`, `estimatedMinutes`, `spentMinutes` (minuteur, facultatif), `dueDate`, `plannedFor`, `completedAt`, `subjectId`, `chapterId`, `deadlineId`, `notes` |
| `deadlines` | `title`, `kind`, `date`, `time`, `subjectId`, `chapterIds`, `knowledgeIds` (questions de cours d'une khôlle, facultatif), `notes` |
| `slots` | `title`, `kind`, `weekday` (1 lundi à 7 dimanche), `start`, `end`, `week`, `subjectId`, `location` |
| `errors` | `subjectId`, `chapterId`, `category`, `skillIds` (compétences en cause), `stage` (niveau de l'exercice raté, vide = application directe), `source`, `description`, `correction`, `reviewStage`, `nextReviewOn` (vide si corrigée), `origin` (`genere` si Claude l'a rédigée, sinon absent) |
| `documents` | `name`, `kind`, `subjectId`, `chapterIds`, `origin` (vide = à préciser), `sha256` (vide tant qu'elle n'est pas calculée), `size`, `pageCount`, `lastPage` |
| `documentFiles` | `id` (celui du document), `data` |
| `documentPages` | clé `documentId` + `page`, `status`, `text`, `version` (de l'extracteur) |
| `reviews` | `targetType`, `targetId`, `subjectId`, `outcome`, `minutes`, `date` |
| `settings` | ligne unique `app` : `weekdayMinutes`, `weekendMinutes`, `weekAReference`, `lastBackupAt`, `aiProviderId`, `focus` (matière du jour, facultatif : `date`, `subjectId`), `about` (facultatif : `name`, `facts`, `skipped`, `days`, `holidayUntil`, `portrait`, `refused`, `path`) |
| `signals` | `date`, `kind`, `slot`, `text`, `stayed`, `minutes`, `reason` |
| `spans` | `date`, `kind`, `start`, `end`, `key` (`exercise:<id>` ou `task:<id>`, vide si inconnue), `minutes` (pour `jour` seulement) |
| `city` | `date`, `kind`, puis des champs propres à chaque `kind` (`cityMoveSchema`) |

`dueDate` est la date limite ; `plannedFor` est le jour choisi pour travailler.

Un essai recopie l'intitulé, l'étape, les compétences et la durée visée de l'exercice : la preuve reste exacte si l'exercice change ou disparaît. Le niveau de maîtrise n'est jamais stocké, il se recalcule à partir des essais. Il en va de même des étapes d'une séance et des phases d'une erreur ; seule l'échéance `nextReviewOn` est tenue à jour.

Dans `knowledge` et `exercises`, `documentId` et `page` sont saisis par l'étudiant, ou viennent des pages qu'il a fait analyser. `transcribed` est présent et vrai si Claude a relevé le contenu dans une de ces pages ; un contenu `genere` sans ce champ a été écrit par Claude. Les photos d'un cours sur papier deviennent un PDF de la bibliothèque : leur contenu y renvoie. Un contenu relevé avant la version 8 dans une photo non gardée est `transcribed` sans renvoi.

`figures` : schémas à montrer avec le texte, chacun par `page` du même document et bande `top`–`bottom` en pourcentage de la hauteur. L'image est relue dans le PDF, jamais copiée ni redessinée.

`about` : ce que l'étudiant a raconté à Jarvis, avec ses mots. `facts` : réponses (`id` de la question, `text`, `date`) ; `skipped` : questions passées ; `days` : forme du jour ; `holidayUntil` : dernier jour de vacances, pendant lesquelles l'emploi du temps est ignoré. Une restauration par fusion réunit les deux appareils, la réponse la plus récente l'emporte. `question` accompagne une réponse quand la question n'est pas dans la liste de l'application (écrite par Claude, ou posée après une épreuve).

`portrait` : ce que Claude déduit, donc une interprétation. Chaque trait garde sa preuve, sa confiance et `confirmed`. `refused` : traits refusés par l'étudiant, avec sa correction ; `path` : ce qui a changé, portrait après portrait.

`signals` : gestes faits dans Majorant, dont Jarvis apprend. `depart` (minuteur lancé), `arret` et `report` (`text` : la phrase de Jarvis, `stayed` : vrai si l'étudiant est resté, `minutes` au minuteur), `evite` (`text` : la matière laissée par « Autre chose »), `message` (notification arrivée, son moment `slot` et sa phrase), `raison` (`reason`, vide s'il n'a pas voulu le dire). Un arrêt n'est noté que si l'objectif n'était pas tenu. Cent vingt jours au plus ; rien n'est écrit si « Apprendre de mes habitudes » est coupé.

`spans` : temps passé à travailler dans Majorant, mesuré sur l'appareil et jamais déclaré. `chrono` (le minuteur tournait), `ecran` (un écran de travail était ouvert et utilisé), `envoi` (une copie ou une question est partie), `jour` (une journée ancienne, réduite à son total). Le temps de travail affiché n'est pas stocké : `pedagogy/work-time.ts` le calcule à partir de ces lignes et des durées notées.

`city` : journal du jeu, une ligne par décision. `fondation` (la ville commence), `construire`, `ameliorer`, `demolir`, `reparer`, `regler` (vapeur d'un terrain), `travaux` (toute la ville), `commerce` (positif : acheté, négatif : vendu), `decision` (carte et choix), `contrat` (gardé en entier), `coffre` (`date` de la journée qui l'a gagné ; `item` choisi, pour les coffres d'avant la version 16), `poser` (bâtiment offert, posé sur un terrain), `recolter` (`plots` : terrains ramassés). `jour` arrête une journée : `minutes`, `goal` et la ville entière à la fin de cette journée, avec, facultatifs : ce qui attend dans chaque bâtiment (`plots[].ready`), l'élan (`streak`), le niveau (`rank`), la production de la nuit et l'évolution de l'élan (`report.night`, `report.streak`). Le reste se rejoue à partir du travail noté. Les identifiants de `fondation`, `coffre-AAAA-MM-JJ` et `jour-AAAA-MM-JJ` sont déduits de leur contenu : rien ne s'enregistre deux fois.

`documentPages` se recalcule à partir des PDF : cette table n'est ni sauvegardée, ni modifiable à la main.

Pour une connaissance ou un exercice, `origin` vaut `personnel` par défaut ; pour un document, elle reste vide. Rien n'est attribué au professeur sans choix explicite, et un contenu `genere` est signalé partout où il apparaît.

## Valeurs énumérées

| Champ | Valeurs |
| --- | --- |
| Avancement d'un chapitre | `a_venir`, `en_cours`, `termine`, `connu` (dit par l'étudiant : un point de départ, pas une preuve) |
| Statut d'une tâche | `a_faire`, `en_cours`, `termine` |
| Priorité | `basse`, `normale`, `haute` |
| Type de tâche | `cours`, `td`, `dm`, `revision`, `colle`, `ds`, `autre` |
| Type d'échéance | `ds`, `colle`, `dm`, `concours`, `autre` |
| Type de créneau | `cours`, `td`, `tp`, `colle`, `ds`, `etude`, `autre` |
| Semaine d'un créneau | `toutes`, `A`, `B` |
| Cause d'erreur | `cours`, `methode`, `calcul`, `comprehension`, `redaction`, `etourderie`, `temps` |
| Type de document | `cours`, `td`, `dm`, `ds`, `colle`, `corrige_td`, `corrige_dm`, `corrige_ds`, `corrige_colle`, `corrige` (autre corrigé), `autre` |
| État d'une page | `texte`, `vide`, `scan`, `a_verifier`, `echec` |
| Résultat de révision | `oublie`, `difficile`, `acquis` |
| Geste (`signals`) | `depart`, `arret`, `report`, `evite`, `message`, `raison` |
| Moment d'un message | `visite`, `seance`, `relance`, `retour` |
| Écriture de la ville (`city`) | `fondation`, `jour`, `coffre`, `construire`, `ameliorer`, `demolir`, `reparer`, `regler`, `travaux`, `commerce`, `decision`, `contrat`, `poser`, `recolter` |
| Temps mesuré (`spans`) | `chrono`, `ecran`, `envoi`, `jour` |
| Bilan d'une journée | `bonne`, `faible`, `vide`, `calme` |
| Bâtiments, travaux et objets de la ville | `buildingIds`, `workIds` et `decorIds` dans `schema.ts` |
| Raison d'un arrêt | `fatigue`, `difficulte`, `ennui`, `telephone`, `imprevu`, `fini` |
| Thème d'un trait | `declic`, `frein`, `rythme`, `methode`, `moral`, `matiere`, `ambition` |
| Confiance d'un trait | `hypothese`, `probable`, `sur` |
| Type de connaissance | `notion`, `definition`, `theoreme`, `demonstration`, `methode`, `erreur_classique` |
| Étape d'un exercice | `comprehension`, `application`, `intermediaire`, `difficile`, `transversal` |
| Étape d'un essai | `theorie`, puis celles d'un exercice |
| Origine d'un contenu | `professeur`, `personnel`, `genere` |
| Résultat d'un essai | `echec`, `partiel`, `reussi` |
| Autonomie | `corrige`, `indice`, `seul` |
| Rédaction | `insuffisante`, `correcte`, `rigoureuse` |

## Liens et suppressions

```
subjects ──< chapters ──< skills, knowledge, exercises, attempts   supprimés avec leur parent
    └──< tasks, errors, documents, slots, deadlines, reviews   conservés, lien remis à vide
deadlines ──< tasks                     conservées, lien remis à vide
chapters >──< documents                  conservés, chapitre retiré de `chapterIds`
documents ── documentFiles, documentPages   supprimés ensemble
knowledge ──< attempts                  supprimés ensemble
exercises ──< attempts                  conservés : ce sont des preuves
documents ──< knowledge, exercises      conservés, renvoi remis à vide
skills >──< knowledge                   conservées, point de cours retiré de `knowledgeIds`
errors, exercises >──< skills           conservés, compétence retirée de `skillIds`
```

Après une restauration sans PDF, les renvois vers les documents absents sont conservés : ils redeviennent actifs si le document revient.

`repairReferences()` (`src/data/commands.ts`) applique ces règles après chaque suppression et chaque restauration.

## Historique des versions

| Version | Changement |
| --- | --- |
| 1 | Fondations |
| 2 | Ajout de `knowledge`, `exercises`, `attempts`. Aucune donnée existante n'est modifiée. |
| 3 | Ajout de `documentPages`. Dans `documents`, `chapterId` devient `chapterIds` (valeur conservée) ; `origin` et `sha256` sont ajoutés, vides. Les PDF ne sont pas touchés. |
| 4 | Ajout de `knowledgeIds` (vide) dans `skills`, de `skillIds` et `stage` dans `errors`, remplis à partir de l'essai qui a créé l'erreur, sinon vides. Aucune valeur existante n'est modifiée. |
| 5 | Ajout de `transcribed` dans `knowledge` et `exercises`, vrai pour un contenu généré qui renvoie à un document. Aucune valeur existante n'est modifiée. |
| 6 | Ajout facultatif de `spentMinutes` dans `tasks`. Rien n'est converti : une tâche sans cette valeur garde sa durée prévue. |
| 7 | Ajout facultatif de `knowledgeIds` dans `deadlines`. Rien n'est converti : une khôlle sans cette valeur porte sur tous les énoncés et démonstrations de ses chapitres. |
| 8 | Ajout facultatif de `about` dans `settings` et de `figures` dans `knowledge` et `exercises`. Rien n'est converti, aucune valeur existante n'est modifiée. |
| 9 | Ajout de la table `signals`, vide, et facultatif de `portrait`, `refused`, `path` et `facts[].question` dans `settings.about`. Rien n'est converti, aucune valeur existante n'est modifiée. |
| 10 | `status` accepte `connu` dans `chapters`. Rien n'est converti, aucune valeur existante n'est modifiée. |
| 11 | Ajout facultatif de `picked` dans `exercises` et de `focus` dans `settings`. Rien n'est converti, aucune valeur existante n'est modifiée. |
| 12 | Ajout facultatif de `origin` (`genere`) dans `attempts` et `errors` : essai noté et erreur rédigée par Claude. Rien n'est converti, aucune valeur existante n'est modifiée. |
| 13 | Ajout facultatif de `rank`, `serves` et `example` dans `skills`, de `serves`, `example` et `final` dans `exercises`. Rien n'est converti, aucune valeur existante n'est modifiée. |
| 14 | Ajout de la table `city`, vide. Rien n'est converti, aucune valeur existante n'est modifiée. |
| 15 | Ajout facultatif de `cue` dans `skills`. Rien n'est converti, aucune valeur existante n'est modifiée. |
| 16 | Ajout de la table `spans`, vide, de `variantOf` (facultatif) dans `exercises` et `attempts`, et, dans `city`, des écritures `poser` et `recolter` et des champs facultatifs `ready`, `streak`, `rank` et `night`. Rien n'est converti, aucune valeur existante n'est modifiée. |

## Faire évoluer le schéma

1. Modifier `domain/schema.ts`.
2. Ajouter `this.version(n).stores({...}).upgrade(...)` dans `data/db.ts`, sans modifier les versions publiées.
3. Augmenter `SCHEMA_VERSION`.
4. Convertir les anciennes sauvegardes dans `upgradeData` (`backup-service.ts`).
5. Tester la restauration d'une sauvegarde de l'ancienne version.
