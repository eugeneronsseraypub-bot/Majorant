# Majorant — instructions permanentes

Application personnelle de pilotage de prépa PCSI. PWA locale, installée sur iPhone 13 Pro et utilisée aussi sur Windows. Un seul utilisateur, pas de serveur, budget 0 €.

## Commandes

```
npm install        # copie aussi les ressources PDF.js dans public/pdfjs
npm run dev        # http://localhost:5173
npm run typecheck
npm test
npm run build      # typage + build de production dans dist/
```

Avant de déclarer un travail terminé : `npm run typecheck`, `npm test`, `npm run build`, puis vérification dans un navigateur en 390 × 844. Les tests jsdom ne voient ni la mise en page ni certains plantages de vrais navigateurs.

## Architecture (détails : ARCHITECTURE.md)

- `src/domain` types (schémas Zod), dates, libellés. Ne dépend de rien.
- `src/data` Dexie, dépôts, opérations multi-tables, démonstration.
- `src/planning`, `src/pedagogy` règles métier. Fonctions pures, sauf `review-service.ts` et `practice-service.ts`.
- `src/documents`, `src/backup`, `src/ai` modules autonomes.
- `src/ui` React uniquement.

## Règles

1. L'interface n'importe jamais Dexie ni `src/data/db`. Elle lit `useWorkspace()` et écrit par les dépôts, `commands.ts` ou les services.
2. Aucun calcul métier dans un composant : il va dans `planning` ou `pedagogy`, avec un test.
3. Modèle de données : modifier `domain/schema.ts`, ajouter un `this.version(n)` dans `data/db.ts` sans toucher aux précédents, augmenter `SCHEMA_VERSION`, convertir les anciennes sauvegardes dans `upgradeData`, mettre à jour DATA_MODEL.md.
4. Les valeurs énumérées stockées (`a_faire`, `ds`…) sont définitives ; seuls les libellés changent.
5. Dates civiles en `AAAA-MM-JJ` via `domain/dates.ts`. Jamais `toISOString().slice(0, 10)` sur l'heure courante : le jour serait faux la nuit.
6. Aucune clé API, aucun secret dans le dépôt, le navigateur ou IndexedDB. Un fournisseur d'IA distant passe par un relais serveur.
7. L'application doit rester utilisable hors ligne et sans IA. Aucun CDN, aucune police ou ressource distante.
8. Ne jamais supprimer une fonctionnalité ou des données existantes lors d'une évolution sans demande explicite.
9. Toute donnée d'exemple porte `demo: true`.
10. Une compétence ne progresse que par des essais (`attempts`), jamais par auto-évaluation, lecture du cours ou question facile. Une erreur reliée à une compétence n'est corrigée que par deux exercices différents réussis seul, à 3 jours d'écart. Le barème est dans ARCHITECTURE.md.
11. Ne jamais attribuer un contenu au professeur sans choix de l'étudiant. Tout contenu généré porte `origin: 'genere'` et reste signalé à l'écran.
12. Un PDF stocké n'est pas un PDF lu : ne jamais laisser croire que l'application ou une IA connaît le contenu d'un document sans texte extrait et transmis. Les originaux ne sont jamais modifiés. État réel : AUDIT_DOCUMENTS.md. Les PDF des dossiers `01-cours (1)` à `05-DS` appartiennent à l'étudiant : lecture seule, jamais publiés.
13. Ne pas affirmer qu'une fonction marche sans l'avoir testée ; signaler ce qui ne l'a pas été.

## Interface

- Français, tutoiement, apostrophe typographique (’), phrases courtes.
- Cinq onglets au maximum. Un contenu secondaire va dans une section repliée.
- Une seule couleur d'accent ; les couleurs de matière se limitent à des pastilles ; le rouge signale l'urgence.
- Pas d'animation décorative. Zones tactiles de 44 px, champs à 16 px (sinon iOS zoome).
- Composants dans `ui/components`, formulaires dans `ui/forms.tsx`, couleurs dans `ui/styles.css` (clair et sombre).
- L'accueil répond à une question : que dois-je faire maintenant ?
