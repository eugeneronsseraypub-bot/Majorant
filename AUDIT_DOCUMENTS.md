# Bibliothèque documentaire : état réel

21 décembre 2026, écrit pour le schéma de données version 3. Cette page remplace l'audit du même jour (version 2), qui concluait : « Majorant range et affiche les PDF, il n'en lit pas le contenu. » Les étapes D1, D2 et D3 proposées alors sont développées, et D5 est préparée.

**Conclusion : Majorant lit désormais le texte des PDF qui en contiennent, page par page, et le retrouve. Il ne lit ni les scans, ni les schémas, et mal les formules. Claude ne consulte pas la bibliothèque : il ne reçoit que les pages que l'étudiant choisit de faire analyser, sous forme d'images.**

## Résultat par point

| # | Point | Avant | Maintenant |
| --- | --- | --- | --- |
| 1 | PDF originaux conservés intégralement | Oui, deux risques | Oui, empreinte enregistrée, sauvegarde fichier par fichier |
| 2 | Texte extrait et indexé localement | Non | Oui, si le PDF contient du texte |
| 3 | Recherche par contenu | Non | Oui |
| 4 | Extraits reliés à leur document et à leur page | Non | Oui, dans les résultats de recherche |
| 5 | Plusieurs documents par chapitre | Oui | Oui |
| 6 | Un document dans plusieurs chapitres, sans copie | Non | Oui |
| 7 | Scans identifiés | Non | Oui, par présomption |
| 8 | Recherche de passages pour une future IA | Non | Prête, reliée à rien |

## Ce qui fonctionne

### D1. Rattachement et intégrité
- `documents.chapterIds` : un seul fichier, autant de chapitres que voulu.
- Empreinte SHA-256 à l'import. Un fichier déjà connu n'est pas recopié : ses nouveaux chapitres s'ajoutent à la fiche existante, et l'application l'annonce. Le nom, le type et l'origine déjà choisis ne changent pas.
- Les documents importés avant cette version reçoivent leur empreinte au démarrage. Leurs doublons sont signalés dans Documents ; « Réunir » demande une confirmation, garde tous les chapitres et tous les renvois.
- Origine : professeur, personnel, généré ou « à préciser ». Elle n'est jamais devinée.
- Sauvegarde et restauration traitent les PDF un par un et contrôlent taille et empreinte avant toute écriture. Un PDF absent de l'appareil est signalé et n'empêche plus la restauration du reste.

### D2. Lecture page par page
- Table `documentPages` : document, numéro, texte, état, version de l'extracteur.
- Elle démarre seule, en arrière-plan, reprend après une fermeture et ne touche jamais au PDF. « Relire le texte », dans la fiche d'un document, la relance.

| État | Signification |
| --- | --- |
| `texte` | texte exploitable |
| `vide` | rien sur la page, ou rien que PDF.js sache lire |
| `scan` | une image couvre l'essentiel de la page, presque pas de texte |
| `a_verifier` | contenu visible sans texte exploitable, ou texte illisible |
| `echec` | la page n'a pas pu être lue |

### D3. Recherche dans le contenu
- Tous les mots doivent être sur la page. Accents, majuscules et pluriels simples sont ignorés.
- Chaque résultat montre le document, la matière, les chapitres, la page et l'extrait ; il ouvre le PDF à cette page. Le retour retrouve la recherche.
- Filtres par matière et par chapitre. L'écran indique combien de pages la recherche ne voit pas.

### D5. Préparation pour l'IA
- `findPassages` renvoie des passages avec document, page et origine ; `toContextBlocks` les met au format attendu par `AIProvider`.
- Rien n'appelle encore ces fonctions dans l'interface. L'analyse d'un cours passe par un autre chemin : les pages choisies partent en images par le relais (ARCHITECTURE.md, « Relais »).

## Mesures

Sur ordinateur, dans le navigateur, avec la version de production.

| Essai | Résultat |
| --- | --- |
| 61 vrais PDF de cours (10,3 Mo, 260 pages) | import 7,5 s, tout lu en 13 s, aucun blocage de plus de 50 ms |
| Réimport des 61 mêmes fichiers renommés | 0,7 s, aucune copie créée |
| 3 PDF de 40 Mo | import 1,2 s, un blocage de 0,3 s |
| Recherche parmi 5 000 pages ajoutées | 0,5 s la première fois, 0,3 s ensuite |
| Sauvegarde de 131 Mo | mémoire JavaScript de 34 à 96 Mo (ancien code, 120 Mo : de 47 à 247 Mo) |
| Restauration de 131 Mo | mémoire JavaScript de 57 à 142 Mo |
| Sauvegarde, effacement, restauration | fiches identiques, empreinte de chaque PDF identique |
| Serveur arrêté | recherche, ouverture à la page et retour fonctionnent |

Les valeurs de mémoire sont des mesures uniques et approchées, données par le navigateur.

## Limites

- **Formules.** Fractions, sommes, matrices et indices sortent dans le désordre. On retrouve une page par ses mots, pas par une formule. La page affichée reste la référence.
- **Schémas et figures.** Ils ne sont pas lus. Une page contenant du texte et un schéma est classée `texte`.
- **Scans.** Ils sont repérés, pas lus (étape D4). « Scan » est une présomption, testée sur des PDF fabriqués : aucun vrai scan n'était disponible.
- **PDF endommagés.** PDF.js ne signale pas un contenu de page abîmé : la page est alors classée `vide`. Si une page manque dans la structure du fichier, celles qui la suivent peuvent ne pas être comptées.
- **Recherche littérale.** Elle ne connaît ni synonymes ni fautes de frappe. L'absence de résultat ne prouve pas l'absence dans le cours.
- **Sauvegarde sans les PDF.** Elle omet aussi les fiches des documents, donc leur classement.
- **Texte extrait.** Il n'est pas dans la sauvegarde : il se recalcule après une restauration.
- **Non vérifié** : iPhone, vrais scans, bibliothèque de plus de 131 Mo.

## Reste à faire

**D4, reconnaissance de caractères, facultative.** Sur demande, sur les pages `scan`, sur l'appareil et hors ligne ; texte marqué comme à vérifier. À décider après un essai sur de vrais scans. Les 61 documents de mathématiques fournis n'en ont pas besoin.

**D5, raccordement, avec le lot 5.** L'étudiant doit voir et choisir les passages avant tout envoi.

## Couverture par les tests

- `extraction.test.ts` : états des pages, reprise, relance, échec isolé, original intact, vrais appels à PDF.js sur des PDF fabriqués.
- `search.test.ts` : mot absent du nom du fichier, extraits, filtres, accents, passages sourcés, 5 000 pages.
- `documents.test.ts` : octets conservés, plusieurs chapitres, doublons, réunion, sauvegarde et restauration.
- `storage.test.ts` : passage d'une base et d'une sauvegarde de la version 2 à la version 3.
- `library.test.tsx` : écrans, message de doublon, ouverture à la page.

Vérifié à la main dans un navigateur, pas par un test automatique : fonctionnement hors ligne, mémoire, vrais PDF, affichage en 390 × 844 et sur ordinateur.
