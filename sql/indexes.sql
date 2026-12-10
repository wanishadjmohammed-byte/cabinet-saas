-- Index manquants sur les tables principales.
-- À exécuter une fois dans l'éditeur SQL de Supabase (idempotent).
--
-- Postgres ne crée PAS d'index automatiquement sur une clé étrangère : sans
-- ceux-ci, chaque total par patient et chaque liste triée fait un parcours
-- complet de la table. Les tables ajoutées plus tard (certificats,
-- comptes_rendus, factures) ont déjà le leur — voir certificats.sql et
-- documents.sql ; les trois tables du cœur métier n'en avaient aucun.

-- ── Consultations ────────────────────────────────────────────────────────────
-- patient_id : totaux dus par patient (liste des patients, suivi de paiement,
-- dossier patient du kanban).
create index if not exists consultations_patient_id_idx on consultations (patient_id);
-- rdv_id : getConsultationByRdvId, appelé à chaque glissement de carte.
create index if not exists consultations_rdv_id_idx on consultations (rdv_id);
-- created_at : tri de la liste paginée.
create index if not exists consultations_created_at_idx on consultations (created_at desc);
-- date : statistiques et agrégats par période.
create index if not exists consultations_date_idx on consultations (date);

-- ── Versements ───────────────────────────────────────────────────────────────
create index if not exists versements_patient_id_idx on versements (patient_id);
create index if not exists versements_created_at_idx on versements (created_at desc);
create index if not exists versements_date_idx on versements (date);

-- ── Rendez-vous ──────────────────────────────────────────────────────────────
-- date : le kanban et la vue semaine filtrent toujours sur une plage de dates.
create index if not exists rendez_vous_date_idx on rendez_vous (date);
create index if not exists rendez_vous_patient_id_idx on rendez_vous (patient_id);

-- ── Coûts ────────────────────────────────────────────────────────────────────
create index if not exists couts_date_idx on couts (date);

-- ── Patients ─────────────────────────────────────────────────────────────────
-- created_at : tri de la liste paginée.
create index if not exists patients_created_at_idx on patients (created_at desc);

-- ── Recherche patient (optionnel mais recommandé) ────────────────────────────
-- La recherche utilise ILIKE '%texte%', qu'un index btree ne peut pas servir.
-- pg_trgm rend ces recherches indexables ; sans ça, chaque frappe dans le champ
-- de recherche parcourt toute la table patients. Utile à partir de quelques
-- milliers de patients.
create extension if not exists pg_trgm;
create index if not exists patients_nom_trgm_idx on patients using gin (nom gin_trgm_ops);
create index if not exists patients_prenom_trgm_idx on patients using gin (prenom gin_trgm_ops);
create index if not exists patients_telephone_trgm_idx on patients using gin (telephone gin_trgm_ops);
