-- Données d'exemple pour la base BICE (SQL Server). À charger sur des tables vides :
--   sqlcmd -S localhost -E -C -d BICE -f 65001 -i backend/seeds/bice_sample_data.sql
SET XACT_ABORT ON;
SET DATEFORMAT ymd;
BEGIN TRAN;

INSERT INTO Modele (Marque, Modele) VALUES
  (N'Renault', N'Master'),
  (N'Peugeot', N'Boxer'),
  (N'Citroën', N'Jumper'),
  (N'Iveco', N'Daily'),
  (N'Mercedes-Benz', N'Sprinter'),
  (N'Ford', N'Transit');

INSERT INTO cateorieVehicule (Nom) VALUES
  (N'Ambulance'),
  (N'VSAV'),
  (N'Fourgon pompe'),
  (N'Véhicule de liaison'),
  (N'Poste de commandement');

INSERT INTO StatutVehicule (nom, motif) VALUES
  (N'Actif', N'En service et utilisable'),
  (N'Réformé', N'Retiré du service, en attente de cession'),
  (N'Détruit', N'Détruit ou irréparable');

INSERT INTO CategorieMateriel (libelle) VALUES
  (N'Grimpe'),
  (N'Aquatique'),
  (N'Terrestre'),
  (N'Protection indiv'),
  (N'Divers');

INSERT INTO statutMateriel (nom, motif) VALUES
  (N'Opérationnel', N'Contrôlé et utilisable'),
  (N'À vérifier', N'Contrôle périodique à effectuer'),
  (N'En réparation', N'Envoyé en atelier'),
  (N'Périmé', N'Date de péremption dépassée');

INSERT INTO Vehicule ([numero d'immatriculation officiel], libelle, compteurHoraire, dateDerniereRevision, dateProchaineRevision, idModele, idCategorieVehicule, idStatutvehicule) VALUES
  (N'AB-123-CD', N'Ambulance 1',   4200, '2026-03-15', '2027-03-15', (SELECT Id FROM Modele WHERE Modele = N'Master'),   (SELECT Id FROM cateorieVehicule WHERE Nom = N'Ambulance'),             (SELECT id FROM StatutVehicule WHERE nom = N'Actif')),
  (N'BC-234-DE', N'Ambulance 2',   6150, '2026-01-20', '2027-01-20', (SELECT Id FROM Modele WHERE Modele = N'Boxer'),    (SELECT Id FROM cateorieVehicule WHERE Nom = N'Ambulance'),             (SELECT id FROM StatutVehicule WHERE nom = N'Actif')),
  (N'CD-345-EF', N'VSAV Nord',     3080, '2026-06-02', '2027-06-02', (SELECT Id FROM Modele WHERE Modele = N'Jumper'),   (SELECT Id FROM cateorieVehicule WHERE Nom = N'VSAV'),                  (SELECT id FROM StatutVehicule WHERE nom = N'Actif')),
  (N'DE-456-FG', N'VSAV Sud',      8920, '2025-11-10', '2026-11-10', (SELECT Id FROM Modele WHERE Modele = N'Daily'),    (SELECT Id FROM cateorieVehicule WHERE Nom = N'VSAV'),                  (SELECT id FROM StatutVehicule WHERE nom = N'Réformé')),
  (N'EF-567-GH', N'Fourgon pompe', 12450, '2026-02-27', '2027-02-27', (SELECT Id FROM Modele WHERE Modele = N'Sprinter'), (SELECT Id FROM cateorieVehicule WHERE Nom = N'Fourgon pompe'),        (SELECT id FROM StatutVehicule WHERE nom = N'Actif')),
  (N'FG-678-HI', N'Liaison 1',     1750, '2026-08-18', '2027-08-18', (SELECT Id FROM Modele WHERE Modele = N'Transit'),  (SELECT Id FROM cateorieVehicule WHERE Nom = N'Véhicule de liaison'),  (SELECT id FROM StatutVehicule WHERE nom = N'Actif')),
  (N'GH-789-IJ', N'PC mobile',     5300, '2026-04-09', '2027-04-09', (SELECT Id FROM Modele WHERE Modele = N'Master'),   (SELECT Id FROM cateorieVehicule WHERE Nom = N'Poste de commandement'), (SELECT id FROM StatutVehicule WHERE nom = N'Actif')),
  (N'HI-890-JK', N'Ambulance 3',  15800, '2024-09-12', '2025-09-12', (SELECT Id FROM Modele WHERE Modele = N'Daily'),    (SELECT Id FROM cateorieVehicule WHERE Nom = N'Ambulance'),             (SELECT id FROM StatutVehicule WHERE nom = N'Réformé')),
  (N'IJ-901-KL', N'VSAV Est',      9400, '2025-05-21', '2026-05-21', (SELECT Id FROM Modele WHERE Modele = N'Transit'),  (SELECT Id FROM cateorieVehicule WHERE Nom = N'VSAV'),                  (SELECT id FROM StatutVehicule WHERE nom = N'Détruit')),
  (N'JK-012-LM', N'Liaison 2',     2300, '2025-12-03', '2026-12-03', (SELECT Id FROM Modele WHERE Modele = N'Jumper'),   (SELECT Id FROM cateorieVehicule WHERE Nom = N'Véhicule de liaison'),  (SELECT id FROM StatutVehicule WHERE nom = N'Détruit'));

INSERT INTO Localisation (lieuDeStockage, idVehicule) VALUES
  (N'Véhicule', N'AB-123-CD'),
  (N'Véhicule', N'BC-234-DE'),
  (N'Véhicule', N'CD-345-EF'),
  (N'Véhicule', N'EF-567-GH'),
  (N'Entrepôt', NULL);

INSERT INTO Materiel (nombreUtilisationActuelle, nombreUtilisationMax, datePeremption, idLocalisation, idCategorieMateriel, idStatutMateriel) VALUES
  (12, 500,  '2028-05-01', (SELECT id FROM Localisation WHERE idVehicule = N'AB-123-CD'),  (SELECT id FROM CategorieMateriel WHERE libelle = N'Grimpe'),        (SELECT id FROM statutMateriel WHERE nom = N'Opérationnel')),
  (35, 500,  '2027-09-30', (SELECT id FROM Localisation WHERE idVehicule = N'BC-234-DE'),  (SELECT id FROM CategorieMateriel WHERE libelle = N'Aquatique'),        (SELECT id FROM statutMateriel WHERE nom = N'À vérifier')),
  (8,  50,   '2027-12-31', (SELECT id FROM Localisation WHERE idVehicule = N'AB-123-CD'),  (SELECT id FROM CategorieMateriel WHERE libelle = N'Terrestre'), (SELECT id FROM statutMateriel WHERE nom = N'Opérationnel')),
  (48, 50,   '2026-12-31', (SELECT id FROM Localisation WHERE idVehicule = N'CD-345-EF'),      (SELECT id FROM CategorieMateriel WHERE libelle = N'Protection indiv'), (SELECT id FROM statutMateriel WHERE nom = N'À vérifier')),
  (200, 2000, NULL,        (SELECT id FROM Localisation WHERE idVehicule = N'BC-234-DE'),  (SELECT id FROM CategorieMateriel WHERE libelle = N'Divers'),              (SELECT id FROM statutMateriel WHERE nom = N'Opérationnel')),
  (1,  1,    '2026-06-30', (SELECT id FROM Localisation WHERE idVehicule IS NULL),    (SELECT id FROM CategorieMateriel WHERE libelle = N'Protection indiv'),    (SELECT id FROM statutMateriel WHERE nom = N'Périmé')),
  (0,  1,    '2028-01-15', (SELECT id FROM Localisation WHERE idVehicule IS NULL),    (SELECT id FROM CategorieMateriel WHERE libelle = N'Grimpe'),    (SELECT id FROM statutMateriel WHERE nom = N'Opérationnel')),
  (640, 3000, NULL,        (SELECT id FROM Localisation WHERE idVehicule = N'EF-567-GH'),   (SELECT id FROM CategorieMateriel WHERE libelle = N'Aquatique'),       (SELECT id FROM statutMateriel WHERE nom = N'En réparation')),
  (90, 3000, NULL,         (SELECT id FROM Localisation WHERE idVehicule IS NULL), (SELECT id FROM CategorieMateriel WHERE libelle = N'Terrestre'),     (SELECT id FROM statutMateriel WHERE nom = N'Opérationnel'));

INSERT INTO Intervention (intitule, dateDépart, dateRetour, localisation, idVehicule) VALUES
  (N'Malaise sur la voie publique',     '2026-10-01 08:15', '2026-10-01 09:40', N'Rue de la République, Lyon',     N'AB-123-CD'),
  (N'Accident de la route',             '2026-10-03 17:30', '2026-10-03 19:05', N'A6 sortie Villefranche',         N'BC-234-DE'),
  (N'Départ de feu - local technique',  '2026-10-07 02:10', '2026-10-07 04:20', N'Zone industrielle Nord',         N'EF-567-GH'),
  (N'Transport inter-hospitalier',      '2026-10-12 10:00', '2026-10-12 12:30', N'Hôpital Édouard Herriot',        N'CD-345-EF'),
  (N'Chute d''une personne âgée',       '2026-10-15 14:45', '2026-10-15 16:00', N'Place Bellecour, Lyon',          N'AB-123-CD'),
  (N'Coordination exercice de secours', '2026-10-18 09:00', NULL,               N'Parc de la Tête d''Or',          N'GH-789-IJ'),
  (N'Malaise sur un chantier',          '2026-10-20 11:20', NULL,               N'Chantier ZAC Confluence',        N'BC-234-DE');

COMMIT;
