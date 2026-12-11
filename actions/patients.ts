"use server"

import { db } from "@/lib/db"
import {
  patients, consultations, versements, comptesRendus, certificats,
} from "@/lib/db/schema"
import { eq, desc, ilike, or, sql, count } from "drizzle-orm"
import { nextRef } from "@/lib/db/nextRef"
import { requireUser, requireRole, canEditMedical } from "@/lib/auth/guard"
import { revalidatePath } from "next/cache"
import { clampLimit, clampOffset, type Page } from "@/lib/pagination"
import { z } from "zod"

const patientSchema = z.object({
  nom: z.string().min(2, "Nom requis"),
  prenom: z.string().min(2, "Prénom requis"),
  telephone: z.string().min(8, "Téléphone requis"),
  dateNaissance: z.string().optional().nullable(),
  sexe: z.enum(["H", "F"]).optional().nullable(),
  pathologie: z.string().optional().nullable(),
  notesMedicales: z.string().optional().nullable(),
})

export type PatientFormData = z.infer<typeof patientSchema>


export async function getPatients(search?: string) {
  try {
    return db.query.patients.findMany({
      where: search
        ? or(
            ilike(patients.nom, `%${search}%`),
            ilike(patients.prenom, `%${search}%`),
            ilike(patients.telephone, `%${search}%`)
          )
        : undefined,
      orderBy: desc(patients.createdAt),
    })
  } catch {
    return []
  }
}

export async function getPatientInfo(id: string) {
  await requireUser()
  return db.query.patients.findFirst({ where: eq(patients.id, id) })
}

// ─── Dossier médical complet (historique) ────────────────────────────────────

export type HistoriqueConsultation = {
  id: string
  ref: string
  date: string
  prixFinal: number
  serviceId: string | null
  service: string | null
  medecin: string | null
  diagnostic: string | null
  ordonnance: string | null
  notesMedicales: string | null
}

export type HistoriqueCompteRendu = {
  id: string
  ref: string
  date: string
  type: string
  motif: string | null
  contenu: string | null
  medecin: string | null
}

export type HistoriqueCertificat = {
  id: string
  ref: string
  date: string
  nature: "arret" | "prolongation" | "reprise"
  nombreJours: number | null
  dateDebut: string | null
  dateFin: string | null
  dateReprise: string | null
}

export type PatientHistorique = {
  patient: {
    id: string
    ref: string
    nom: string
    prenom: string
    telephone: string
    dateNaissance: string | null
    sexe: "H" | "F" | null
    pathologie: string | null
    notesMedicales: string | null
    inscritLe: string
  }
  consultations: HistoriqueConsultation[]
  comptesRendus: HistoriqueCompteRendu[]
  certificats: HistoriqueCertificat[]
  montantDu: number
  totalVerse: number
  /** Faux pour une réceptionniste : les champs médicaux sont alors vides. */
  medicalVisible: boolean
}

/**
 * Tout l'historique d'un patient, destiné au dossier consultable depuis le
 * kanban. `excludeConsultationId` retire la consultation en cours d'édition.
 * Les champs médicaux sont masqués aux rôles non soignants.
 */
export async function getPatientHistorique(
  id: string,
  excludeConsultationId?: string
): Promise<PatientHistorique | null> {
  const me = await requireUser()
  const medOk = canEditMedical(me.role)

  const patient = await db.query.patients.findFirst({ where: eq(patients.id, id) })
  if (!patient) return null

  const [consults, crs, certs, vers] = await Promise.all([
    db.query.consultations.findMany({
      where: eq(consultations.patientId, id),
      with: { service: true, medecin: true },
      orderBy: [desc(consultations.date), desc(consultations.createdAt)],
    }),
    db.query.comptesRendus.findMany({
      where: eq(comptesRendus.patientId, id),
      with: { medecin: true },
      orderBy: [desc(comptesRendus.date), desc(comptesRendus.createdAt)],
    }),
    db.query.certificats.findMany({
      where: eq(certificats.patientId, id),
      orderBy: [desc(certificats.date), desc(certificats.createdAt)],
    }),
    db.query.versements.findMany({ where: eq(versements.patientId, id) }),
  ])

  const montantDuCalc = consults.reduce((s, c) => s + c.prixFinal, 0)

  return {
    patient: {
      id: patient.id,
      ref: patient.ref,
      nom: patient.nom,
      prenom: patient.prenom,
      telephone: patient.telephone,
      dateNaissance: patient.dateNaissance,
      sexe: patient.sexe,
      pathologie: patient.pathologie,
      notesMedicales: medOk ? patient.notesMedicales : null,
      inscritLe: patient.createdAt.toISOString(),
    },
    consultations: consults
      .filter((c) => c.id !== excludeConsultationId)
      .map((c) => ({
        id: c.id,
        ref: c.ref,
        date: c.date,
        prixFinal: c.prixFinal,
        serviceId: c.serviceId,
        service: c.service?.nom ?? null,
        medecin: c.medecin ? `Dr. ${c.medecin.prenom} ${c.medecin.nom}` : null,
        diagnostic: medOk ? c.diagnostic : null,
        ordonnance: medOk ? c.ordonnance : null,
        notesMedicales: medOk ? c.notesMedicales : null,
      })),
    comptesRendus: crs.map((cr) => ({
      id: cr.id,
      ref: cr.ref,
      date: cr.date,
      type: cr.type,
      motif: cr.motif,
      contenu: medOk ? cr.contenu : null,
      medecin: cr.medecin ? `Dr. ${cr.medecin.prenom} ${cr.medecin.nom}` : null,
    })),
    certificats: certs.map((ct) => ({
      id: ct.id,
      ref: ct.ref,
      date: ct.date,
      nature: ct.nature,
      nombreJours: ct.nombreJours,
      dateDebut: ct.dateDebut,
      dateFin: ct.dateFin,
      dateReprise: ct.dateReprise,
    })),
    montantDu: patient.montantDuCustom ?? montantDuCalc,
    totalVerse: vers.reduce((s, v) => s + v.montant, 0),
    medicalVisible: medOk,
  }
}

export async function getPatientById(id: string) {
  return db.query.patients.findFirst({
    where: eq(patients.id, id),
    with: {
      consultations: { with: { service: true }, orderBy: desc(consultations.date) },
      versements: { orderBy: desc(versements.date) },
    },
  })
}

// ─── Liste paginée ────────────────────────────────────────────────────────────

export type PatientListRow = {
  id: string
  ref: string
  nom: string
  prenom: string
  telephone: string
  dateNaissance: string | null
  sexe: "H" | "F" | null
  pathologie: string | null
  notesMedicales: string | null
  montantDu: number
  totalVerse: number
  restant: number
  pct: number
  statut: "paye" | "partiel" | "impaye"
}

/**
 * Une tranche de la liste des patients, avec leur situation de paiement.
 *
 * Les totaux sont agrégés en SQL pour les seules lignes renvoyées : l'ancienne
 * version chargeait tous les patients, toutes les consultations et tous les
 * versements pour les recouper en mémoire (coût produit patients × consultations).
 * `total` compte les patients correspondant à la recherche, pas la page.
 */
export async function getPatientsPage(opts?: {
  limit?: number
  offset?: number
  search?: string
}): Promise<Page<PatientListRow>> {
  try {
    // Action appelable depuis le navigateur : on revérifie la session ici, en
    // plus du middleware. Une erreur d'auth retombe sur une liste vide.
    await requireUser()
    const limit = clampLimit(opts?.limit)
    const offset = clampOffset(opts?.offset)
    const q = opts?.search?.trim()

    const filtre = q
      ? or(
          ilike(patients.nom, `%${q}%`),
          ilike(patients.prenom, `%${q}%`),
          ilike(patients.telephone, `%${q}%`)
        )
      : undefined

    const [lignes, [compte]] = await Promise.all([
      db
        .select({
          id: patients.id,
          ref: patients.ref,
          nom: patients.nom,
          prenom: patients.prenom,
          telephone: patients.telephone,
          dateNaissance: patients.dateNaissance,
          sexe: patients.sexe,
          pathologie: patients.pathologie,
          notesMedicales: patients.notesMedicales,
          montantDuCustom: patients.montantDuCustom,
          // La référence au patient est écrite en toutes lettres, qualifiée par
          // la table. Interpolée (`${patients.id}`), Drizzle la rend en `"id"`
          // tout court : dans la sous-requête, Postgres la résout alors en
          // `c.id` / `v.id` — l'id de la consultation ou du versement — et
          // chaque total tombe à 0.
          montantConsultations: sql<number>`coalesce((
            select sum(c.prix_final) from consultations c where c.patient_id = "patients"."id"
          ), 0)::int`,
          totalVerse: sql<number>`coalesce((
            select sum(v.montant) from versements v where v.patient_id = "patients"."id"
          ), 0)::int`,
        })
        .from(patients)
        .where(filtre)
        .orderBy(desc(patients.createdAt))
        .limit(limit)
        .offset(offset),
      db.select({ n: count() }).from(patients).where(filtre),
    ])

    const rows: PatientListRow[] = lignes.map((p) => {
      const montantDu = p.montantDuCustom ?? p.montantConsultations
      const totalVerse = p.totalVerse
      const restant = montantDu - totalVerse
      return {
        id: p.id,
        ref: p.ref,
        nom: p.nom,
        prenom: p.prenom,
        telephone: p.telephone,
        dateNaissance: p.dateNaissance,
        sexe: p.sexe,
        pathologie: p.pathologie,
        notesMedicales: p.notesMedicales,
        montantDu,
        totalVerse,
        restant,
        pct: montantDu > 0 ? Math.round((totalVerse / montantDu) * 100) : 0,
        statut:
          totalVerse >= montantDu && montantDu > 0
            ? "paye"
            : totalVerse > 0
            ? "partiel"
            : "impaye",
      }
    })

    return { rows, total: Number(compte?.n ?? 0) }
  } catch {
    return { rows: [], total: 0 }
  }
}

/** Patients correspondant à une recherche, pour les champs d'auto-complétion. */
export async function searchPatientsLite(search: string, limit = 8) {
  try {
    await requireUser()
    const q = search.trim()
    if (q.length < 1) return []
    return db
      .select({
        id: patients.id,
        prenom: patients.prenom,
        nom: patients.nom,
        telephone: patients.telephone,
        dateNaissance: patients.dateNaissance,
        sexe: patients.sexe,
      })
      .from(patients)
      .where(
        or(
          ilike(patients.nom, `%${q}%`),
          ilike(patients.prenom, `%${q}%`),
          ilike(patients.telephone, `%${q}%`)
        )
      )
      .orderBy(patients.nom)
      .limit(clampLimit(limit))
  } catch {
    return []
  }
}

export type SuiviPaiementRow = {
  id: string
  prenom: string
  nom: string
  telephone: string
  montantDu: number
  totalVerse: number
  restant: number
  pct: number
  statut: "paye" | "partiel" | "impaye"
}

/**
 * Situation de paiement de chaque patient qui doit quelque chose.
 *
 * Une seule requête agrégée. La version précédente chargeait les patients, les
 * consultations ET les versements en entier, puis refiltrait les deux dernières
 * listes pour chaque patient — un coût en produit patients × écritures.
 * Les patients sans montant dû sont écartés en SQL : l'écran les masquait déjà.
 */
export async function getPatientsWithPayment(): Promise<SuiviPaiementRow[]> {
  try {
    const lignes = await db.execute(sql`
      with par_patient as (
        select
          p.id, p.prenom, p.nom, p.telephone, p.created_at,
          coalesce(p.montant_du_custom, coalesce(c.du, 0))::int as montant_du,
          coalesce(v.verse, 0)::int                             as total_verse
        from patients p
        left join (
          select patient_id, sum(prix_final) as du from consultations group by patient_id
        ) c on c.patient_id = p.id
        left join (
          select patient_id, sum(montant) as verse from versements group by patient_id
        ) v on v.patient_id = p.id
      )
      select * from par_patient where montant_du > 0 order by created_at desc
    `)

    const rows = lignes as unknown as {
      id: string; prenom: string; nom: string; telephone: string
      montant_du: number; total_verse: number
    }[]

    return rows.map((p) => {
      const montantDu = Number(p.montant_du)
      const totalVerse = Number(p.total_verse)
      return {
        id: p.id,
        prenom: p.prenom,
        nom: p.nom,
        telephone: p.telephone,
        montantDu,
        totalVerse,
        restant: montantDu - totalVerse,
        pct: montantDu > 0 ? Math.round((totalVerse / montantDu) * 100) : 0,
        statut:
          totalVerse >= montantDu && montantDu > 0
            ? "paye"
            : totalVerse > 0
            ? "partiel"
            : "impaye",
      }
    })
  } catch {
    return []
  }
}

export async function createPatient(data: PatientFormData) {
  const me = await requireUser()
  const v = patientSchema.parse(data)
  const ref = await nextRef("PAT", "patients")
  await db.insert(patients).values({
    ref,
    nom: v.nom.trim(),
    prenom: v.prenom.trim(),
    telephone: v.telephone.trim(),
    dateNaissance: v.dateNaissance || null,
    sexe: v.sexe || null,
    pathologie: v.pathologie || null,
    // Medical notes are writable only by doctors/admin.
    notesMedicales: canEditMedical(me.role) ? (v.notesMedicales || null) : null,
  })
  revalidatePath("/patients")
  revalidatePath("/suivi-paiement")
  return { success: true }
}

export async function updatePatient(id: string, data: PatientFormData) {
  const me = await requireUser()
  const v = patientSchema.parse(data)
  const medOk = canEditMedical(me.role)
  await db.update(patients).set({
    nom: v.nom.trim(),
    prenom: v.prenom.trim(),
    telephone: v.telephone.trim(),
    dateNaissance: v.dateNaissance || null,
    sexe: v.sexe || null,
    pathologie: v.pathologie || null,
    // Preserve existing medical notes when a non-medical role edits the record.
    ...(medOk ? { notesMedicales: v.notesMedicales || null } : {}),
  }).where(eq(patients.id, id))
  revalidatePath("/patients")
  revalidatePath(`/patients/${id}`)
  return { success: true }
}

export async function deletePatient(id: string) {
  await requireRole(["admin"])
  await db.delete(patients).where(eq(patients.id, id))
  revalidatePath("/patients")
  revalidatePath("/suivi-paiement")
  return { success: true }
}

export async function updateMontantDu(patientId: string, montant: number) {
  await requireRole(["admin"])
  await db.update(patients).set({ montantDuCustom: montant }).where(eq(patients.id, patientId))
  revalidatePath("/suivi-paiement")
  return { success: true }
}
