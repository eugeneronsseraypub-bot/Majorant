-- Une conversation par chose à faire, analyse de cours et de TD, notification du soir.
ALTER TABLE questions ADD COLUMN fil TEXT NOT NULL DEFAULT '';
ALTER TABLE questions ADD COLUMN genre TEXT NOT NULL DEFAULT 'question';

-- Contenu relevé par Claude dans des pages, lot par lot. L'étudiant le relit avant de l'ajouter.
CREATE TABLE propositions (
  question TEXT NOT NULL,
  lot INTEGER NOT NULL,
  contenu TEXT NOT NULL,
  cree_le TEXT NOT NULL,
  PRIMARY KEY (question, lot)
);

-- Une ligne par appareil : le programme est remplacé à chaque ouverture de l'application.
CREATE TABLE rappels (
  appareil TEXT PRIMARY KEY,
  adresse TEXT NOT NULL,
  cle_publique TEXT NOT NULL,
  cle_auth TEXT NOT NULL,
  heure TEXT NOT NULL,
  jusqu_au TEXT NOT NULL,
  messages TEXT NOT NULL,
  envoye_le TEXT
);
