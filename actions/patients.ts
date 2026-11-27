"use server"

import { db } from "@/lib/db"
import {
  patients, consultations, versements, comptesRendus, certificats,
} from "@/lib/db/schema"
import { eq, desc, ilike, or } from "drizzle-orm"
import { nextRef } from "@/lib/db/nextRef"
import { requireUser, requireRole, canEditMedical } from "@/lib/auth/guard"
import { revalidatePath } from "next/cache"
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

export async function getPatientsWithPayment() {
  try {
    const [all, allConsults, allVers] = await Promise.all([
      db.query.patients.findMany({ orderBy: desc(patients.createdAt) }),
      db.query.consultations.findMany(),
      db.query.versements.findMany(),
    ])
    return all.map((p) => {
      const consults = allConsults.filter((c) => c.patientId === p.id)
      const vers = allVers.filter((v) => v.patientId === p.id)
      const montantDuCalc = consults.reduce((s, c) => s + c.prixFinal, 0)
      const montantDu = p.montantDuCustom ?? montantDuCalc
      const totalVerse = vers.reduce((s, v) => s + v.montant, 0)
      const restant = montantDu - totalVerse
      const pct = montantDu > 0 ? Math.round((totalVerse / montantDu) * 100) : 0
      const statut =
        totalVerse >= montantDu && montantDu > 0 ? "paye" :
        totalVerse > 0 ? "partiel" : "impaye"
      return { ...p, montantDu, totalVerse, restant, pct, statut } as typeof p & {
        montantDu: number; totalVerse: number; restant: number; pct: number
        statut: "paye" | "partiel" | "impaye"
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
