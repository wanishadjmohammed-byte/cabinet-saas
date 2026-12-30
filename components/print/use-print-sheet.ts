"use client"

import { useCallback, useState } from "react"
import { imprimerFeuillesPdf } from "@/lib/pdf"

/**
 * Imprime l'ordonnance A5 affichée dans l'application, sans passer par une page
 * `/print/...` — donc sans avoir à enregistrer le document d'abord.
 *
 * Voie normale : un PDF au format exact (voir `imprimerFeuillesPdf`). Sans
 * visionneuse PDF, on se rabat sur l'impression du navigateur.
 */
export function usePrintSheet() {
  const [enCours, setEnCours] = useState(false)

  const imprimer = useCallback(async (feuilles: HTMLElement[]) => {
    if (!feuilles.length) return false
    setEnCours(true)
    try {
      if (!(await imprimerFeuillesPdf(feuilles))) imprimerParNavigateur(feuilles)
      return true
    } finally {
      setEnCours(false)
    }
  }, [])

  return { imprimer, enCours }
}

/**
 * Les feuilles `.sheet` sont clonées dans un conteneur dédié à la racine du
 * document ; une règle `@media print` masque l'application et ne laisse que ce
 * clone (voir `#print-portal` dans globals.css).
 */
function imprimerParNavigateur(feuilles: HTMLElement[]) {
  const portal = document.createElement("div")
  portal.id = "print-portal"
  const pile = document.createElement("div")
  pile.className = "sheet-pile"
  for (const feuille of feuilles) pile.appendChild(feuille.cloneNode(true))
  portal.appendChild(pile)

  // @page ne peut pas être porté par une classe : on l'injecte le temps de
  // l'impression, puis on le retire avec le reste.
  const style = document.createElement("style")
  style.textContent = "@page { size: A5 portrait; margin: 0; }"

  document.body.appendChild(portal)
  document.head.appendChild(style)
  document.documentElement.classList.add("printing-sheet")

  const nettoyer = () => {
    document.documentElement.classList.remove("printing-sheet")
    portal.remove()
    style.remove()
    window.removeEventListener("afterprint", nettoyer)
  }
  window.addEventListener("afterprint", nettoyer)

  try {
    window.print()
  } finally {
    // Certains navigateurs n'émettent pas `afterprint` et rendent la main avant
    // la fin de l'impression : filet de sécurité, assez long pour ne pas retirer
    // la feuille pendant que l'aperçu se prépare.
    setTimeout(nettoyer, 60_000)
  }
}
