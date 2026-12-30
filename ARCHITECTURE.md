# Architecture

PWA statique sans serveur : React, TypeScript, Vite, Tailwind CSS, Dexie (IndexedDB), PDF.js, Workbox.

## Modules

| Dossier | Rôle | Dépend de |
| --- | --- | --- |
| `domain` | Schémas Zod et types, dates civiles, libellés | – |
| `data` | Base Dexie, dépôts, opérations multi-tables, démonstration | `domain` |
| `planning` | Emploi du temps, priorités, plan du jour | `domain`, `pedagogy` |
| `pedagogy` | Maîtrise par preuves, séance guidée, cycle d'erreur, bilan de chapitre, répétition espacée | `domain`, `data` (services seuls) |
| `documents` | Import, stockage et rendu des PDF, lecture du texte, recherche, passages | `domain`, `data`, `ai` (types) |
| `backup` | Sauvegarde et restauration, lecture et écriture de ZIP | `domain`, `data`, `documents` |
| `ai` | Contrat et registre des fournisseurs | – |
| `relay` | Relais : tâches, chat, analyses, notification du soir | `domain`, `data`, `planning`, `pedagogy`, `documents` |
| `ui` | Écrans, formulaires, composants | tous |

Aucun module n'importe `ui`.

## Interface

Cinq onglets : **Accueil** `/` (et `/liste`, `/bilan`, `/recitation`), **Planning** `/semaine`, `/travail`, `/travail/echeances`, **Jarvis** `/jarvis` et `/assistant`, **Progression** `/progression`, `/progression/competences`, `/progression/erreurs`, `/progression/defis` (et `/seance/:id`), **Cours** `/matieres`, `/documents`. `/matieres/competences` et `/matieres/erreurs` redirigent. `/focus` s'affiche sans barre.

- **Accueil** : une carte par matière, avec une seule chose à faire (`homeCards`, `planning/day-list.ts`), lancée par `useMission` (`ui/mission.tsx`), partagée avec Jarvis et Focus. Ce qui est commencé passe devant ; « Autre chose » passe à la suivante de la même matière sans changer le programme. Tout le reste est dans `/liste`, « Toute ma liste » : la liste entière, ce qui est fait, l'avancement, les échéances. Journée finie ou après 22 h 30 : l'écran passe au repos, sans enfermer.
- **Focus** (`data/focus-store.ts`) : garde l'heure de départ et non un décompte, le temps reste donc juste si iOS suspend l'application. Au-delà de trois heures, le minuteur est tenu pour oublié et sa durée n'est pas notée. Il ne sonne pas. Avec un énoncé, tout tient sur un écran d'iPhone (`ui/statement.tsx`) : le texte passe de 17 à 14 px pour entrer dans la place qui reste. Trop long, il est coupé et « Voir l'énoncé en entier » l'ouvre sur toute la page, réduit jusqu'à 11 px ; au-delà il défile à 16 px. Après « J'ai fini », l'énoncé est replié pour garder « Envoyer ma réponse » à portée.
- **Couleurs** (`ui/styles.css`) : palette « Terre cuite », choisie par l'étudiant. Corail pour agir, sauge pour ce qui est acquis, or pour les défis, framboise pour l'urgent. Sombre d'office ; `data-theme` sur `<html>` vaut `sombre`, `clair` ou `auto` (`ui/appearance.ts`, par appareil).
- **Progression** (`pedagogy/history.ts`) : la courbe rejoue la maîtrise à partir des essais datés, sur les compétences d'aujourd'hui. Rien n'est estimé : avant le premier essai, il n'y a ni point ni écart affiché.
- **Habillage** : ciel de nuit (`components/Scene.tsx`), bulle de Jarvis (`Speech.tsx`), anneau, courbe et médaille (`progress-charts.tsx`). Tout est dessiné en SVG, sans image à charger. Le décor passe par `Page scene`. `.paper` est la carte claire posée sur la nuit, `.fill` le corail plein (texte brun), `.nuit` un écran nocturne dans les deux thèmes. Police Instrument Sans embarquée (licence OFL).

## Circulation des données

```
écran ── écriture ──> dépôt / commande / service ──> IndexedDB
  ^                                                      │
  └── useWorkspace() <── requête réactive (Dexie) <──────┘
```

`useWorkspace()` fournit toutes les données sauf les fichiers PDF et le texte de leurs pages. Les moteurs reçoivent cet objet et renvoient un résultat ; ils ne lisent jamais la base. Ce choix convient à quelques milliers d'enregistrements, bien au-delà de deux ans de prépa. S'il fallait paginer, seul `data/` changerait.

## Moteur de planification

`buildWorkItems` réunit six sources : tâches, révisions de chapitres dues, erreurs à revoir, échéances proches sans tâche associée, compétences à travailler, cours à réciter. Chaque élément reçoit un score, une raison et une consigne de travail (`pedagogy/method.ts`), affichées à l'écran.

Le score additionne l'urgence (retard 100 et plus, aujourd'hui 90, demain 75, puis décroissant), le choix « à faire aujourd'hui » (+45), la priorité, une tâche déjà commencée, la fragilité du chapitre et l'importance de la matière. Une tâche hérite de la date de l'échéance à laquelle elle est liée.

### Une seule liste à faire (`pedagogy/picked.ts`, `day-list.ts`)

Tout ce qui propose un exercice lit la même liste, celle de `buildDayPlan` : accueil, « Toute ma liste », Jarvis, Focus, notifications, widgets, page du chapitre (`chapterNext`) et dossier transmis à Claude (`accueil` : ce que montre l'écran, une chose par matière). Une activité qui désigne un exercice porte son titre exact, et la compétence en dessous (`detail`) : la même chose n'a jamais deux noms.

- **Choisir** : un exercice ajouté par l'étudiant (écran `/exercices`, feuille de l'exercice, chapitre) ou par Claude reçoit `picked`. Il passe devant le calcul, partout, derrière ce qui est en retard ou à rendre le jour même, et entre dans la journée même pleine. Sa compétence n'est pas proposée une deuxième fois. Il quitte la liste après un essai, ou quand l'étudiant le retire (`removed`).
- **Matière du jour** : `settings.focus` fait passer une matière devant, pour la date choisie seulement. Elle remplit la journée d'abord ; les autres prennent le temps qui reste.
- **Fait aujourd'hui** (`doneToday`) : tâches, exercices avec leur résultat, points récités.

### Programme par compétences (`training.ts`)

But : que chaque compétence des chapitres commencés devienne solide, sans en oublier.

- **Parcours** (`pathway.ts`, `ui/pathway.tsx`) : l'étudiant dit, dans la page d'une matière ou à Jarvis, à partir de quel chapitre il apprend et le dernier vu en classe. Avant : « connu ». Entre les deux : « en cours ». Les chapitres en cours s'ouvrent dans l'ordre, deux à la fois par matière ; le suivant s'ouvre quand chaque compétence qui a un exercice a été essayée une fois, réussie ou non ; dans un chapitre trié, seulement l'essentiel. Un chapitre terminé, ou au programme d'une évaluation dans les 21 jours, n'attend pas. Aucun niveau ne change : « connu » n'est pas une preuve.
- **Chapitres connus** : ni réapprentissage, ni récitation (sauf khôlle), ni révision générale. Un exercice difficile y revient tous les trois jours (« Pour ne pas rouiller »), un par jour si une évaluation proche porte dessus ; le chapitre laissé de côté depuis le plus longtemps d'abord, les matières alternent. Raté, il rouvre sa compétence, et elle seule, dès le lendemain, sans passer devant le chapitre du moment. Dans la progression, seules les compétences testées d'un chapitre connu comptent (`countedSkills`).
- **Annales et hors programme** (`challengeOf`, `pathway.ts`) : un exercice transversal tous les deux jours, chaque jour si une évaluation proche porte sur le chapitre. Dans un chapitre ouvert, il attend que chaque compétence demandée ait été réussie seul au niveau intermédiaire ; les feuilles du professeur d'abord, puis le hors programme. Rien de prêt : une annale (DS ou DM, `isPastPaper`) d'un chapitre connu, qui tient lieu de rappel ce jour-là. Elle garde sa place dans la journée tant qu'il reste du temps, avant le carnet d'erreurs.
- **Rythme** : une compétence demande deux exercices réussis, un seul si elle est déjà partielle. Le total est réparti sur les jours restants avant l'évaluation (21 jours au plus), sinon sur 10 jours pour un chapitre en cours. Au moins un et au plus cinq exercices par chapitre et par jour, huit en tout. Un chapitre terminé garde un exercice par jour.
- **Ordre dans un chapitre** : échec à rattraper, compétence à confirmer après deux jours, compétence nouvelle, puis le reste. Une compétence ne revient pas deux fois le même jour. Une compétence solide revient après trois jours, pour viser la maîtrise.
- **Journée remplie** (`ahead`) : ce rythme est un minimum. S'il reste du temps avant l'objectif du jour, la suite des chapitres ouverts s'ajoute, une compétence de chacun à tour de rôle. Rien au-delà de l'objectif.
- **Alternance** : à égalité, l'ordre du cours décide ; chaque exercice supplémentaire d'un même chapitre perd des points, puis chaque activité supplémentaire d'une même matière, exercices déjà faits aujourd'hui compris. Les chapitres et les matières se mélangent donc. Un chapitre au programme d'une évaluation dans les 7 jours passe devant.
- **Récitation** (`/recitation`) : questions de la prochaine khôlle d'abord, puis points dus à 1, 3, 7, 14, 30 puis 60 jours selon les réussites d'affilée, puis cours jamais vérifié qu'aucune compétence n'utilise. Vingt minutes par jour au plus, trente les trois jours avant une khôlle. Le cours lié à une compétence se récite au début de sa séance.
- **Erreurs** : une erreur due n'est comptée que dans la ligne « Revoir n erreurs ».
- La préparation générale d'une échéance disparaît dès que ses chapitres ont des exercices précis à proposer.
- **Chapitre trié** (`pedagogy/priority.ts`) : dès qu'une compétence a un rang, l'utile et le bonus attendent que l'essentiel soit solide et que l'épreuve finale soit faite ; le chapitre suivant ne les attend pas. Pas de récitation ni de question de compréhension avant l'exercice : on cherche d'abord. Un exercice raté ou aidé est suivi le même jour d'un exercice proche, un seul. Une méthode essentielle solide revient après une semaine, puis deux, puis un mois, avant les nouvelles, et jamais par une application directe s'il existe autre chose. La raison affichée dit où la méthode tombe (`serves`). Un chapitre sans rang garde les règles ci-dessus. Un chapitre connu ne retient rien.
- **Chapitre tenu** (`secured`) : l'essentiel solide et l'épreuve finale faite, il ne ramène d'office que ce qui se perd. L'utile, le bonus et le reste du TD viennent avec le temps libre (`ahead`), une place par matière et par tour pour tous les chapitres tenus, pour ne pas retarder les nouveaux.
- **Méthode au bout de ses exercices** (`settledTest`) : solide, ou réussie seul quand il n'existe pas deux exercices intermédiaires ou plus. Elle ne retient alors ni l'épreuve finale ni la suite.
- **Chemin le plus court** : à niveau égal, `pick` prend l'exercice qui travaille le plus de méthodes pas encore solides du rang en cours. Une méthode travaillée par un exercice de la liste ne revient pas le même jour. `roadToFinal` (`pedagogy/road.ts`) joue le programme en supposant chaque exercice réussi seul : la page du chapitre affiche ce nombre d'exercices et le temps. Ce temps suit le rythme réel (`realPace`) : temps de travail mesuré des derniers jours, essais ratés et corrections compris, rapporté à la durée visée des exercices réussis. Faute de recul, une marge fixe s'applique.
- **Cadence qui s'adapte** (`isFluent`, `mastery.ts`) : une méthode dont tous les essais sont réussis seul, dont un vite et au moins au niveau intermédiaire, au milieu d'une suite sans échec dans le chapitre, n'attend plus sa deuxième preuve pour laisser passer la suite. Elle saute les exercices intermédiaires restants et reprend au niveau difficile. Un seul échec ou un seul indice annule l'accélération. Le barème de maîtrise ne change pas : la méthode n'est pas dite solide pour autant.
- **Échec dans un chapitre trié** : la méthode revient dès le lendemain, puis tous les deux jours une fois un exercice plus facile réussi. Rater une annale, un hors programme ou l'épreuve finale ne la fait pas revenir d'office (`steadyAttempts`) : l'erreur se corrige dans le carnet. Une méthode dont tous les énoncés sont usés garde sa ligne « Comprendre autrement », en fin de liste.
- **Réflexes** (`cue`) : une phrase par méthode, ce qu'il faut reconnaître et le premier geste. Montrés après un premier essai sur la méthode (tout de suite dans un chapitre connu), et avec l'exemple corrigé. Claude y amène l'étudiant sans les donner d'emblée.
- **Exercices du professeur d'abord** (`pedagogy/source.ts`, tous les chapitres) : `sourceRank` classe un exercice venu d'un TD, d'un DM ou d'un DS (0), puis du cours ou de l'étudiant (1), puis écrit par Claude (2). Tant qu'une compétence a un exercice de feuille non réussi seul (`sheetsLeft`), il passe avant la récitation, avant la question de compréhension et avant tout exercice de Claude. S'il bloque, un exercice neuf un cran plus bas suit. Dans une feuille, la fin passe avant le début dès le niveau intermédiaire (`placeInSheet`), et les applications directes ne reviennent plus une fois un exercice intermédiaire réussi. Une compétence solide dont la feuille n'est pas finie revient tous les deux jours. Le barème de maîtrise ne change pas.
- **Épreuve finale** (`final`) : un vrai sujet, caché des listes, du chat et du dossier tant que l'essentiel n'est pas solide, puis proposé en premier dans son chapitre. L'étudiant peut l'ouvrir avant, en deux temps.
- `chapterPaces` alimente « Avancement des chapitres » : compétences solides, rythme à tenir, compétences sans exercice adapté. Sans exercice enregistré, une compétence ne peut pas être couverte : l'écran le dit.

Rien de tout cela n'est obligatoire : le travail dû passe devant.

### Prévision et bilan (`forecast.ts`, `day-review.ts`)

- **Prévision** : `forecast(ws, now)` relance le programme du jour sur sept jours. Une activité n'est placée qu'une fois, le premier jour où elle tient ; `placeInSlots` la range dans un créneau de travail. Rien n'est enregistré : c'est un calcul, l'écran le dit.
- **Bilan** : `dayReview` ne compte que des faits notés et en tire trois conseils au plus. Une journée sans trace n'est pas dite « sans travail ». « À demain » change `plannedFor`, jamais la date limite ; une tâche due le jour même ne se repousse pas.
- **Temps de travail** (`pedagogy/work-time.ts`) : additionner les durées des exercices oubliait la correction relue, la question posée, le cours rouvert. `doneMinutesOn` place sur la journée tout ce qui est connu (minuteur, écrans de travail ouverts, copies envoyées, durées notées) et mesure les moments couverts, sans rien compter deux fois. Trois règles comblent les trous, et aucune autre : une coupure de dix minutes au plus fait partie du travail ; un envoi dit ce qui l'a précédé, vingt-cinq minutes au plus ; une lecture sans rien noter compte à partir de dix minutes. Un trou plus long reste inconnu : ni compté, ni pris pour une absence de travail. L'écran « Mes heures » (`ui/work-time.tsx`) montre ces moments et permet d'ajouter un travail oublié. L'accueil, le bilan, Jarvis, les widgets et la ville lisent tous ce même total.

### Message du soir (`evening.ts`)

`eveningMessages` calcule le plan des sept prochains soirs à l'heure de la notification, comme si rien n'était fait d'ici là. Un soir sans rien à faire ne produit aucun message. Chaque ouverture remplace ces messages : à partir du deuxième soir, le texte précise de quand date le programme. Si les sept soirs sont vides, les réglages l'annoncent.


`buildDayPlan` remplit la journée dans cet ordre jusqu'au temps disponible : créneaux « travail personnel » restants s'il y en a ce jour-là, sinon objectif des réglages moins le travail déjà fait. Le travail en retard, dû ou prévu aujourd'hui y figure toujours, quitte à annoncer une journée surchargée.

### La ville (`planning/city*.ts`, `data/city-journal.ts`, `ui/city/`)

Un jeu de gestion nourri par le travail noté. L'étudiant dirige la Cité des machines : il choisit quoi bâtir, quoi chauffer, quel contrat signer.

- **Tout se recalcule** : `cityOf(ws, now, demand)` relit le travail noté et le journal `city`, puis rejoue les décisions (`city-sim.ts`). Ouvrir l'application ne rapporte rien.
- **Barème** : tous les nombres sont dans `city-rules.ts`, et nulle part ailleurs. `tests/city-balance.test.ts` rejoue 114 jours avec un joueur automatique et vérifie qu'il reste toujours quelque chose à améliorer, et qu'une semaine sans travail se rattrape.
- **Vapeur** : une par minute notée, réussie ou ratée. Elle chauffe les logements et fait tourner les machines, dans l'ordre choisi. Sans travail, il ne reste qu'une veilleuse.
- **Place limitée** : huit terrains au départ, puis un par chapitre lancé, un par chapitre fini et un tous les trois niveaux. Démolir rend une partie du prix. Une fonderie enfume les immeubles de son quartier, un entrepôt aide ses voisins.
- **Devoirs** : un quota chaque jour, calculé sur ce que la ville peut produire si l'objectif est tenu, et un contrat par semaine à choisir parmi trois.
- **Confiance** : logement, vivres, emplois, cadre de vie, quota. Trop basse, des habitants partent et les rues se vident ; les machines mal chauffées s'usent et tombent en panne. Jamais de perte pour un exercice raté, ni quand `goalOn` vaut zéro ; trois jours de perte au plus d'affilée.
- **Coffre du soir** (`city-chest.ts`) : tout dépend du temps de travail de la journée. Moins d'une heure coûte cher en pièces, en métal et en usure, moins de deux heures un peu ; à partir de deux heures, un coffre de pièces et de métal qui grossit à chaque minute. Gains et pertes suivent la taille de la ville. Une grande soirée efficace (durée totale, long moment sans coupure, temps passé sur des exercices : `GIFT`) offre un bâtiment à poser gratuitement. Un objet s'ajoute un soir sur deux ; la date fixe le tirage. Rien n'expire. Cette règle vaut à partir de `EVENING_SINCE` : les soirs d'avant gardent la leur.
- **Récolte** : les pièces et le métal restent dans les bâtiments qui les ont produits (`ready`) jusqu'à ce que l'étudiant les touche (`recolter`). Rien ne se perd s'il oublie : une dépense puise d'abord dans la réserve, puis dans ce qui attend. Un bâtiment sur dix est doré et rapporte davantage (`LUCK`), la date et le terrain fixent lequel. À partir de dix bâtiments pleins, un bouton ramasse tout.
- **Équipe de nuit** : une partie de la production du jour s'ajoute la nuit, à ramasser le lendemain. Une journée sans travail ne produit rien la nuit.
- **Élan** : chaque bonne journée d'affilée augmente la production, jusqu'à un plafond ; une journée faible le divise par deux, une journée vide l'annule, une journée calme ne le change pas. Une journée est calme si `goalOn` vaut zéro ; l'exigence « Douce », qui règle le ton de Jarvis, ne compte pas ici.
- **Niveaux** (`city-rank.ts`) : chaque chantier fait avancer vers le niveau suivant, qui donne des pièces, du métal, des engrenages et, tous les trois niveaux, un terrain. Une ville commencée avant les niveaux reçoit d'un coup tout ce qu'elle a mérité.
- **Journées arrêtées** : hier reste ouvert. Avant, la journée est écrite (`jour`) avec la ville entière : changer l'objectif ou effacer un chapitre ne réécrit plus le passé. « Noter un travail oublié » crée une tâche terminée, qui ne prouve aucune compétence.
- **Écriture** : `city-journal.ts` relit le journal dans sa transaction et vérifie que la décision est permise. Deux appuis ne paient pas deux fois.
- **Temps de jeu** : la ville est fermée pendant un chrono et propose de partir après dix minutes par jour (`data/city-visit-store.ts`). Entrées : Progression, et le bilan quand un coffre attend. Rien sur l'accueil.

Dessin (`ui/city/`) : les images sont peintes d'avance sur le PC, le téléphone ne fait que les poser avec sa puce graphique (WebGL 2). La première version peignait tout sur le téléphone : la ville se figeait une vingtaine de secondes. Rien ne doit donc être peint, flouté ou relu pixel par pixel à l'écran.

Sur le PC, `npm run ville` (Chrome nécessaire) ouvre `scripts/ville/atelier.html` et écrit `ui/city/feuilles/` : une feuille de couleurs et une feuille d'orientation (`-sens`) par bâtiment et par tranche de quatre niveaux, plus `feuilles.json` qui dit où se trouve chaque image. À relancer après tout changement de `buildings.ts`, `props.ts`, `cars.ts`, `ground.ts`, `sky-items.ts`, `palette.ts` ou `surfaces.ts`. Les fichiers sont publiés avec l'application et gardés hors ligne (environ 4,6 Mo).

- `light.ts` calcule la hauteur du soleil selon l'heure et la saison ; tout en découle : ciel, couleur de chaque face, ombres, étalonnage.
- `surfaces.ts` (atelier seulement) fabrique les matières par bruit procédural : relief, pente en chaque point, rugosité, puis éclairage selon la face.
- `pen.ts` projette en biais. Avec un `kit`, il pose matières, occlusion, arêtes et reflets du ciel sur les vitres (atelier seulement).
- `sheets.ts` trouve et charge les images ; `painter.ts` les pose, une feuille rangée par image affichée ; `shaders.ts` calcule la lumière de l'heure, les fenêtres, le ciel, la mer, les reflets, les rayons et le grain. Changer d'heure, zoomer ou construire ne repeint rien. Ciel et reflets sont imités, pas calculés comme dans un moteur 3D.
- `brush.ts` pose ce qui bouge, avec quelques formes toutes prêtes.
- `shadow.ts` repasse les mêmes modèles pour en tirer l'ombre au sol, refaite seulement si la ville ou l'heure change.
- `traffic.ts` : voitures qui gardent leur droite, leurs distances et s'arrêtent au passage à niveau.
- `harvest.tsx` compte un appui tout de suite et n'écrit qu'une fois pour une série d'appuis ; `engine.ts` fait voler les pièces jusqu'au compteur. Quand seules les bulles changent, ni la ville ni les ombres ne sont recalculées.
- `engine.ts` décide où va chaque chose : 60 images par seconde, 30 après 25 secondes sans geste, arrêt quand l'écran est caché. Il reste fixe si l'appareil demande moins de mouvement, et baisse la finesse de l'écran si le téléphone ne suit pas.
- Pannes : si iOS reprend la mémoire graphique, `CityCanvas.tsx` repart d'une toile neuve ; sans dessin possible, la liste des terrains prend sa place et tout reste jouable. Une erreur dans n'importe quel écran affiche `Shield.tsx` au lieu d'une page vide.

## Système pédagogique

### Maîtrise par preuves (`mastery.ts`)

Une preuve est un exercice réussi, seul, sans rédaction insuffisante, au moins au niveau « application directe ». Lire le cours, s'auto-évaluer ou réussir une question de compréhension ne prouve rien.

| Niveau | Condition |
| --- | --- |
| 0 Non évaluée | aucun essai |
| 1 Fragile | des essais, aucune preuve |
| 2 Partielle | une preuve |
| 3 Solide | deux exercices différents, à deux jours différents, dont un intermédiaire ou plus |
| 4 Maîtrisée | trois exercices différents, dont un difficile ou transversal, sur au moins 7 jours, rédaction relue et correcte, durée médiane au plus 1,5 fois la durée visée (si elle est relevée) |

Un échec non rattrapé par une preuve de même niveau plafonne la compétence : à 1 (compréhension, application), 2 (intermédiaire) ou 3 (difficile, transversal). `skillMastery` renvoie aussi ce qu'il manque pour progresser.

- Chapitre et matière : moyenne de toutes les compétences ; une compétence jamais testée compte pour zéro. Les chapitres « à venir » ne pèsent pas dans la matière.
- Connaissance sue : dernière restitution exacte et deux réussites à des jours différents.
- Auto-évaluation (`skills.level`) : affichée comme un ressenti. Elle ne sert qu'à signaler un chapitre fragile en l'absence de preuves.

### Cours, exercices et khôlles (`course-role.ts`, `balance.ts`)

Tout savoir par cœur est impossible : chaque point de cours a un rôle, déduit de son type et des khôlles notées.

- **Khôlle, par cœur** : au programme d'une khôlle proche. Soit les questions cochées sur l'échéance (`knowledgeIds`), dès 30 jours avant et même si le chapitre est « à venir » ; soit à défaut, 14 jours avant, les définitions, théorèmes et démonstrations de ses chapitres. Chaque question revient tous les jours jusqu'à être sue. Dans les trois derniers jours, ce bloc passe devant les exercices.
- **À connaître** : définition ou théorème. Vérifié quand une compétence s'en sert. Un exercice réussi seul dispense de le réciter encore ; un oubli le remet au programme.
- **À comprendre** : méthode, notion, démonstration hors khôlle. Jamais imposé à réciter, toujours consultable et récitable par choix. Ne compte pas dans « à savoir ».

`balanceOf` compare, sur sept jours, le temps de cours et d'exercices : repère d'un tiers de cours, moitié quand une khôlle est à trois jours ou moins, tolérance de 15 points. Le déséquilibre déplace seulement le score de la récitation. Sous une heure notée, aucun avis. À égalité, un exercice relevé dans un cours ou un TD passe avant un exercice écrit par Claude.

### Départ en cinq minutes (`launch.ts`, `launch-store.ts`, écran `/depart`)

Tant que rien n'est noté ni lancé dans la journée, le premier bouton de l'accueil lance un départ : dix secondes pour prendre une feuille (vingt avec l'Accès guidé), puis un compte à rebours de cinq minutes avec un seul geste à faire. `launchTarget` donne ce geste ; `launchLine` une réplique par minute, sans blague à l'approche d'une épreuve.

- Quitter Majorant arrête le compte, y revenir le relance. Si l'appareil refuse de garder l'écran allumé, l'écran s'éteint seul : le temps continue alors de compter.
- Rien n'oblige à attendre la fin : « J'ai fini » note la tâche ou ouvre la fiche de l'exercice, « Je continue » passe au minuteur ordinaire ou à l'écran suivant. Les boutons ne bougent pas quand les cinq minutes sont faites.
- Au bout de cinq minutes, le même minuteur continue. S'arrêter reste permis, après une phrase de Jarvis.
- Un départ est noté au bout de cinq minutes, ou dès que l'étudiant continue ou termine, sur l'appareil seulement (`majorant-departs`) : il montre qu'on s'y est mis, il ne prouve rien et n'entre ni dans la maîtrise ni dans les sauvegardes.
- Une notification touchée ouvre `/notification`, qui choisit : le départ dans les deux heures après le début de séance si rien n'est commencé, l'accueil sinon.
- Le rappel de l'Accès guidé revient à chaque lancement d'exercice ou de tâche. Après « C'est bloqué », il se tait tant que Majorant reste à l'écran : l'application ne peut ni activer l'Accès guidé, ni savoir s'il est actif.
- Une application web ne peut pas bloquer l'iPhone. `guard-panel.tsx` explique l'Accès guidé d'Apple et ce qu'il coupe (appel d'urgence par les boutons, détection des accidents).

### Prochain exercice (`progress.ts`)

`chapterProgress` répartit le chapitre entre maîtrisé et à travailler, puis recommande dans cet ordre : une erreur due ; si aucune compétence n'est reliée au cours, une connaissance tant que plus de la moitié n'a pas été restituée ; la compétence ratée ou la plus basse, à l'étape où en est sa séance ; un exercice jamais réussi ; une connaissance à confirmer. `choice.ts` choisit l'exercice : un neuf avant un raté, jamais le jour même, et à égalité celui qui dit à quoi il sert. Dans un chapitre trié, un exercice raté deux fois depuis sa dernière réussite n'est plus proposé : la séance propose de comprendre autrement avec Claude, qui écrit un autre énoncé. Un exercice déjà réussi n'est reproposé que pour corriger une erreur, après 7 jours et faute de mieux. S'il n'existe aucun exercice adapté, l'application dit lequel ajouter : elle n'en invente pas.

### Séance guidée (`session.ts`, écran `/seance/:id`)

Une séance porte sur une compétence et suit six étapes : cours, compréhension, application directe, intermédiaire, difficile, transversal. Rien n'est mémorisé à part : la séance se déduit des essais, donc quitter l'application ne perd rien.

- Cours : la moitié des énoncés à savoir parmi ceux choisis pour la compétence (`knowledgeIds`), sinon parmi ceux du chapitre. L'exercice montre ensuite ceux qui manquent.
- Une étape d'exercice est validée par une preuve de son niveau ou d'un niveau supérieur. Seul un exercice transversal valide la dernière.
- Un échec rouvre son étape jusqu'à une preuve du même niveau.
- Une étape sans support (aucun point de cours, aucune question de compréhension) est signalée et ne bloque pas.
- Niveau de départ (`entryRank`) : intermédiaire ; difficile après deux exercices différents réussis seul de suite dans le chapitre (`streakIn`). Un exercice raté ou aidé fait descendre d'un cran, jamais sous l'application directe, puis la compétence remonte. Les étapes sautées sont « passées », pas « validées » : le barème ne change pas. Une annale n'est jamais le premier exercice d'une compétence qui en a un autre.
- Étapes finies : exercices difficiles des feuilles, puis les autres, hors programme compris, puis le reste du TD. `WANTED_LEVEL` (`method.ts`) dit ce niveau à Claude dans le dossier et les discussions.
- Deux exercices non réussis le même jour : pause jusqu'au lendemain, seul le cours reste proposé.

### Cycle d'une erreur (`error-cycle.ts`)

Une erreur reliée à une compétence suit ces phases, déduites des essais postérieurs :

1. `cours`, si la cause est le cours, la méthode ou la compréhension : réciter les points reliés à la compétence. Dans un chapitre trié, seulement si la cause est le cours.
2. `exercice` : réussir seul un exercice du même niveau. Une erreur de rédaction exige une copie relue ; une erreur de temps, une durée mesurée d'au plus 1,5 fois la durée visée.
3. `verification` : réussir seul un **autre** exercice, au moins 3 jours après.
4. `corrigee`. Une même cause, ou un nouvel échec sans difficulté supplémentaire, ramène au début.

Relire la correction ne suffit donc pas. Sans compétence reliée (phase `revision`), aucun exercice ne peut servir de preuve : l'erreur suit les révisions espacées, et l'écran la dit « revue, non prouvée ».

### Corrigé puis variante (`variants.ts`, `relay/variant-service.ts`, `ui/correction.tsx`)

Qui bloque après cinq minutes de recherche ouvre le corrigé de l'exercice en cours, pas celui d'un autre. Claude l'explique étape par étape et écrit le même exercice avec d'autres valeurs (`variantOf`), à refaire seul. Lire le corrigé ne prouve rien : seule la variante réussie seul compte.

- Un exercice et ses variantes forment une famille : réussir l'un dispense des autres, et deux réussites dans la même famille ne valent qu'un seul exercice dans le barème.
- Une variante est un contenu `genere`, signalé à l'écran. Elle n'est pas dans la liste du jour tant que l'étudiant ne l'a pas demandée.
- Sans Claude ou hors ligne, le corrigé enregistré s'affiche seul, et l'écran le dit.

### Enregistrement (`practice-service.ts`)

Un exercice raté, partiel ou mal rédigé exige une cause et une description, et crée une entrée du carnet d'erreurs dans la même transaction. Chaque essai remet aussi à jour l'échéance des erreurs ouvertes de ses compétences. Retirer un essai rouvre une erreur dont il était la preuve.

### Révisions

- Révisions : paliers de 1, 3, 7, 14, 30 et 60 jours. Oublié ramène au début, difficile maintient, acquis avance.
- Erreur sans compétence : close après un « acquis » menant au palier de 14 jours. Une erreur reliée ne l'est que par le cycle ci-dessus.
- Chaque révision est historisée dans `reviews` pour les futures statistiques.

## Documents

Les fichiers sont dans une table séparée de leurs métadonnées, en `ArrayBuffer`. PDF.js est chargé à la demande, en version « legacy » pour les Safari plus anciens, avec ses ressources copiées dans `public/pdfjs` par `scripts/copy-pdfjs.mjs`. La résolution du canevas est plafonnée à cause des limites d'iOS.

### Import et doublons

`importDocument` calcule l'empreinte SHA-256 du fichier. Si elle est déjà connue, les chapitres demandés s'ajoutent à la fiche existante et rien n'est recopié. `mergeDuplicate` réunit deux fiches d'un même fichier, sur demande de l'étudiant.

### Lecture du texte (`extraction-service.ts`)

`processLibrary` démarre avec l'application, après un import et après une restauration. Il complète les empreintes manquantes, puis lit les pages absentes de `documentPages`, par lots de 8 : une interruption ne fait perdre que le lot en cours. `page-status.ts` classe chaque page selon la quantité de texte, la part illisible et la surface couverte par des images. `text.ts` recompose les accents que LaTeX sépare de leur lettre et les mots coupés en fin de ligne.

Augmenter `EXTRACTOR_VERSION` fait relire toute la bibliothèque : à faire dès que le texte produit change.

### Recherche (`search.ts`)

Les pages lues sont chargées en mémoire à la première recherche, sans accents ni majuscules, puis tenues à jour. Une recherche parcourt cet index : sans dépendance, et assez rapide pour des milliers de pages.

Ce que cette lecture ne sait pas faire (formules, schémas, scans) est décrit dans AUDIT_DOCUMENTS.md.

## Sauvegarde

ZIP contenant `manifest.json`, `data.json` et `files/<id>.pdf`. Les PDF sont écrits et relus un par un (`zip.ts`), pour ne pas charger la bibliothèque en mémoire ; limite de 4 Go.

À la restauration, tout le fichier est contrôlé avant la première écriture, taille et empreinte des PDF comprises. Les nouveaux PDF sont ensuite déposés, puis une transaction unique change les données ; en cas d'échec, les PDF déposés sont retirés. Le texte des pages n'est pas sauvegardé, il se recalcule.

La fusion compare `updatedAt` et garde le plus récent. `merge.ts` reconnaît d'abord une matière ou un chapitre de même nom, une compétence de même nom dans le même chapitre, un exercice recopié de même titre dans le même chapitre et un PDF de même empreinte : la version de l'appareil est gardée, complétée, et tous les liens de la sauvegarde y sont ramenés. `mergeRecord` complète de même une compétence ou un exercice déjà présent : les champs facultatifs absents d'un côté viennent de l'autre, et l'auto-évaluation de l'appareil reste. Les suppressions ne sont pas propagées : il faudrait pour cela des marqueurs de suppression (voir ROADMAP.md). Une compétence ou un exercice reconnu sous un autre identifiant garde tout ce que l'appareil en sait et reçoit seulement les champs facultatifs qui lui manquent (`completeTwin`) : rang, usage, réflexe, exemple.

## Intégration IA

Claude passe par le relais décrit plus bas. Ce contrat-ci, prévu pour un autre fournisseur, n'est encore utilisé par aucun écran. Pour en ajouter un :

1. Implémenter `AIProvider` (`src/ai/provider.ts`) dans un nouveau fichier.
2. L'enregistrer dans `src/ai/service.ts`.
3. Appeler `aiService.run(settings.aiProviderId, demande)` depuis l'écran concerné et traiter `AIError`.

Le reste de l'application ne change pas. Un fournisseur distant appelle un relais (fonction serveur) qui détient la clé : tout ce qui se trouve dans le navigateur est lisible par quiconque l'ouvre. L'appelant construit explicitement le contexte transmis, pour maîtriser ce qui sort de l'appareil.

Une IA n'a accès qu'au texte placé dans `AIRequest.context`. Un PDF enregistré dans IndexedDB lui est invisible. `documents/passages.ts` sait préparer ce contexte : `findPassages` choisit des pages lues, `toContextBlocks` les transmet avec leur source (document, page, origine). Aucun écran ne l'utilise encore.

## Relais (`relais/`, `src/relay`)

```
Claude ── connecteur MCP ──> relais (Cloudflare Worker + D1) <── requêtes signées ── Majorant
```

Le relais permet à Claude d'agir dans l'application, PC éteint. Il est facultatif : sans connexion, l'application n'appelle rien.

- **Actions** : Claude ne peut faire que ce que `tools` décrit dans `relais/src/index.ts`. Aujourd'hui : `creer_tache`, `creer_echeance`, `regler_parcours`, `mettre_dans_la_liste`, `matiere_du_jour`, `remplir_fiche`, `etat_du_relais`, et pour le chat `prochaine_question`, `lire_photo`, `proposer_contenu`, `repondre`. Le format commun est dans `domain/relay.ts` ; il est contrôlé par le relais, puis par l'application. Une échéance arrive avec le nom de la matière et des chapitres ; un nom inconnu reste dans ses notes. `regler_parcours` ne touche pas un chapitre modifié depuis la demande : un appareil reconnecté reçoit à nouveau les anciennes. `mettre_dans_la_liste` retrouve un exercice par son titre, ou en crée un écrit par Claude (`origin: 'genere'`, corrigé obligatoire) ; la discussion d'où il vient désigne le chapitre et la compétence si leur titre est mal recopié. L'exercice s'affiche sous la réponse (`picked.question`). La consigne interdit de proposer un exercice seulement dans le texte.
- **Réception** : l'application demande la suite après la dernière action enregistrée, à l'ouverture, au retour et chaque minute. Cette demande vaut accusé de réception. Une action n'est appliquée qu'une fois et ne réécrit jamais une tâche existante.
- **Répétitions** : chaque demande de Claude porte une `cle` ; la même clé ne crée qu'une tâche ou une échéance. Limite de 80 ajouts par jour.
- **Accès** : chaque appareil crée une clé ECDSA non extractible et signe ses requêtes ; le code de connexion ne sert qu'à l'enregistrer (5 appareils). Le lien est dans une base à part, `majorant-relais`, jamais sauvegardée.
- **Connecteur** (`oauth.ts`) : OAuth 2.1 avec PKCE. Le retour n'est accepté que vers les adresses de Claude (`OAUTH_REDIRECTS`), après saisie du code de connexion. Accès d'une heure, renouvelé ; seules les empreintes des jetons sont stockées.
- **Chat** (`chat.ts`, `relay/chat-service.ts`) : l'application dépose la question et jusqu'à 10 photos réduites, le relais réveille une tâche programmée de Claude par une requête vide, Claude vient lire la question et répond. L'application demande la réponse toutes les 1,2 seconde pendant une minute et demie, puis de moins en moins souvent (`pollDelay`), écran ouvert. La consigne donnée à Claude est dans `relais/CONSIGNE_CHAT.md`. Aucune limite n'est fixée ici : restent celles de Claude, 30 réveils par heure et l'abonnement. Un renvoi est toujours sans risque ; sans réponse après 35 secondes, l'application en fait un seule (`nudge`).
- **Réveil anticipé** (`relay/presence.ts`, `POST /reveil`) : ouvrir une session de Claude prend environ cinq secondes. Dès les premières lettres, une photo ou une dictée, l'application l'annonce, sans rien transmettre de ce qui est écrit. Claude attend alors la question (table `ecoute`, colonne `annonce_le`) et la reçoit avec ses photos et le dossier en un seul appel. Quitter le chat le libère, après une seconde et demie : changer de sujet n'est pas partir. Contrepartie : un message commencé puis abandonné consomme un peu d'abonnement. Une écoute coûte au plus 45 requêtes à la base, pour 50 permises ; un test le vérifie.
- **Fiche après la correction** : Claude répond d'abord, remplit la fiche ensuite. L'écran l'annonce (`filing`) jusqu'à ce que l'essai soit enregistré. Une photo envoyée dans la discussion attend aussi sa fiche (`expectsReport`) ; si ce n'est pas une copie, Claude le dit avec `sans_fiche`.
- **Enchaîner** (`nextUp` dans `planning/day-list.ts`, `justCorrected` dans `relay/chat-service.ts`, `ui/next-up.tsx`) : dès que la fiche est rendue, l'exercice suivant de la liste du jour s'affiche sous la conversation et se lance d'un appui. En grand s'il a réussi, en une ligne s'il doit reprendre. Même suite après une fiche remplie à la main (`Finished` dans `FocusScreen.tsx`). Aucun texte n'invite l'étudiant à fermer l'application pendant une attente.
- **Réponse à un exercice** (`ui/answer-sheet.tsx`, `relais/src/report.ts`, `relay/report-service.ts`, `ui/report-card.tsx`) : l'étudiant envoie sa copie (photo, dictée ou texte) et dit s'il a travaillé seul et combien de temps. Claude corrige, appelle `remplir_fiche` (résultat, cause, ce qui n'a pas marché, ce qu'il fallait faire), puis répond ; le relais refuse une réponse sans fiche, sauf raison donnée. L'application enregistre l'essai par `recordExercise`, comme une fiche remplie à la main : mêmes contrôles, même carnet d'erreurs. L'essai porte l'identifiant de l'action, il ne peut donc pas être noté deux fois, et `origin: 'genere'`, affiché « Rempli par Claude ». Si la réponse a été écrite dans la discussion, l'autonomie est inconnue : la fiche attend un appui. L'étudiant peut toujours la corriger ou la retirer.
- **Un exercice en plusieurs envois** (`pedagogy/answer-parts.ts`) : la fiche porte un verdict par question (`parts` : juste, à reprendre, absente). S'il ne renvoie que la question ratée, depuis l'exercice ou par une photo dans la discussion, `continueReport` complète la dernière fiche ouverte du même exercice : une question juste le reste, le résultat vaut pour l'exercice entier. Claude reçoit ce qui est acquis (`continuationNote`) et n'a pas à le réclamer. Chaque envoi reste un essai, avec sa durée ; terminé après une correction, il compte au mieux « avec aide ». Une erreur déjà au carnet n'y entre pas deux fois. Une fiche sans verdict par question se remplace, comme avant.
- **Dictée** (`src/audio`, `relay/dictation-service.ts`, `relais/src/dictation.ts`) : une application posée sur l'écran d'accueil de l'iPhone n'a pas accès à la reconnaissance vocale de Safari. Le son est donc enregistré ici, ramené à 16 kHz, coupé dans les silences en morceaux de trente secondes et transcrit par Whisper sur Cloudflare Workers AI. Offre gratuite : environ 210 minutes par jour ; le relais s'arrête à 120. Ni le son ni le texte n'y sont gardés, seulement la durée. Le texte revient dans le champ, à relire avant l'envoi.
- **Conversation à voix haute** (`ui/voice-call.tsx`, `audio/turn.ts`, `audio/speech.ts`) : fil `jarvis` seulement. La fin d'une phrase est repérée au volume, ou par un appui ; la réponse est dite par une voix française installée sur l'appareil. Chaque phrase est une question ordinaire, avec `voice: true`. Pour ne pas ouvrir une session de Claude à chaque phrase, `prochaine_question` accepte `attendre` : elle surveille la table `ecoute` 25 secondes au plus, et le relais ne réveille personne tant qu'une écoute est vivante. Fermer la fenêtre y met fin. Le premier échange attend l'ouverture d'une session, les suivants non.
- **Conversations** (`relay/threads.ts`, `ui/screens/AssistantScreen.tsx`) : deux côtés, au même endroit partout. Le choix est sous la saisie et reste à l'écran où qu'on en soit dans la page (`ChatSides`, dernier élément). Travail s'ouvre toujours sur le dernier message, Jarvis toujours en haut ; un message qui arrive fait descendre les deux. Rien d'autre sous la saisie : le bouton « … » ouvre le reste, une feuille côté Travail (sujets, ce que Claude reçoit, effacer), la page Personnalisation côté Jarvis (portrait, réponses, souvenirs, effacer). **Jarvis** `/jarvis`, et **Travail** `/assistant`, qui montre tous les sujets à la suite. « Demander à Claude », le même bouton sur chaque écran (`ui/chat-link.tsx`), ouvre Travail avec le sujet déjà choisi ; on revient d'où l'on vient. L'onglet rouvre le dernier côté utilisé, ou celui où une réponse attend. « Retrouver un sujet » n'affiche que ses échanges. À l'intérieur, chaque chose à faire garde son sujet : l'identifiant se déduit de l'activité (`tache:…`, `competence:…`, `chapitre:…`, `echeance:…`, `erreurs`, `recitation`). Claude ne relit que les échanges de la même conversation, avec une description de la tâche que l'étudiant peut consulter à l'écran.
- **Analyse d'un cours ou d'un TD** (`proposals.ts`, `relay/analysis-service.ts`, `pedagogy/proposal-service.ts`) : jusqu'à 20 pages, rendues en images : 1 600 px pour une page imprimée, 2 300 px pour une page sans texte, donc scannée ou manuscrite. Claude dépose cours, compétences et exercices par lots ; le relais lui signale les compétences qui ont moins de deux exercices. L'étudiant relit et décoche avant l'ajout. Tout reste `origin: 'genere'`, relié à la page d'origine, et `transcribed` sépare ce qui est relevé de ce que Claude a écrit ; ce qui existe déjà sous le même nom n'est ni doublé ni modifié. Les titres sont convertis sans LaTeX.
- **Prise de photo** (`camera/camera.ts`, `ui/camera-sheet.tsx`) : sur téléphone, le bouton photo du chat, de « Ma copie » et du cours sur papier ouvre une petite fenêtre en bas de l'écran, caméra en direct ; sur ordinateur, le choix de fichiers. L'image vient de `ImageCapture`, à la plus grande taille annoncée (sans taille demandée, Safari rend la plus petite), sinon de la vidéo. La caméra ne tourne que panneau ouvert et application visible. Chaque ouverture crée une nouvelle balise `<video>` : sous iOS 27, une balise réutilisée rétrécit l'image. Une caméra figée ou refusée laisse « Relancer la caméra » et « Photos », qui passe par l'iPhone. iOS redemande l'autorisation à chaque lancement de l'application installée, puis après dix minutes sans caméra ; une minute seulement si la caméra n'est pas demandée dans l'appui lui-même. D'où `openCamera()` dans le `onClick`, et aucune relance automatique après une absence de plus de 50 s. Une page web ne peut pas faire mieux (WebKit 327237).
- **Cours sur papier** (`documents/photo-pages.ts`, `ui/photo-course.tsx`) : les photos, dans l'ordre choisi, deviennent un PDF de la bibliothèque, sans IA. Aucune lecture d'écriture manuscrite n'est sûre : Claude signale ses doutes (`doubts`), écrit `[?]` à la place de l'illisible et indique où sont les schémas (`figures`) au lieu de les décrire. `pedagogy/transcription.ts` décide de ce qui doit être comparé : doutes, trous, schémas et toute démonstration manuscrite. Rien de cela n'entre dans le chapitre avant « C'est conforme », donné sous l'image de la page (`components/page-image.tsx`).
- **Notification du soir** (`push.ts`, `reminders.ts`, `relay/reminder-service.ts`, `public/notifications.js`) : l'application confie au relais les messages des sept prochains soirs, et les remplace quand ils changent. Toutes les cinq minutes, le relais envoie ceux dont l'heure est venue, à l'heure de Paris, une fois par soir, avec des reprises pendant 90 minutes. Le message est chiffré pour le navigateur (RFC 8291) ; le relais n'écrit qu'aux services d'Apple, Google, Mozilla et Microsoft. Claude n'est pas réveillé.
- **Mots de Jarvis** (`words.ts`, `relay/voice-service.ts`, `planning/voice.ts`) : Claude écrit le mot d'ami de l'accueil et des notifications, et la phrase sous la citation du widget, pour trois jours. L'application envoie une demande de type `mots` par le chemin du chat : une par jour, une de plus quand l'étudiant se confie, trois au plus. Claude lit le dossier et dépose ses textes avec `ecrire_mots`. Règle : ce que l'étudiant a confié oriente les mots, il n'est jamais récité. `domain/voice.ts` détecte une reprise mot pour mot ; le relais la refuse, l'application l'écarte. Une paraphrase n'est interdite que par la consigne. Sans relais, hors ligne, réglage coupé ou réponse absente : phrases préparées de `planning/word.ts`, choisies d'après des mots-clés (`needsOf`), sans IA. Récapitulatif, blagues et citations sont toujours préparés.
- **Widgets de l'iPhone** (`widgets.ts`, `relay/widget-service.ts`, `src/widgets/iphone.js`) : une PWA ne peut pas créer de widget. Réglages prépare donc un script à coller dans Scriptable, app gratuite de l'App Store. Il lit `GET /widget` avec un jeton propre à l'appareil, dont le relais ne garde que l'empreinte et qui n'existe que dans le script. Cette adresse ne rend que les champs de `WidgetData` : ni souvenirs, ni conversations, ni texte des erreurs, et aucune écriture. Refaire le script, couper l'accès ou déconnecter l'appareil rend l'ancien jeton inutile. Les « J− » se calculent sur l'iPhone ; le reste date de la dernière ouverture de Majorant, et un jour postérieur s'affiche comme inconnu. iOS décide du moment des mises à jour. Toucher un widget ouvre Scriptable, pas Majorant. Les cinq widgets au robot (`bonjour`, `mission`, `progression`, `echeance`, `citation`) lisent `planning/widget-days.ts` : mission et citation calculées pour aujourd'hui et les deux jours suivants, puis « inconnu ». La citation (`planning/quotes.ts`) est choisie dans une liste d'auteurs du domaine public, source notée, selon la situation : départ difficile, exercice qui résiste, épreuve proche, élan, jour à souffler, sens. L'accueil de l'application (`planning/welcome.ts`) dit autre chose : récapitulatif, blague, mot d'ami. Leurs fonds, tirés de l'image de l'étudiant, sont dans `src/widgets/fonds.json` et voyagent dans le script. Ils ne montrent pas de bouton « Commencer », qui ne pourrait rien lancer.
- **Formules** : Claude les écrit en LaTeX entre `$`. `relay/math-text.ts` les repère et les traduit en mots pour la lecture à voix haute ; `ui/components/MathText.tsx` les affiche avec KaTeX, embarqué et chargé à la première formule. Une formule mal écrite reste affichée en LaTeX.
- **Confidentialité** : ne partent que la question, la description de la tâche concernée, les photos et les pages choisies par l'étudiant et, si la notification est active, les titres de son programme. Les photos et pages sont effacées du relais dès la réponse, ou par le ménage de nuit après 24 heures sans réponse ; les textes et contenus relevés après 30 jours. La conversation reste sur l'appareil, hors sauvegarde.
- **Maîtrise** : une réponse de Claude ne crée aucun essai. L'étudiant enregistre lui-même son résultat.
- **Secrets du relais** : `PAIRING_CODE`, `ROUTINE_URL`, `ROUTINE_TOKEN`, `VAPID_KEY` (clé qui signe les notifications ; la changer oblige à les réactiver). Sans eux, le chat ou les notifications répondent qu'ils ne sont pas activés.

## Mode hors ligne et mises à jour

Le service worker met en cache toute l'application, ressources PDF.js comprises. Une nouvelle version est proposée par un bandeau et n'interrompt jamais une saisie. Les chemins relatifs et `HashRouter` permettent un hébergement à la racine ou dans un sous-dossier, sans configuration.

## Tests

- `mastery.test.ts` niveaux de maîtrise, connaissances, recommandation
- `session.test.ts` séance guidée, cycle d'erreur, exercices dans le plan du jour, durée de calcul sur deux ans de données
- `session-flow.test.tsx` parcours d'une séance et du carnet d'erreurs
- `logic.test.ts` dates, emploi du temps, planification, pédagogie, IA
- `storage.test.ts` dépôts, suppressions, démonstration, essais, documents, sauvegarde, passage d'une version du schéma à la suivante
- `documents.test.ts` conservation des PDF à l'octet près, plusieurs chapitres, doublons, sauvegarde
- `extraction.test.ts` lecture page par page avec PDF.js, états, reprise, relance
- `search.test.ts` recherche dans le contenu, extraits, passages, 5 000 pages
- `library.test.tsx` écrans de la bibliothèque, ouverture à une page
- `pdf-factory.ts` fabrique les PDF de test : aucun vrai document dans les tests
- `relay.test.ts` trajet complet de Claude à Majorant avec le vrai code du relais, accès refusés, répétitions
- `chat.test.ts` question, photos, réponse, réveil anticipé, coût d'une écoute, absence de plafond, ménage, connexion du connecteur ; `fake-relay.ts` fait tourner le vrai relais en mémoire
- `chat-screen.test.tsx` les deux côtés du chat, sujets, retour, notices
- `home.test.ts` une chose par matière à l'accueil, ordre, matière sans rien à faire
- `answer-screens.test.tsx` réponse envoyée depuis le chrono ou Jarvis, fiche remplie, corrigée, retirée, dictée et conversation (micro et voix simulés)
- `report.test.ts` fiche remplie par Claude, du relais à l'essai enregistré, une seule fois
- `voice-call.test.ts` son, silences, choix de la voix, appareil muet, limite gratuite de dictée, écoute du relais sans second réveil
- `day-list.test.ts`, `day-list-screens.test.tsx` liste unique : exercices choisis, matière du jour, mêmes titres partout, exercice donné dans le chat
- `training.test.ts` couverture de toutes les compétences simulée soir après soir, rythme, alternance, récitation, message du soir
- `analysis.test.ts` analyse d'un cours jusqu'au programme, conversations séparées, échéances
- `push.test.ts` chiffrement vérifié avec l'exemple de la norme, envoi à l'heure, reprises, arrêt
- `programme-screens.test.tsx` récitation, avancement, discussion d'une tâche, relecture d'une analyse
- `relay-upgrade.test.ts` mise à jour d'un appareil déjà connecté
- `math-text.test.ts` repérage des formules et lecture à voix haute
- `relay-screens.test.tsx` connexion au relais, tâche reçue signalée, déconnexion
- `widgets.test.ts` accès limité des widgets, puis le vrai script dans `fake-scriptable.ts`, qui n'accepte que les noms de la documentation de Scriptable ; l'affichage sur un vrai iPhone reste à vérifier à la main
- `acquaintance.test.ts` questions, mot du jour, nouvelles en journée, confidences absentes des notifications, fusion
- `habits.test.ts` habitudes et leurs seuils, phrases qui marchent, journal, service worker, mise à niveau de la base
- `portrait.test.ts` moment de la demande, confirmation et refus, questions de Claude, aller-retour par le relais
- `work-time.test.ts` temps de travail : moments qui se recouvrent, coupures, envois, lecture, travail ajouté
- `variants.test.ts` corrigé puis variante, famille d'exercices, demande à Claude
- `city.test.ts`, `city-balance.test.ts`, `city-screens.test.tsx` règles de la ville, 114 jours joués par un automate, coffre du soir, récolte au doigt, niveaux ; `city-engine.test.ts`, `city-plan.test.ts`, `city-traffic.test.ts` dessin, plan et circulation
- `sheets.test.ts` exercices de TD, DM et DS avant les autres, compétences et exercices reconnus à la fusion
- `app-update.test.ts` nouvelle version cherchée au retour dans l’application, rechargée une fois en place
- `priority.test.ts`, `sorted-chapter-screens.test.tsx` chapitre trié, épreuve finale cachée, fin des boucles simulée sur 25 jours, exemple corrigé après cinq minutes, fusion qui complète
- `camera.test.tsx` petite fenêtre caméra : prise, plusieurs pages, refus, relance, extinction, demande faite dans l'appui (caméra simulée)
- `photo-course.test.ts` photos réunies en PDF, ce qui doit être comparé, schémas
- `launch.test.ts` premier geste, répliques, relances et limite du relais, rôles du cours, équilibre
- `launch-screens.test.tsx` cinq minutes jusqu'au bout, sortie et retour, abandon, Accès guidé, questions de khôlle
- `flows.test.tsx` parcours utilisateur
- `screens.test.tsx` rendu de chaque écran, vide et rempli

## Jarvis

- **Faire connaissance** (`pedagogy/acquaintance.ts`, `ui/jarvis-word.tsx`) : une question à la fois, en haut de l'onglet Jarvis (à l'accueil au tout premier contact) : prénom, but, forme du jour, vacances, l'épreuve qui vient de passer, celles que Claude a écrites avec le portrait, puis la liste ; deux par jour au plus, davantage si l'étudiant en redemande. Après un arrêt avant l'objectif, il demande d'abord pourquoi, en un appui. Passée, une question ne revient pas avant deux semaines. Tout se lit, se corrige et s'efface dans l'onglet Jarvis. Rangé dans `settings.about`, donc sauvegardé, et joint au dossier que lit Claude.
- **Apprendre des actes** (`data/signals.ts`, `planning/habits.ts`) : départs, arrêts, reports, « Autre chose » et notifications arrivées sont notés dans `signals`. Le service worker note une notification au moment où elle s'affiche, dans une boîte du cache que l'application vide à l'ouverture : un message jamais arrivé ne compte pas. Les habitudes portent sur six semaines et demandent un nombre minimal d'exemples, affiché à côté ; en dessous, « je ne sais pas encore ». Un message a marché si du travail commence dans la demi-heure ; une phrase de retenue a marché si l'étudiant est resté. Conséquences sans IA : une phrase restée trois fois sans effet se retire, une phrase qui marche revient plus souvent (`provenLines`) ; un jour libre, Jarvis passe vingt minutes avant l'heure habituelle ; il parle juste avant le moment où l'étudiant lâche d'habitude (`beforeStop`).
- **Portrait** (`planning/portrait.ts`, `relay/portrait-service.ts`, `relais/src/portrait.ts`, `ui/jarvis-portrait.tsx`) : une demande de type `portrait` par semaine, dès trois jours notés et s'il y a du nouveau. Claude lit le dossier (`ce_que_montrent_ses_actes`, `portrait`) et dépose traits, preuves, évolution, réglage du ton et questions avec `ecrire_portrait`. Aucun modèle n'est entraîné : Jarvis évolue parce que le dossier s'enrichit et que l'étudiant confirme, corrige ou refuse. Un trait refusé n'y revient pas. Les mots de Jarvis sont réécrits après chaque portrait. Tout s'efface dans l'onglet Jarvis ; la copie du relais disparaît sous trente jours.
- **Mot du jour** (`planning/word.ts`) : ce qui est fait, pour quand, dans quel but, puis un encouragement tiré d'un fait vrai (essai réussi, compétence en progrès, réponse de l'étudiant). Calculé sur l'appareil, sans IA. Rien de noté ne se dit jamais « rien fait ». `cheerFor(…, shown)` : sur l'écran verrouillé, les confidences (forme, ce qui le freine, ses raisons) ne paraissent pas.
Coach de l'étudiant, avec Claude par l'abonnement. Aucun modèle local : ni l'iPhone ni l'ordinateur n'en font tourner un capable de corriger des maths.

- **Dossier** (`planning/dossier.ts`, `relay/dossier-service.ts`, `relais/src/dossier.ts`) : l'application ouverte et connectée envoie, signé, un résumé de ce qui est noté (programme du jour, compétences et niveaux, essais récents, erreurs en cours, échéances à 30 jours, emploi du temps, tâches ouvertes, jours notés sur 13 semaines avec série et record, maîtrise des chapitres en nombre). Aucun PDF. Renvoyé seulement s'il change, et toutes les 30 minutes écran ouvert. Claude le lit par l'outil `lire_dossier`, en lecture seule.
- **Souvenirs** : Claude écrit par `retenir` ce qu'il apprend de durable (objectif, difficulté, habitude…). L'onglet Jarvis les montre tous et chacun s'efface (`oublier`). 200 au plus.
- **Personnalité** : dans `relais/CONSIGNE_CHAT.md`. « Que dois-je faire maintenant ? » renvoie à la première chose affichée à l'accueil (`accueil` dans le dossier), calculée par l'application ; Claude explique, il ne recalcule pas.
- **Messages à heure fixe** (`planning/coach.ts`) : matin, trois relances (10, 25 et 45 min après le début de séance) si rien n'est commencé, bilan. Entre les deux, des nouvelles (`visitTimes`) : 10:30 et 15:00 un jour sans cours, une demi-heure après le dernier cours sinon, jamais à moins d'une heure de la séance, les quatre premiers jours. Une seule relance, à 30 min, le soir d'une épreuve, au-delà de quatre jours ou si l'étudiant le choisit. Un départ mené au bout les annule (sauf une visite une heure après, si rien n'est noté) ; un minuteur en marche les retient. Calculés par l'application et confiés au relais avec le programme du soir ; le relais envoie le plus récent qui est dû, 90 minutes de retard au plus (`envoye_jusqu`). Application fermée, rien n'est recalculé : une relance part si le travail n'a pas été noté, et elle le dit.
- **Exigence** (`planning/drive.ts`), voulue par l'étudiant : le jour a un objectif, celui des réglages, trois heures au moins. Tant qu'il n'est pas atteint, Jarvis réclame la suite, le bilan dit l'écart, et arrêter (`quitWord`) déclenche d'abord une phrase qui pique ; un second appui arrête, rien n'est bloqué. Travail noté puis plus rien : il revient 25 et 60 min après, jamais après 22 h. Il juge un choix, jamais la personne, sans citer proches ni camarades. Rien n'est exigé en « Douce », un jour « À plat » ou « Du stress », un jour de DS ou de concours, un jour réglé à zéro, ni après 22 h 30. Ce qui n'est pas noté reste inconnu, et il le dit. Les mots de Claude `more` et `quit` priment ; une réponse sans eux date d'avant et n'est plus affichée.
- **Bonne humeur** (`planning/cheer.ts`) : emoji, titre qui change chaque jour, phrase de fin. Les faits ne changent pas. Humour selon le réglage de Jarvis (sobre, léger, taquin) ; aucune blague la veille et le jour d'un DS ou d'un concours, ni quand les essais échouent (`difficultPeriod`). « Bien joué » seulement pour ce qui est noté le jour même.
- **Onglet** : `/jarvis`, au centre de la barre. « Tout de suite » lance des actions de l'application, sans IA ; les questions rapides partent à Claude.
- **Conversation** : fil `jarvis`, à part des discussions de travail (`relay/threads.ts`). Claude n'y est Jarvis qu'à cet endroit ; ailleurs, il reste un tuteur.

### Mascotte

- **Dessin** : deux allures au choix dans Personnalisation, un robot (`ui/components/Robot.tsx`, par défaut, d'après la planche de l'étudiant) et Pi (`Mascot.tsx`), un π vivant choisi auparavant. Elles partagent visage et humeurs (`face.tsx`). Le robot sait aussi lire et dormir (`posture`). Pi : Grande tête qui porte le visage, deux bras, deux pattes. Dix humeurs (`moods`) lisibles au visage, aux bras et aux pattes ; trois accessoires gagnés (étoile, lunettes, écharpe). Animations CSS de transformation et d'opacité seulement, coupées par « Animations » ou par la préférence système de mouvement réduit.
- **Humeur** (`pedagogy/mascot.ts`, fonctions pures, testées) : calculée sur l'appareil à partir des essais, erreurs, échéances, emploi du temps et de l'heure, sans appel à l'IA. Événements depuis la dernière visite (compétence maîtrisée, récompense, retour sur une compétence qui résistait, exercice difficile réussi seul, échec après effort, étourderie), puis contexte (tout est fait, soirée tardive, période difficile sans humour, DS proche, rien de noté depuis trois jours, séance pas commencée, série, matin). Les répliques varient et ne se répètent pas ; les tons notés « Ça m'aide » passent devant.
- **Claude** choisit l'humeur de ses réponses par `[humeur:X]` en tête ; l'application l'affiche sur la mascotte et le retire du texte (`splitMood`).
- **Réglages et mémoire** (`data/jarvis-store.ts`) : propres à l'appareil, dans `localStorage`, hors sauvegarde. Le ton voulu et les retours partent dans le dossier.
- **Semaine** : récapitulatif des sept derniers jours, défi du lundi au dimanche choisi par l'étudiant ou, à défaut, d'après la semaine passée, récompenses qui valorisent régularité et effort autant que réussite.
