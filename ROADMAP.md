# Feuille de route

## Version 0.1, fondations (21 décembre 2026)

Livré : accueil avec priorité du jour, tâches, échéances, emploi du temps, matières, chapitres, compétences, carnet d'erreurs, bibliothèque PDF, révisions espacées, sauvegarde et restauration, mode hors ligne, thèmes clair et sombre, données de démonstration.

### Reste à vérifier

Ces points n'ont pas pu être testés pendant le développement, faute d'iPhone ou de documents réels :

- [ ] Installation et usage sur l'iPhone 13 Pro (Safari) : encoche, clavier, mode hors ligne.
- [ ] Enregistrement d'une sauvegarde par la feuille de partage d'iOS.
- [x] Import de vrais PDF : 61 documents de mathématiques, sur ordinateur (21 décembre 2026).
- [ ] Vrais cours scannés ; grosse bibliothèque et sa sauvegarde sur iPhone.
- [x] Bandeau « Nouvelle version disponible » lors d'une vraie mise à jour (vérifié sur ordinateur le 21 décembre 2026, données de la version 1 conservées).

## Assistant IA autonome

Moteur : Claude, par l'abonnement de l'étudiant, à travers un relais gratuit. OpenJarvis étudié et écarté (ordinateur trop juste).

- [x] **Étape 0, preuve** (21 décembre 2026) : Claude crée une tâche depuis le cloud, sans passer par le PC ; elle apparaît sur l'iPhone.
- [x] **Étape 1, chat avec photos** (21 décembre 2026) : vraie connexion du connecteur, questions, photos et réponses. Première photo réelle corrigée en 22 secondes ; exactitude des corrections à suivre à l'usage.
- [ ] **Étape 1 bis** : programme adapté aux DS (planning annuel) et aux khôlles (chaque semaine), transmis par l'étudiant ; historique et annulation, origine « généré » sur les tâches.
- [ ] **Étape 2, programme et cours** : programme par compétences, notification du soir, une discussion par tâche, analyse de cours et de TD avec relecture. Écrit et testé sur ordinateur le 21 décembre 2026. À vérifier : notification sur l'iPhone, qualité d'une analyse sur un vrai cours.
- [ ] **Étape 3, tests** : réponses corrigées par l'IA, contestables.
- [ ] **Étape 4, écran d'accueil de l'iPhone** : widget du programme.
- [ ] **Étape 5, DS** : copie analysée par Claude. Pas de mode khôlle (décision du 21 décembre 2026).

## Mission 02, le cerveau pédagogique

- [x] **Lot 1, connaissances et preuves** (21 décembre 2026) : connaissances et exercices par chapitre, essais, maîtrise calculée sur les résultats, bilan de chapitre avec prochain exercice, plusieurs PDF dès la création d'un chapitre, origine des contenus, renvoi vers une page de PDF.
- [x] **Audit de la bibliothèque** (21 décembre 2026) : voir AUDIT_DOCUMENTS.md.
- [x] **Lot 2, apprentissage actif** (21 décembre 2026) : séance guidée en six étapes, cycle erreur → cause → exercice adapté → vérification au moins 3 jours plus tard, exercices recommandés dans le plan de la journée.
- [ ] **Lot 3, documents** (détail dans AUDIT_DOCUMENTS.md) :
  - [x] D1 (21 décembre 2026) : un document dans plusieurs chapitres, empreinte et détection des doublons, origine, sauvegarde économe en mémoire.
  - [x] D2 (21 décembre 2026) : extraction du texte page par page, pages scannées ou illisibles signalées.
  - [x] D3 (21 décembre 2026) : recherche dans le contenu, avec extrait, document et page.
  - [ ] D4 : reconnaissance de caractères facultative, après essai sur de vrais scans.
  - [ ] D5 : passages sourcés pour l'IA. La recherche de passages est prête ; choix des passages et envoi avec le lot 5.
- [ ] **Lot 4, DS chronométré**. Le mode khôlle est abandonné (décision du 21 décembre 2026).
- [x] Jarvis J1 à J4 (21 décembre 2026) : dossier, souvenirs, onglet, personnalité, messages du matin, relance et bilan. J5, messages rédigés chaque matin par Claude, après essai sur iPhone.
- [ ] **Lot 5, pont vers Claude sans API payante** : export du contexte d'un chapitre, import contrôlé, contenu généré gardé à part jusqu'à validation.

Limites actuelles : les résultats sont déclarés par l'étudiant, l'application ne corrige pas les copies ; les formules se saisissent en texte simple.

## Prochaines étapes

### 0.2 Mise en service
- [ ] Publier `dist/` sur un hébergeur gratuit en HTTPS et installer l'application sur l'iPhone.
- [x] Rappel de sauvegarde sur l’accueil, après une semaine de travail sans copie (21 décembre 2026).
- [ ] Saisie rapide d'un emploi du temps complet (dupliquer un créneau, un jour).

### 0.3 Résultats et progression
- [ ] Notes de DS, DM et khôlles, avec barème, moyenne de classe et rang.
- [ ] Analyse d'un DS : points perdus par exercice et par cause, reliés au carnet d'erreurs.
- [ ] Courbes de progression par matière, à partir des notes et de l'historique `reviews`.

### 0.4 Travail guidé
- [x] TD : exercices d'un chapitre, état, exercices à refaire (mission 02, lot 1).
- [ ] Khôlles : programme de la semaine, comme échéance qui oriente le travail du soir.
- [ ] Minuteur de séance et comparaison entre durée estimée et durée réelle.
- [ ] Répartition d'un gros travail sur plusieurs jours avant une échéance.

### 0.5 Documents
- [x] Extraction du texte et recherche dans le contenu des PDF (mission 02, lot 3).
- [x] Lien, saisi à la main, entre une page précise et une connaissance ou un exercice (mission 02, lot 1).
- [ ] Lien entre une page précise et une erreur.
- [ ] Défilement continu et zoom par pincement.

### 0.6 Assistance IA (facultative)
- [ ] Préparer une demande à copier dans Claude à partir d'un chapitre ou d'une erreur. Sans clé ni coût supplémentaire.
- [ ] Fournisseur distant par relais serveur, si un budget est décidé.

### Plus tard
- [ ] Synchronisation entre appareils : marqueurs de suppression, puis échange par fichier ou service gratuit.
- [ ] Statistiques de temps de travail et bilan hebdomadaire.
