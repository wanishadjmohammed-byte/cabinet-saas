"use client"

import { Button } from "@/components/ui/button"
import { ChevronDown, Loader2 } from "lucide-react"

/**
 * Pied de liste paginée : indique où l'on en est et charge la tranche suivante.
 * Masqué quand la liste est vide — le tableau affiche alors son propre message.
 */
export function LoadMore({
  affiches, total, chargement, onPlus, libelle, pas = 25,
}: {
  /** Lignes déjà affichées. */
  affiches: number
  /** Total en base, toutes pages confondues. */
  total: number
  chargement: boolean
  onPlus: () => void
  /** Nom de l'entité au pluriel — « patients », « consultations »… */
  libelle: string
  /** Taille de la prochaine tranche, pour l'annoncer sur le bouton. */
  pas?: number
}) {
  if (total === 0) return null
  const reste = Math.max(0, total - affiches)

  return (
    <div className="flex flex-col items-center gap-2 py-4">
      <p className="text-xs text-muted-foreground">
        {affiches} {libelle} affiché{affiches !== 1 ? "s" : ""} sur {total}
      </p>
      {reste > 0 && (
        <Button variant="outline" size="sm" onClick={onPlus} disabled={chargement}>
          {chargement ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Chargement…
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              Montrer plus de {libelle} ({Math.min(pas, reste)})
            </>
          )}
        </Button>
      )}
    </div>
  )
}
