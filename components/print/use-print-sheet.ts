"use client"

import { useCallback, useState } from "react"

/** Formats de papier gérés par l'impression directe. */
export type FormatPapier = "A5" | "A4"

/**
 * Imprime une feuille affichée dans l'application, sans passer par une page
 * `/print/...` — donc sans avoir à enregistrer le document d'abord.
 *
 * La feuille `.sheet` est clonée dans un conteneur dédié à la racine du
 * document ; une règle `@media print` masque l'application et ne laisse que ce
 * clone (voir `#print-portal` dans globals.css). Le clone reprend les classes
 * `.sheet*`, qui sont globales : le papier sort identique à l'aperçu.
 */
export function usePrintSheet() {
  const [enCours, setEnCours] = useState(false)

  const imprimer = useCallback(
    (feuille: HTMLElement | null, format: FormatPapier = "A5") => {
      if (!feuille) return false

      const portal = document.createElement("div")
      portal.id = "print-portal"

      // @page ne peut pas être porté par une classe : on l'injecte le temps de
      // l'impression, puis on le retire avec le reste.
      const style = document.createElement("style")
      style.textContent = `@page { size: ${format} portrait; margin: 0; }`

      const clone = feuille.cloneNode(true) as HTMLElement
      // L'aperçu intégré est réduit par une transformation CSS sur son parent ;
      // le clone, lui, doit sortir à sa taille réelle.
      clone.style.transform = "none"
      portal.appendChild(clone)

      document.body.appendChild(portal)
      document.head.appendChild(style)
      document.documentElement.classList.add("printing-sheet")
      setEnCours(true)

      const nettoyer = () => {
        document.documentElement.classList.remove("printing-sheet")
        portal.remove()
        style.remove()
        setEnCours(false)
        window.removeEventListener("afterprint", nettoyer)
      }

      window.addEventListener("afterprint", nettoyer)

      try {
        window.print()
      } finally {
        // Safari et Firefox n'émettent pas toujours `afterprint` : filet de
        // sécurité pour ne jamais laisser l'application masquée.
        setTimeout(nettoyer, 1000)
      }
      return true
    },
    []
  )

  return { imprimer, enCours }
}
