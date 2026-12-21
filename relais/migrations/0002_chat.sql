-- Chat : questions de l'étudiant, photos (effacées dès la réponse) et réponses de Claude.
CREATE TABLE questions (
  id TEXT PRIMARY KEY,
  appareil TEXT NOT NULL,
  sujet TEXT NOT NULL,
  texte TEXT NOT NULL,
  photos INTEGER NOT NULL,
  cree_le TEXT NOT NULL,
  pris_le TEXT,
  reponse_seq INTEGER
);

CREATE INDEX questions_par_date ON questions (cree_le);

CREATE TABLE photos (
  question TEXT NOT NULL,
  numero INTEGER NOT NULL,
  appareil TEXT NOT NULL,
  contenu TEXT NOT NULL,
  cree_le TEXT NOT NULL,
  PRIMARY KEY (question, numero)
);

CREATE TABLE reponses (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  question TEXT NOT NULL UNIQUE,
  appareil TEXT NOT NULL,
  texte TEXT NOT NULL,
  cree_le TEXT NOT NULL
);

-- Chaque réveil de Claude consomme l'abonnement : ils sont comptés et plafonnés.
CREATE TABLE reveils (cree_le TEXT NOT NULL);

-- Connexion du connecteur (OAuth). Seules les empreintes des jetons sont gardées.
CREATE TABLE jetons (
  empreinte TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  defi TEXT,
  retour TEXT,
  expire_le INTEGER NOT NULL
);
