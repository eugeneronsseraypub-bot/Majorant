CREATE TABLE appareils (
  id TEXT PRIMARY KEY,
  nom TEXT NOT NULL,
  cle TEXT NOT NULL,
  curseur INTEGER NOT NULL,
  cree_le TEXT NOT NULL,
  vu_le TEXT
);

CREATE TABLE actions (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  cle TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  contenu TEXT NOT NULL,
  cree_le TEXT NOT NULL
);

CREATE INDEX actions_par_date ON actions (cree_le);
