"use client"

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { CABINET, PRINT_COLORS } from "@/lib/cabinet"
import { FormattedBlocks, parseBlocks } from "@/components/print/formatted-text"
import { decouperEnPages, fractionnerBlocs } from "@/lib/pagination-ordonnance"
import { CabinetFooter } from "./cabinet-footer"
import { format, parseISO } from "date-fns"
import { fr } from "date-fns/locale"

export type OrdonnanceData = {
  date: string
  patientNom: string
  patientPrenom: string
  age: number | null
  ordonnance: string | null
  /** Exemplaire a remplir a la main : aucune valeur, aucun message d absence. */
  vierge?: boolean
}

// Le rendu serveur ne mesure rien : useLayoutEffect n'y a pas de sens.
const useMesure = typeof window === "undefined" ? useEffect : useLayoutEffect

/**
 * Ordonnance A5 — reprend la disposition du papier à en-tête du cabinet.
 *
 * Une feuille a une hauteur fixe : un texte plus long que la place disponible
 * continue sur une feuille suivante, avec le même en-tête. Rien ne doit jamais
 * être coupé — un médicament manquant sur le papier est une erreur médicale.
 */
export function OrdonnanceSheet({ data }: { data: OrdonnanceData }) {
  const zone = useRef<HTMLDivElement>(null)
  const mesure = useRef<HTMLDivElement>(null)
  /** Indice du premier bloc de chaque feuille. */
  const [debuts, setDebuts] = useState<number[]>([0])

  const blocs = useMemo(
    () => (data.ordonnance?.trim() ? fractionnerBlocs(parseBlocks(data.ordonnance.trimEnd())) : []),
    [data.ordonnance]
  )

  useMesure(() => {
    const mesurer = () => {
      const place = zone.current?.clientHeight ?? 0
      const lignes = mesure.current?.querySelector(".fmt")?.children
      if (!place || !lignes) return setDebuts((d) => (d.length === 1 ? d : [0]))

      // offsetTop/offsetHeight ignorent la réduction visuelle de l'aperçu.
      const positions = Array.from(lignes, (el) => {
        const { offsetTop, offsetHeight } = el as HTMLElement
        return { haut: offsetTop, bas: offsetTop + offsetHeight }
      })
      // 3 px de réserve : la feuille imprimée est plus courte d'une fraction de mm.
      const suivants = decouperEnPages(blocs, positions, place - 3)
      setDebuts((d) => (d.join() === suivants.join() ? d : suivants))
    }

    mesurer()
    // La police change la hauteur des lignes : on remesure à son arrivée.
    document.fonts?.addEventListener("loadingdone", mesurer)
    return () => document.fonts?.removeEventListener("loadingdone", mesurer)
  }, [blocs])

  // Pendant la saisie, un ancien découpage peut dépasser le texte raccourci.
  const valides = debuts.filter((d) => d === 0 || d < blocs.length)

  return (
    <div className="sheet-pile">
      {valides.map((debut, i) => (
        <div key={i} className="sheet sheet-a5 flex flex-col">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={CABINET.logo} alt="" className="watermark" />

          <EnTete data={data} />

          <h1
            className="text-center"
            style={{
              color: PRINT_COLORS.ardoise,
              fontSize: "13pt",
              fontWeight: 700,
              letterSpacing: "0.08em",
              margin: "9mm 0 6mm",
            }}
          >
            ORDONNANCE
          </h1>

          <div ref={i === 0 ? zone : undefined} className="fmt-lg flex-1 overflow-hidden">
            {blocs.length > 0 ? (
              <FormattedBlocks blocks={blocs.slice(debut, valides[i + 1])} color={PRINT_COLORS.ardoise} />
            ) : data.vierge ? null : (
              <p style={{ color: "#9CA3AF", fontSize: "10pt", fontStyle: "italic" }}>
                Aucune ordonnance saisie pour cette consultation.
              </p>
            )}

            {/* Copie invisible du texte entier, à la largeur réelle : sert à mesurer. */}
            {i === 0 && blocs.length > 0 && (
              <div
                ref={mesure}
                aria-hidden
                data-html2canvas-ignore
                className="ordonnance-mesure"
              >
                <FormattedBlocks blocks={blocs} />
              </div>
            )}
          </div>

          <CabinetFooter />

          {valides.length > 1 && (
            <p
              style={{
                position: "absolute",
                right: "11mm",
                bottom: "5mm",
                color: PRINT_COLORS.ardoise,
                fontSize: "7.5pt",
                fontWeight: 600,
              }}
            >
              Page {i + 1}/{valides.length}
            </p>
          )}
        </div>
      ))}
    </div>
  )
}

/** En-tête du cabinet et identité du patient, répétés sur chaque feuille. */
function EnTete({ data }: { data: OrdonnanceData }) {
  const dateStr = data.vierge ? "" : safeDate(data.date)

  return (
    <header className="flex items-start justify-between gap-4">
      <div style={{ width: "48%" }}>
        <p
          dir="rtl"
          lang="ar"
          style={{ color: PRINT_COLORS.rouge, fontSize: "7.5pt", lineHeight: 1.5, fontWeight: 600 }}
        >
          {CABINET.titreArabe}
        </p>

        <div className="mt-1.5 flex items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={CABINET.logo} alt="" style={{ width: "13mm", height: "13mm", objectFit: "contain" }} />
          <div>
            <p style={{ color: PRINT_COLORS.rouge, fontSize: "9pt", fontWeight: 700, letterSpacing: "0.01em" }}>
              {CABINET.medecinNom}
            </p>
            <div style={{ borderTop: `0.5pt solid ${PRINT_COLORS.rouge}`, margin: "2px 0" }} />
            <p style={{ color: PRINT_COLORS.ardoise, fontSize: "8.5pt", letterSpacing: "0.04em" }}>
              {CABINET.titre}
            </p>
          </div>
        </div>
      </div>

      <div style={{ width: "46%", color: PRINT_COLORS.ardoise, fontSize: "8.5pt" }}>
        <Champ label={`${CABINET.ville} le`} value={dateStr} />
        <Champ label="Nom" value={data.patientNom} />
        <Champ label="Prénom" value={data.patientPrenom} />
        <Champ label="Age" value={data.age !== null ? `${data.age} ans` : ""} />
      </div>
    </header>
  )
}

/** L'aperçu en direct peut recevoir une date incomplète pendant la saisie. */
function safeDate(date: string): string {
  try {
    return format(parseISO(date), "d MMMM yyyy", { locale: fr })
  } catch {
    return date
  }
}

/** Libellé + valeur sur une ligne pointillée, comme sur le papier à en-tête. */
function Champ({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline gap-1" style={{ marginBottom: "2.4mm" }}>
      <span className="shrink-0">{label} :</span>
      <span
        className="min-w-0 flex-1 truncate"
        style={{
          color: "#1a1a1a",
          fontWeight: 600,
          borderBottom: `0.5pt dotted ${PRINT_COLORS.ardoise}`,
          paddingLeft: "2px",
        }}
      >
        {value}
      </span>
    </div>
  )
}
