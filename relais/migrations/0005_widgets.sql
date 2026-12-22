-- Widgets de l'iPhone : un jeton de lecture par appareil. Seule son empreinte est gardée.
CREATE TABLE widgets (
  appareil TEXT PRIMARY KEY,
  empreinte TEXT NOT NULL UNIQUE,
  cree_le TEXT NOT NULL,
  vu_le TEXT
);
