/** Nombre de lignes chargées par page dans les listes. */
export const PAGE_SIZE = 25

/**
 * Une tranche de liste. `total` compte toutes les lignes correspondantes en
 * base, pas seulement celles renvoyées : les compteurs et les totaux affichés
 * restent justes même quand une seule page est chargée.
 */
export type Page<T> = {
  rows: T[]
  total: number
}

/** Borne la taille demandée — une page ne doit pas pouvoir vider la table. */
export function clampLimit(limit?: number): number {
  if (!limit || !Number.isFinite(limit) || limit < 1) return PAGE_SIZE
  return Math.min(Math.floor(limit), 200)
}

/** Décalage sain : jamais négatif, jamais fractionnaire. */
export function clampOffset(offset?: number): number {
  if (!offset || !Number.isFinite(offset) || offset < 0) return 0
  return Math.floor(offset)
}
