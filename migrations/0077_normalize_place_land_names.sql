-- Englische Google-Länder-/Regionsnamen auf deutsche Schreibweise angleichen
-- (z. B. Germany → Deutschland), analog zu place-value-normalize.ts

UPDATE rastplaetze SET land = 'Deutschland' WHERE lower(trim(land)) IN ('germany', 'de');
UPDATE rastplaetze SET land = 'Österreich' WHERE lower(trim(land)) IN ('austria', 'at');
UPDATE rastplaetze SET land = 'Schweiz' WHERE lower(trim(land)) IN ('switzerland', 'ch');
UPDATE rastplaetze SET land = 'Italien' WHERE lower(trim(land)) IN ('italy', 'it');
UPDATE rastplaetze SET land = 'Frankreich' WHERE lower(trim(land)) IN ('france', 'fr');
UPDATE rastplaetze SET land = 'Spanien' WHERE lower(trim(land)) IN ('spain', 'es');
UPDATE rastplaetze SET land = 'Niederlande' WHERE lower(trim(land)) IN ('netherlands', 'holland', 'nl');
UPDATE rastplaetze SET land = 'Belgien' WHERE lower(trim(land)) IN ('belgium', 'be');
UPDATE rastplaetze SET land = 'Dänemark' WHERE lower(trim(land)) IN ('denmark', 'dk');
UPDATE rastplaetze SET land = 'Polen' WHERE lower(trim(land)) IN ('poland', 'pl');
UPDATE rastplaetze SET land = 'Tschechien' WHERE lower(trim(land)) IN ('czechia', 'czech republic', 'cz');
UPDATE rastplaetze SET land = 'Kroatien' WHERE lower(trim(land)) IN ('croatia', 'hr');
UPDATE rastplaetze SET land = 'Slowenien' WHERE lower(trim(land)) IN ('slovenia', 'si');
UPDATE rastplaetze SET land = 'Portugal' WHERE lower(trim(land)) IN ('portugal', 'pt');
UPDATE rastplaetze SET land = 'Luxemburg' WHERE lower(trim(land)) IN ('luxembourg', 'lu');
UPDATE rastplaetze SET land = 'Schweden' WHERE lower(trim(land)) IN ('sweden', 'se');
UPDATE rastplaetze SET land = 'Norwegen' WHERE lower(trim(land)) IN ('norway', 'no');
UPDATE rastplaetze SET land = 'Finnland' WHERE lower(trim(land)) IN ('finland', 'fi');
UPDATE rastplaetze SET land = 'Ungarn' WHERE lower(trim(land)) IN ('hungary', 'hu');
UPDATE rastplaetze SET land = 'Griechenland' WHERE lower(trim(land)) IN ('greece', 'gr');

UPDATE rastplaetze SET bundesland = 'Bayern' WHERE lower(trim(bundesland)) = 'bavaria';
UPDATE rastplaetze SET bundesland = 'Hessen' WHERE lower(trim(bundesland)) = 'hesse';
UPDATE rastplaetze SET bundesland = 'Niedersachsen' WHERE lower(trim(bundesland)) = 'lower saxony';
UPDATE rastplaetze SET bundesland = 'Nordrhein-Westfalen' WHERE lower(replace(trim(bundesland), ' ', '-')) IN ('north-rhine-westphalia');
UPDATE rastplaetze SET bundesland = 'Rheinland-Pfalz' WHERE lower(replace(trim(bundesland), ' ', '-')) IN ('rhineland-palatinate');
UPDATE rastplaetze SET bundesland = 'Sachsen' WHERE lower(trim(bundesland)) = 'saxony';
UPDATE rastplaetze SET bundesland = 'Sachsen-Anhalt' WHERE lower(replace(trim(bundesland), ' ', '-')) IN ('saxony-anhalt');
UPDATE rastplaetze SET bundesland = 'Mecklenburg-Vorpommern' WHERE lower(replace(trim(bundesland), ' ', '-')) IN ('mecklenburg-western-pomerania');
UPDATE rastplaetze SET bundesland = 'Thüringen' WHERE lower(trim(bundesland)) = 'thuringia';
UPDATE rastplaetze SET bundesland = 'Baden-Württemberg' WHERE lower(replace(replace(trim(bundesland), 'ü', 'u'), ' ', '-')) IN ('baden-wurttemberg', 'baden-wuerttemberg');

UPDATE campingplaetze SET land = 'Deutschland' WHERE lower(trim(land)) IN ('germany', 'de');
UPDATE campingplaetze SET land = 'Österreich' WHERE lower(trim(land)) IN ('austria', 'at');
UPDATE campingplaetze SET land = 'Schweiz' WHERE lower(trim(land)) IN ('switzerland', 'ch');
UPDATE campingplaetze SET land = 'Italien' WHERE lower(trim(land)) IN ('italy', 'it');
UPDATE campingplaetze SET land = 'Frankreich' WHERE lower(trim(land)) IN ('france', 'fr');
UPDATE campingplaetze SET land = 'Spanien' WHERE lower(trim(land)) IN ('spain', 'es');
UPDATE campingplaetze SET land = 'Niederlande' WHERE lower(trim(land)) IN ('netherlands', 'holland', 'nl');
UPDATE campingplaetze SET land = 'Belgien' WHERE lower(trim(land)) IN ('belgium', 'be');
UPDATE campingplaetze SET land = 'Dänemark' WHERE lower(trim(land)) IN ('denmark', 'dk');
UPDATE campingplaetze SET land = 'Polen' WHERE lower(trim(land)) IN ('poland', 'pl');
UPDATE campingplaetze SET land = 'Tschechien' WHERE lower(trim(land)) IN ('czechia', 'czech republic', 'cz');
UPDATE campingplaetze SET land = 'Kroatien' WHERE lower(trim(land)) IN ('croatia', 'hr');
UPDATE campingplaetze SET land = 'Slowenien' WHERE lower(trim(land)) IN ('slovenia', 'si');
UPDATE campingplaetze SET land = 'Portugal' WHERE lower(trim(land)) IN ('portugal', 'pt');
UPDATE campingplaetze SET land = 'Luxemburg' WHERE lower(trim(land)) IN ('luxembourg', 'lu');
UPDATE campingplaetze SET land = 'Schweden' WHERE lower(trim(land)) IN ('sweden', 'se');
UPDATE campingplaetze SET land = 'Norwegen' WHERE lower(trim(land)) IN ('norway', 'no');
UPDATE campingplaetze SET land = 'Finnland' WHERE lower(trim(land)) IN ('finland', 'fi');
UPDATE campingplaetze SET land = 'Ungarn' WHERE lower(trim(land)) IN ('hungary', 'hu');
UPDATE campingplaetze SET land = 'Griechenland' WHERE lower(trim(land)) IN ('greece', 'gr');

UPDATE campingplaetze SET bundesland = 'Bayern' WHERE lower(trim(bundesland)) = 'bavaria';
UPDATE campingplaetze SET bundesland = 'Hessen' WHERE lower(trim(bundesland)) = 'hesse';
UPDATE campingplaetze SET bundesland = 'Niedersachsen' WHERE lower(trim(bundesland)) = 'lower saxony';
UPDATE campingplaetze SET bundesland = 'Nordrhein-Westfalen' WHERE lower(replace(trim(bundesland), ' ', '-')) IN ('north-rhine-westphalia');
UPDATE campingplaetze SET bundesland = 'Rheinland-Pfalz' WHERE lower(replace(trim(bundesland), ' ', '-')) IN ('rhineland-palatinate');
UPDATE campingplaetze SET bundesland = 'Sachsen' WHERE lower(trim(bundesland)) = 'saxony';
UPDATE campingplaetze SET bundesland = 'Sachsen-Anhalt' WHERE lower(replace(trim(bundesland), ' ', '-')) IN ('saxony-anhalt');
UPDATE campingplaetze SET bundesland = 'Mecklenburg-Vorpommern' WHERE lower(replace(trim(bundesland), ' ', '-')) IN ('mecklenburg-western-pomerania');
UPDATE campingplaetze SET bundesland = 'Thüringen' WHERE lower(trim(bundesland)) = 'thuringia';
UPDATE campingplaetze SET bundesland = 'Baden-Württemberg' WHERE lower(replace(replace(trim(bundesland), 'ü', 'u'), ' ', '-')) IN ('baden-wurttemberg', 'baden-wuerttemberg');
