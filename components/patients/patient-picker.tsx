"use client"

import { useEffect, useRef, useState } from "react"
import { searchPatientsLite } from "@/actions/patients"
import { Input } from "@/components/ui/input"
import { Loader2 } from "lucide-react"

export type PatientLite = {
  id: string
  prenom: string
  nom: string
  telephone: string
  dateNaissance: string | null
  sexe: "H" | "F" | null
}

/**
 * Suggestions de patients pour une saisie, interrogées en base et temporisées.
 * À utiliser directement quand le champ doit rester du texte libre (facture) ;
 * sinon `PatientPicker` fait le tout.
 */
export function usePatientSuggestions(recherche: string, actif = true) {
  const [resultats, setResultats] = useState<PatientLite[]>([])
  const [chargement, setChargement] = useState(false)
  const requete = useRef(0)

  useEffect(() => {
    const q = recherche.trim()
    if (!actif || !q) {
      requete.current++
      setResultats([])
      setChargement(false)
      return
    }
    const t = setTimeout(() => {
      const n = ++requete.current
      setChargement(true)
      searchPatientsLite(q)
        .then((r) => { if (requete.current === n) setResultats(r) })
        .catch(() => { if (requete.current === n) setResultats([]) })
        .finally(() => { if (requete.current === n) setChargement(false) })
    }, 250)
    return () => clearTimeout(t)
  }, [recherche, actif])

  return { resultats, chargement }
}

/**
 * Champ de sélection d'un patient. La recherche est faite en base, temporisée :
 * la page n'embarque plus la liste complète des patients pour filtrer au clavier.
 */
export function PatientPicker({
  value, onSelect, onClear, placeholder = "Rechercher un patient…", autoFocus,
  onAucunResultat,
}: {
  value: PatientLite | null
  onSelect: (p: PatientLite) => void
  onClear: () => void
  placeholder?: string
  autoFocus?: boolean
  /** Rendu sous le champ quand la recherche ne donne rien — « créer ce patient », par exemple. */
  onAucunResultat?: (recherche: string) => React.ReactNode
}) {
  const [recherche, setRecherche] = useState("")
  const { resultats, chargement } = usePatientSuggestions(recherche, !value)

  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-emerald-900">
            {value.prenom} {value.nom}
          </p>
          {value.telephone && <p className="text-xs text-emerald-700">{value.telephone}</p>}
        </div>
        <button
          type="button"
          onClick={() => { setRecherche(""); onClear() }}
          className="shrink-0 text-xs text-emerald-800 underline underline-offset-2 hover:text-emerald-900"
        >
          Changer
        </button>
      </div>
    )
  }

  const q = recherche.trim()

  return (
    <div className="relative">
      <Input
        autoFocus={autoFocus}
        placeholder={placeholder}
        value={recherche}
        onChange={(e) => setRecherche(e.target.value)}
      />
      {chargement && (
        <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 animate-spin text-muted-foreground" />
      )}

      {q && resultats.length > 0 && (
        <div className="absolute top-full left-0 right-0 z-20 mt-1 overflow-hidden rounded-md border border-border bg-card shadow-lg">
          {resultats.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => { setRecherche(""); onSelect(p) }}
              className="w-full px-3 py-2 text-left text-sm hover:bg-accent"
            >
              {p.prenom} {p.nom}{" "}
              <span className="text-xs text-muted-foreground">· {p.telephone}</span>
            </button>
          ))}
        </div>
      )}

      {q && !chargement && resultats.length === 0 && (
        onAucunResultat ? (
          <div className="mt-1.5">{onAucunResultat(q)}</div>
        ) : (
          <p className="mt-1.5 text-xs text-muted-foreground">Aucun patient trouvé</p>
        )
      )}
    </div>
  )
}
