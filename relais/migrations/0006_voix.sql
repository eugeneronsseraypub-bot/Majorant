-- Réponse à un exercice : Claude remplit la fiche avant de répondre. Question dite à voix haute : réponse courte, à écouter.
ALTER TABLE questions ADD COLUMN fiche INTEGER NOT NULL DEFAULT 0;
ALTER TABLE questions ADD COLUMN voix INTEGER NOT NULL DEFAULT 0;

-- Pendant une conversation, Claude reste à l'écoute : inutile de le réveiller à chaque phrase. Une seule ligne.
CREATE TABLE ecoute (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  jusqu_a TEXT NOT NULL,
  finie_le TEXT
);

-- Durée dictée, pour rester dans l'offre gratuite. Ni le son ni le texte n'y figurent.
CREATE TABLE dictees (cree_le TEXT NOT NULL, secondes INTEGER NOT NULL);
