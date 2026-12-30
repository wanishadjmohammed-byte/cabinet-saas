import type { Block } from "@/components/print/formatted-text"

/** Au-delà, un paragraphe seul pourrait dépasser la hauteur d'une feuille A5. */
const LONGUEUR_MAX = 600
/** Taille des morceaux : assez petits pour bien remplir chaque feuille. */
const LONGUEUR_MORCEAU = 240

/** Coupe entre deux mots les paragraphes trop longs pour tenir sur une feuille. */
export function fractionnerBlocs(blocs: Block[]): Block[] {
  return blocs.flatMap((bloc): Block[] => {
    if (bloc.kind === "space" || bloc.text.length <= LONGUEUR_MAX) return [bloc]

    const morceaux: Block[] = []
    let reste = bloc.text
    while (reste.length > LONGUEUR_MORCEAU) {
      const espace = reste.lastIndexOf(" ", LONGUEUR_MORCEAU)
      const coupe = espace > 0 ? espace : LONGUEUR_MORCEAU
      const text = reste.slice(0, coupe)
      morceaux.push(morceaux.length === 0 ? { ...bloc, text } : { kind: "para", text })
      reste = reste.slice(coupe).trimStart()
    }
    if (reste) morceaux.push({ kind: "para", text: reste })
    return morceaux
  })
}

/**
 * Répartit les blocs sur des feuilles de hauteur `place` et renvoie l'indice du
 * premier bloc de chacune. On coupe de préférence entre deux médicaments (ligne
 * vide ou ligne numérotée), pour ne pas séparer un nom de sa posologie.
 */
export function decouperEnPages(
  blocs: Block[],
  positions: { haut: number; bas: number }[],
  place: number
): number[] {
  const debuts = [0]
  let debut = 0

  for (let i = 0; i < blocs.length; i++) {
    if (!positions[i] || blocs[i].kind === "space") continue
    if (i === debut || positions[i].bas - positions[debut].haut <= place) continue

    let coupe = i
    while (coupe > debut && !commenceUnGroupe(blocs, coupe)) coupe--
    // Un seul groupe plus haut que la feuille : on coupe là où ça déborde.
    if (coupe <= debut) coupe = i

    debuts.push(coupe)
    debut = coupe
    // Le groupe reporté est remesuré depuis le haut de sa nouvelle feuille.
    i = coupe
  }

  return debuts
}

function commenceUnGroupe(blocs: Block[], i: number): boolean {
  const kind = blocs[i].kind
  if (kind === "space") return false
  if (kind === "heading" || kind === "subheading") return blocs[i - 1]?.kind !== "heading"
  return blocs[i - 1]?.kind === "space"
}
