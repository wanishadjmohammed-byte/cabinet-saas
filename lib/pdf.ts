/**
 * Export PDF d'une feuille de document.
 *
 * La feuille est capturée telle qu'elle est rendue à l'écran, ce qui garantit
 * que le PDF est identique à l'impression. Le rendu est matriciel (image haute
 * définition) : pour un PDF à texte sélectionnable, passer par
 * « Imprimer → Enregistrer au format PDF ».
 */

import type { jsPDF } from "jspdf"

/** Résolution de capture — 3× ≈ 280 dpi sur une A5. */
const ECHELLE = 3
/** Sur papier, le texte fin demande davantage — 4× ≈ 380 dpi. */
const ECHELLE_IMPRESSION = 4

export type FormatFeuille = { largeurMm: number; hauteurMm: number }

export const A5: FormatFeuille = { largeurMm: 148, hauteurMm: 210 }

/** Toutes les feuilles d'un document affiché dans `racine`, dans l'ordre. */
export function feuillesDans(racine: ParentNode | null | undefined): HTMLElement[] {
  return Array.from(racine?.querySelectorAll<HTMLElement>(".sheet") ?? [])
}

export async function telechargerFeuillePdf(
  feuilles: HTMLElement | HTMLElement[],
  nomFichier: string,
  format: FormatFeuille = A5
) {
  const pdf = await genererPdf([feuilles].flat(), format, ECHELLE)
  pdf.save(nomFichier.endsWith(".pdf") ? nomFichier : `${nomFichier}.pdf`)
}

const ID_CADRE = "impression-pdf"

/**
 * Imprime les feuilles en passant par un PDF au format exact.
 *
 * `window.print()` laisse le navigateur appliquer ses marges et son en-tête
 * (titre du site, date) dès que l'utilisateur a touché une fois aux réglages :
 * la feuille sort décalée, sans son pied de page. Un PDF n'y est pas soumis.
 *
 * Renvoie `false` si le navigateur ne sait pas afficher un PDF : à l'appelant
 * de se rabattre sur l'impression classique.
 */
export async function imprimerFeuillesPdf(
  feuilles: HTMLElement[],
  format: FormatFeuille = A5
): Promise<boolean> {
  if (!feuilles.length || !navigator.pdfViewerEnabled) return false

  const pdf = await genererPdf(feuilles, format, ECHELLE_IMPRESSION)
  // Taille réelle proposée par défaut, plutôt que « ajuster à la page ».
  pdf.viewerPreferences({ PrintScaling: "None" })
  const url = URL.createObjectURL(pdf.output("blob"))

  // Le cadre précédent reste en place jusqu'ici : le retirer pendant que la
  // fenêtre d'impression est ouverte annulerait l'impression.
  document.getElementById(ID_CADRE)?.remove()

  const cadre = document.createElement("iframe")
  cadre.id = ID_CADRE
  cadre.setAttribute("aria-hidden", "true")
  cadre.tabIndex = -1
  // Pas de display:none : Chrome n'imprime pas un cadre non rendu.
  cadre.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden"

  await new Promise<void>((resolve) => {
    cadre.addEventListener("load", () => resolve(), { once: true })
    cadre.src = url
    document.body.appendChild(cadre)
  })
  // La visionneuse PDF finit de s'initialiser juste après `load`.
  await new Promise((resolve) => setTimeout(resolve, 300))

  URL.revokeObjectURL(url)
  cadre.contentWindow?.focus()
  cadre.contentWindow?.print()
  return true
}

async function genererPdf(feuilles: HTMLElement[], format: FormatFeuille, echelle: number) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import("html2canvas"),
    import("jspdf"),
  ])

  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: [format.largeurMm, format.hauteurMm],
  })

  for (const [i, feuille] of feuilles.entries()) {
    const canvas = await capturer(html2canvas, feuille, echelle)
    if (i > 0) pdf.addPage([format.largeurMm, format.hauteurMm], "portrait")
    ajouterCanvas(pdf, canvas, format)
  }

  return pdf
}

async function capturer(
  html2canvas: typeof import("html2canvas").default,
  feuille: HTMLElement,
  echelle: number
): Promise<HTMLCanvasElement> {
  // L'aperçu intégré applique une mise à l'échelle CSS à un ancêtre : on la
  // neutralise le temps de la capture, sinon le PDF sort réduit.
  let reduit = feuille.parentElement
  while (reduit && !reduit.style.transform) reduit = reduit.parentElement
  const transformeInitiale = reduit?.style.transform ?? ""
  if (reduit) reduit.style.transform = "none"

  try {
    return await html2canvas(feuille, {
      scale: echelle,
      backgroundColor: "#ffffff",
      useCORS: true,
      logging: false,
    })
  } finally {
    if (reduit) reduit.style.transform = transformeInitiale
  }
}

/** Ajoute une feuille capturée, sur autant de pages que sa hauteur l'exige. */
function ajouterCanvas(pdf: jsPDF, canvas: HTMLCanvasElement, format: FormatFeuille) {
  const pxParMm = canvas.width / format.largeurMm
  const hauteurPagePx = Math.floor(format.hauteurMm * pxParMm)
  // Marge d'arrondi : sans elle, quelques pixels de dépassement suffisent à
  // produire une seconde page quasi vide. 0,5 % d'une page ≈ 1 mm, pris dans
  // la marge basse de la feuille.
  const tolerance = Math.max(2, Math.round(hauteurPagePx * 0.005))
  const pages = Math.max(1, Math.ceil((canvas.height - tolerance) / hauteurPagePx))

  for (let i = 0; i < pages; i++) {
    if (i > 0) pdf.addPage([format.largeurMm, format.hauteurMm], "portrait")

    const hauteurTranche = Math.min(hauteurPagePx, canvas.height - i * hauteurPagePx)

    // Une tranche = une page. On la recopie sur un canvas intermédiaire.
    const tranche = document.createElement("canvas")
    tranche.width = canvas.width
    tranche.height = hauteurTranche
    const ctx = tranche.getContext("2d")
    if (!ctx) continue
    ctx.fillStyle = "#ffffff"
    ctx.fillRect(0, 0, tranche.width, tranche.height)
    ctx.drawImage(canvas, 0, -i * hauteurPagePx)

    pdf.addImage(
      tranche.toDataURL("image/jpeg", 0.95),
      "JPEG",
      0,
      0,
      format.largeurMm,
      hauteurTranche / pxParMm
    )
  }
}

/** Nettoie un libellé pour en faire un nom de fichier sûr. */
export function nomFichierSur(...parties: (string | null | undefined)[]): string {
  return parties
    .filter(Boolean)
    .join("-")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // accents combinés
    .replace(/[^a-zA-Z0-9-_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
}
