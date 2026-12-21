-- Jarvis : dossier de l'étudiant envoyé par l'application, et ce que Claude retient de lui.
-- Le dossier est remplacé à chaque envoi ; il ne contient aucun PDF.
CREATE TABLE dossiers (
  appareil TEXT PRIMARY KEY,
  contenu TEXT NOT NULL,
  maj_le TEXT NOT NULL
);

-- Souvenirs : l'étudiant les voit tous dans l'application et peut en effacer.
CREATE TABLE souvenirs (
  id TEXT PRIMARY KEY,
  sujet TEXT NOT NULL,
  texte TEXT NOT NULL,
  cree_le TEXT NOT NULL,
  maj_le TEXT NOT NULL
);

-- Messages de Jarvis à heure fixe : dernier envoyé, « AAAA-MM-JJ HH:MM ».
ALTER TABLE rappels ADD COLUMN envoye_jusqu TEXT;
