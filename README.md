# Majorant

Pilotage de prépa PCSI : travail du jour, échéances, emploi du temps, chapitres, compétences, erreurs et documents. L'application fonctionne hors ligne, sans compte et sans IA. Les données restent sur l'appareil.

## Lancer sur Windows

Prérequis : [Node.js](https://nodejs.org) LTS (développé et testé avec la version 26). Dans un terminal ouvert dans ce dossier :

```powershell
npm install
npm run dev
```

Ouvre ensuite http://localhost:5173.

Si PowerShell refuse d'exécuter `npm` (« l'exécution de scripts est désactivée »), utilise `npm.cmd` à la place. Si `npm` est introuvable juste après l'installation de Node.js, ouvre un nouveau terminal.

## Installer sur l'iPhone

iOS exige une adresse HTTPS pour installer l'application et l'utiliser hors ligne. GitHub Pages la fournit gratuitement : à chaque envoi sur la branche `main`, `.github/workflows/deploy.yml` lance les tests, compile et publie sur `https://<compte>.github.io/Majorant/` (majuscule comprise : l'adresse reprend le nom exact du dépôt). Réglage unique dans le dépôt : Settings > Pages > Source > **GitHub Actions**.

1. Sur l'iPhone, ouvre l'adresse dans **Safari**.
2. Partager > **Sur l'écran d'accueil**.
3. Lance Majorant depuis son icône et laisse-le ouvert une à deux minutes avec du réseau : il se télécharge pour le mode hors ligne.

Les chemins sont relatifs : la même version fonctionne à la racine d'un domaine ou dans un sous-dossier. Le dépôt est public : `.gitignore` en exclut les PDF, les sauvegardes et les dossiers de documents.

Seul le code de l'application est mis en ligne. Tes données et tes PDF ne quittent pas l'appareil.

**Aperçu rapide sans hébergement :** `npm run dev -- --host`, puis ouvre depuis l'iPhone l'adresse `Network` affichée, sur le même Wi-Fi. Cela suffit pour essayer l'interface, mais pas pour installer l'application ni l'utiliser hors ligne.

## Données et sauvegarde

- Chaque appareil et chaque adresse a ses propres données. **Il n'y a pas de synchronisation automatique** entre l'iPhone et le PC.
- Réglages > Sauvegarde crée un fichier `.zip`. Fais-le chaque semaine et garde-le hors de l'appareil.
- Pour passer d'un appareil à l'autre : sauvegarde sur le premier, puis « Restaurer » et « Fusionner » sur le second.
- Vider les données du navigateur, ou supprimer l'application de l'iPhone, efface tout.

## Commandes

| Commande | Effet |
| --- | --- |
| `npm run dev` | Serveur de développement |
| `npm test` | Tests automatisés |
| `npm run typecheck` | Vérification des types |
| `npm run build` | Version de production dans `dist/` |
| `npm run preview` | Sert `dist/` sur http://localhost:4173 |
| `npm run icons` | Régénère les icônes |
| `npm run ville` | Repeint les images de la ville (Chrome nécessaire) |

## Documentation

[ARCHITECTURE.md](ARCHITECTURE.md), [DATA_MODEL.md](DATA_MODEL.md), [AUDIT_DOCUMENTS.md](AUDIT_DOCUMENTS.md), [ROADMAP.md](ROADMAP.md), [CLAUDE.md](CLAUDE.md)
