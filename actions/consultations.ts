"use server"

import { db } from "@/lib/db"
import { consultations, patients, versements, couts, rendezVous } from "@/lib/db/schema"
import { eq, desc, sql, count } from "drizzle-orm"
import { nextRef } from "@/lib/db/nextRef"
import { requireUser, requireRole, canEditMedical } from "@/lib/auth/guard"
import { revalidatePath } from "next/cache"
import { clampLimit, clampOffset, type Page } from "@/lib/pagination"
import { z } from "zod"

const consultationSchema = z.object({
  patientId: z.string().uuid("Patient requis"),
  serviceId: z.string().uuid().optional().nullable(),
  prixStandard: z.number().min(0),
  prixFinal: z.number().min(0, "Prix invalide"),
  medecinId: z.string().uuid().optional().nullable(),
  date: z.string(),
  rdvId: z.string().uuid().optional().nullable(),
  diagnostic: z.string().optional().nullable(),
  ordonnance: z.string().optional().nullable(),
  notesMedicales: z.string().optional().nullable(),
})

export type ConsultationFormData = z.infer<typeof consultationSchema>


export async function deleteConsultation(id: string) {
  await requireRole(["admin"])
  await db.delete(consultations).where(eq(consultations.id, id))
  revalidatePath("/consultations")
  revalidatePath("/")
  return { success: true }
}

export async function getConsultationByRdvId(rdvId: string) {
  try {
    await requireUser()
    return db.query.consultations.findFirst({
      where: eq(consultations.rdvId, rdvId),
      with: { service: true },
    })
  } catch {
    return null
  }
}

export async function getConsultations(limit = 50) {
  try {
    return db.query.consultations.findMany({
      with: { patient: true, service: true, medecin: true },
      orderBy: desc(consultations.createdAt),
      limit,
    })
  } catch {
    return []
  }
}

// ─── Liste paginée ────────────────────────────────────────────────────────────

/**
 * Une tranche de la liste des consultations. `caTotal` additionne le prix final
 * de TOUTES les consultations, pas de la page : l'en-tête annonçait auparavant
 * le total des 30 dernières lignes chargées comme s'il s'agissait du total.
 */
export async function getConsultationsPage(opts?: {
  limit?: number
  offset?: number
}): Promise<Page<Awaited<ReturnType<typeof getConsultations>>[number]> & { caTotal: number }> {
  try {
    await requireUser()
    const limit = clampLimit(opts?.limit)
    const offset = clampOffset(opts?.offset)

    const [rows, [agg]] = await Promise.all([
      db.query.consultations.findMany({
        with: { patient: true, service: true, medecin: true },
        orderBy: desc(consultations.createdAt),
        limit,
        offset,
      }),
      db
        .select({
          n: count(),
          ca: sql<number>`coalesce(sum(${consultations.prixFinal}), 0)::int`,
        })
        .from(consultations),
    ])

    return { rows, total: Number(agg?.n ?? 0), caTotal: Number(agg?.ca ?? 0) }
  } catch {
    return { rows: [], total: 0, caTotal: 0 }
  }
}

export async function updateConsultation(
  id: string,
  data: { date: string; prixFinal: number; diagnostic?: string | null; ordonnance?: string | null; notesMedicales?: string | null }
) {
  // Editing a consultation touches medical records (diagnostic/ordonnance/notes).
  await requireRole(["medecin", "admin"])
  await db.update(consultations).set({
    date: data.date,
    prixFinal: data.prixFinal,
    diagnostic: data.diagnostic ?? null,
    ordonnance: data.ordonnance ?? null,
    notesMedicales: data.notesMedicales ?? null,
  }).where(eq(consultations.id, id))
  revalidatePath("/consultations")
  return { success: true }
}

export async function createConsultation(data: ConsultationFormData) {
  // Reception may create the billing record; only doctors/admin may attach medical data.
  const me = await requireUser()
  const medOk = canEditMedical(me.role)
  const v = consultationSchema.parse(data)
  const ref = await nextRef("C", "consultations")
  const [created] = await db.insert(consultations).values({
    ref,
    patientId: v.patientId,
    serviceId: v.serviceId || null,
    prixStandard: v.prixStandard,
    prixFinal: v.prixFinal,
    medecinId: v.medecinId || null,
    date: v.date,
    rdvId: v.rdvId || null,
    diagnostic: medOk ? (v.diagnostic || null) : null,
    ordonnance: medOk ? (v.ordonnance || null) : null,
    notesMedicales: medOk ? (v.notesMedicales || null) : null,
  }).returning({ id: consultations.id })
  revalidatePath("/consultations")
  revalidatePath("/suivi-paiement")
  revalidatePath("/")
  // The id lets the caller open the printable ordonnance straight after saving.
  return { success: true, id: created.id }
}

/** Consultation + patient, used by the printable ordonnance. */
export async function getConsultationForPrint(id: string) {
  await requireUser()
  return db.query.consultations.findFirst({
    where: eq(consultations.id, id),
    with: { patient: true, service: true, medecin: true },
  })
}

/**
 * Chiffres du tableau de bord, tous agrégés en SQL.
 *
 * La version précédente chargeait cinq tables entières puis recoupait, pour
 * CHAQUE patient, toutes les consultations et tous les versements en mémoire —
 * un coût en produit patients × écritures, sur la page d'accueil, à chaque
 * visite. Ici chaque chiffre est un agrégat, et seules les 5 lignes du top
 * services traversent le réseau.
 */
export async function getDashboardStats() {
  try {
    const today = new Date().toISOString().split("T")[0]

    const [totaux, paiements, top] = await Promise.all([
      // Compteurs et sommes globales, en une passe par table.
      db.execute(sql`
        select
          (select coalesce(sum(montant), 0)::int from versements)                        as ca_total,
          (select coalesce(sum(montant), 0)::int from versements where date = ${today})  as ca_jour,
          (select coalesce(sum(montant), 0)::int from couts)                             as depenses,
          (select count(*)::int from consultations where date = ${today})                as consultations_jour,
          (select count(*)::int from patients)                                           as patients,
          (select count(*)::int from rendez_vous where statut = 'effectue')              as rdv_effectues
      `),

      // Répartition payé / partiel / impayé : un agrégat par patient, puis un
      // regroupement — au lieu d'une boucle sur tous les patients.
      db.execute(sql`
        with par_patient as (
          select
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
        select
          count(*) filter (where total_verse >= montant_du)::int                      as paye_count,
          coalesce(sum(montant_du) filter (where total_verse >= montant_du), 0)::int  as paye_montant,
          count(*) filter (where total_verse > 0 and total_verse < montant_du)::int   as partiel_count,
          coalesce(sum(total_verse) filter (where total_verse > 0 and total_verse < montant_du), 0)::int as partiel_montant,
          count(*) filter (where total_verse <= 0)::int                               as impaye_count,
          coalesce(sum(montant_du) filter (where total_verse <= 0), 0)::int           as impaye_montant
        from par_patient
        where montant_du > 0
      `),

      // Top 5 services par chiffre d'affaires — trié et limité en base.
      db.execute(sql`
        select s.nom as nom, count(*)::int as count, coalesce(sum(c.prix_final), 0)::int as ca
        from consultations c
        join services s on s.id = c.service_id
        where c.service_id is not null
        group by s.nom
        order by ca desc
        limit 5
      `),
    ])

    const t = (totaux as unknown as Record<string, number>[])[0] ?? {}
    const p = (paiements as unknown as Record<string, number>[])[0] ?? {}
    const services = top as unknown as { nom: string; count: number; ca: number }[]

    const caTotal = Number(t.ca_total ?? 0)
    const depenses = Number(t.depenses ?? 0)

    return {
      caJour: Number(t.ca_jour ?? 0),
      caTotal,
      depenses,
      benefice: caTotal - depenses,
      consultationsJour: Number(t.consultations_jour ?? 0),
      patients: Number(t.patients ?? 0),
      rdvEffectues: Number(t.rdv_effectues ?? 0),
      tresorerie: caTotal - depenses,
      paye: { count: Number(p.paye_count ?? 0), montant: Number(p.paye_montant ?? 0) },
      partiel: { count: Number(p.partiel_count ?? 0), montant: Number(p.partiel_montant ?? 0) },
      impaye: { count: Number(p.impaye_count ?? 0), montant: Number(p.impaye_montant ?? 0) },
      topServices: services.map((s) => ({
        nom: s.nom,
        count: Number(s.count),
        ca: Number(s.ca),
      })),
    }
  } catch {
    return null
  }
}
