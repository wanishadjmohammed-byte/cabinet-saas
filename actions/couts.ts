"use server"

import { db } from "@/lib/db"
import { couts, versements } from "@/lib/db/schema"
import { eq, desc, gte, lte, and, sql, count } from "drizzle-orm"
import { requireUser, requireRole } from "@/lib/auth/guard"
import { revalidatePath } from "next/cache"
import { clampLimit, clampOffset, type Page } from "@/lib/pagination"
import { z } from "zod"

const coutSchema = z.object({
  date: z.string(),
  categorie: z.enum([
    "salaires", "livraison", "charges", "materiel_medical",
    "medicaments_injections", "fournitures", "entretien",
    "assurance", "impots", "marketing", "autre",
  ]),
  description: z.string().min(2, "Description requise"),
  montant: z.number().min(1, "Montant requis"),
  nature: z.enum(["fixe", "variable"]),
  recurrence: z.enum(["mensuel", "ponctuel"]),
  notes: z.string().optional().nullable(),
})

export type CoutFormData = z.infer<typeof coutSchema>

export async function getCouts(filter?: { from?: string; to?: string }) {
  try {
    const where =
      filter?.from && filter?.to
        ? and(gte(couts.date, filter.from), lte(couts.date, filter.to))
        : undefined

    return db.query.couts.findMany({
      where,
      orderBy: desc(couts.date),
    })
  } catch {
    return []
  }
}

export type CoutRow = {
  id: string
  date: string
  categorie: string
  description: string
  montant: number
  nature: string
  recurrence: string
}

/**
 * Une tranche de la liste des dépenses. Les totaux fixe/variable sont sommés en
 * SQL sur toute la table (ou toute la plage filtrée) : ils ne doivent pas
 * dépendre du nombre de lignes chargées à l'écran.
 */
export async function getCoutsPage(opts?: {
  limit?: number
  offset?: number
  from?: string
  to?: string
}): Promise<Page<CoutRow> & { totalFixe: number; totalVariable: number }> {
  try {
    await requireUser()
    const limit = clampLimit(opts?.limit)
    const offset = clampOffset(opts?.offset)
    const filtre =
      opts?.from && opts?.to
        ? and(gte(couts.date, opts.from), lte(couts.date, opts.to))
        : undefined

    const [rows, [agg]] = await Promise.all([
      db
        .select({
          id: couts.id,
          date: couts.date,
          categorie: couts.categorie,
          description: couts.description,
          montant: couts.montant,
          nature: couts.nature,
          recurrence: couts.recurrence,
        })
        .from(couts)
        .where(filtre)
        .orderBy(desc(couts.date))
        .limit(limit)
        .offset(offset),
      db
        .select({
          n: count(),
          fixe: sql<number>`coalesce(sum(case when ${couts.nature} = 'fixe' then ${couts.montant} else 0 end), 0)::int`,
          variable: sql<number>`coalesce(sum(case when ${couts.nature} = 'variable' then ${couts.montant} else 0 end), 0)::int`,
        })
        .from(couts)
        .where(filtre),
    ])

    return {
      rows,
      total: Number(agg?.n ?? 0),
      totalFixe: Number(agg?.fixe ?? 0),
      totalVariable: Number(agg?.variable ?? 0),
    }
  } catch {
    return { rows: [], total: 0, totalFixe: 0, totalVariable: 0 }
  }
}

export async function createCout(data: CoutFormData) {
  await requireUser()
  const v = coutSchema.parse(data)
  await db.insert(couts).values({ ...v, notes: v.notes || null })
  revalidatePath("/couts")
  revalidatePath("/tresorerie")
  revalidatePath("/")
  return { success: true }
}

export async function deleteCout(id: string) {
  await requireRole(["admin"])
  await db.delete(couts).where(eq(couts.id, id))
  revalidatePath("/couts")
  revalidatePath("/tresorerie")
  return { success: true }
}

export type StatJour = {
  date: string
  encaisse: number
  depenses: number
  net: number
}

/**
 * Net encaissé jour par jour : versements du jour moins dépenses du jour.
 * La plage est filtrée en SQL, pas en mémoire — cette vue est consultée souvent.
 */
export async function getStatsJournalieres(filter?: {
  from?: string
  to?: string
}): Promise<StatJour[]> {
  try {
    // Regroupement fait en base : une ligne par jour, pas une par écriture.
    const bornes = filter?.from && filter?.to
    const debut = bornes ? filter!.from! : null
    const fin = bornes ? filter!.to! : null

    const lignes = await db.execute(sql`
      select
        jour::text                        as date,
        coalesce(sum(encaisse), 0)::int   as encaisse,
        coalesce(sum(depenses), 0)::int   as depenses
      from (
        select date as jour, montant as encaisse, 0 as depenses from versements
        where (${debut}::date is null or date >= ${debut}::date)
          and (${fin}::date   is null or date <= ${fin}::date)
        union all
        select date as jour, 0 as encaisse, montant as depenses from couts
        where (${debut}::date is null or date >= ${debut}::date)
          and (${fin}::date   is null or date <= ${fin}::date)
      ) t
      group by jour
      order by jour desc
    `)

    const rows = lignes as unknown as { date: string; encaisse: number; depenses: number }[]
    return rows.map((r) => {
      const encaisse = Number(r.encaisse)
      const depenses = Number(r.depenses)
      return { date: r.date, encaisse, depenses, net: encaisse - depenses }
    })
  } catch {
    return []
  }
}

export async function getTresorerie() {
  try {
    // Un regroupement par mois en base : les deux tables entières ne remontent
    // plus en mémoire pour être recomptées mois par mois.
    const lignes = await db.execute(sql`
      select
        mois,
        coalesce(sum(entrees), 0)::int   as entrees,
        coalesce(sum(fixes), 0)::int     as fixes,
        coalesce(sum(variables), 0)::int as variables
      from (
        select to_char(date, 'YYYY-MM') as mois, montant as entrees, 0 as fixes, 0 as variables
          from versements
        union all
        select to_char(date, 'YYYY-MM') as mois, 0 as entrees,
               case when nature = 'fixe' then montant else 0 end     as fixes,
               case when nature <> 'fixe' then montant else 0 end    as variables
          from couts
      ) t
      group by mois
      order by mois asc
    `)

    const rows = lignes as unknown as {
      mois: string; entrees: number; fixes: number; variables: number
    }[]

    let soldeCumule = 0
    return rows.map((r) => {
      const entrees = Number(r.entrees)
      const fixes = Number(r.fixes)
      const variables = Number(r.variables)
      const totalSorties = fixes + variables
      const soldeMois = entrees - totalSorties
      soldeCumule += soldeMois
      return { mois: r.mois, entrees, fixes, variables, totalSorties, soldeMois, soldeCumule }
    })
  } catch {
    return []
  }
}
