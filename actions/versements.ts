"use server"

import { db } from "@/lib/db"
import { versements } from "@/lib/db/schema"
import { eq, desc, sql, count } from "drizzle-orm"
import { nextRef } from "@/lib/db/nextRef"
import { requireUser, requireRole } from "@/lib/auth/guard"
import { revalidatePath } from "next/cache"
import { clampLimit, clampOffset, type Page } from "@/lib/pagination"
import { z } from "zod"

const versementSchema = z.object({
  patientId: z.string().uuid("Patient requis"),
  montant: z.number().min(1, "Montant requis"),
  mode: z.enum(["baridi_mob", "especes"]),
  type: z.enum(["acompte", "versement", "solde", "total"]),
  date: z.string(),
  notes: z.string().optional().nullable(),
})

export type VersementFormData = z.infer<typeof versementSchema>


export async function getVersements(limit = 100) {
  try {
    return db.query.versements.findMany({
      with: { patient: true },
      orderBy: desc(versements.createdAt),
      limit,
    })
  } catch {
    return []
  }
}

/**
 * Une tranche de la liste des versements. `totalEncaisse` et `totalJour` sont
 * sommés en SQL sur toute la table : l'en-tête annonçait auparavant le total
 * des 100 derniers versements chargés comme s'il s'agissait du total encaissé.
 */
export async function getVersementsPage(opts?: {
  limit?: number
  offset?: number
  /** Jour pour le total « encaissé aujourd'hui », au format YYYY-MM-DD. */
  jour?: string
}): Promise<
  Page<Awaited<ReturnType<typeof getVersements>>[number]> & {
    totalEncaisse: number
    totalJour: number
  }
> {
  try {
    await requireUser()
    const limit = clampLimit(opts?.limit)
    const offset = clampOffset(opts?.offset)
    const jour = opts?.jour ?? new Date().toISOString().slice(0, 10)

    const [rows, [agg]] = await Promise.all([
      db.query.versements.findMany({
        with: { patient: true },
        orderBy: desc(versements.createdAt),
        limit,
        offset,
      }),
      db
        .select({
          n: count(),
          total: sql<number>`coalesce(sum(${versements.montant}), 0)::int`,
          jour: sql<number>`coalesce(sum(case when ${versements.date} = ${jour} then ${versements.montant} else 0 end), 0)::int`,
        })
        .from(versements),
    ])

    return {
      rows,
      total: Number(agg?.n ?? 0),
      totalEncaisse: Number(agg?.total ?? 0),
      totalJour: Number(agg?.jour ?? 0),
    }
  } catch {
    return { rows: [], total: 0, totalEncaisse: 0, totalJour: 0 }
  }
}

export async function createVersement(data: VersementFormData) {
  await requireUser()
  const v = versementSchema.parse(data)
  const ref = await nextRef("V", "versements")
  await db.insert(versements).values({ ref, ...v, notes: v.notes || null })
  revalidatePath("/versements")
  revalidatePath("/suivi-paiement")
  revalidatePath("/")
  return { success: true }
}

export async function updateVersement(
  id: string,
  data: { montant: number; mode: "baridi_mob" | "especes"; type: "acompte" | "versement" | "solde" | "total"; date: string; notes?: string | null }
) {
  await requireUser()
  await db.update(versements).set({
    montant: data.montant,
    mode: data.mode,
    type: data.type,
    date: data.date,
    notes: data.notes ?? null,
  }).where(eq(versements.id, id))
  revalidatePath("/versements")
  revalidatePath("/suivi-paiement")
  return { success: true }
}

export async function deleteVersement(id: string) {
  await requireRole(["admin"])
  await db.delete(versements).where(eq(versements.id, id))
  revalidatePath("/versements")
  revalidatePath("/suivi-paiement")
  return { success: true }
}
