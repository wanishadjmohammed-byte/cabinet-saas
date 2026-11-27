"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import {
  getPatientHistorique,
  type PatientHistorique,
  type HistoriqueConsultation,
} from "@/actions/patients"
import { Button } from "@/components/ui/button"
import { calcAge, formatCurrency, formatDate } from "@/lib/utils"
import {
  ChevronDown, Printer, CopyPlus, FileText, Stethoscope,
  ShieldCheck, AlertCircle, Loader2,
} from "lucide-react"

/**
 * Charge le dossier d'un patient. `patientId` nul (patient non enregistré)
 * laisse le hook au repos — aucun appel réseau.
 */
export function usePatientHistorique(
  patientId: string | null | undefined,
  excludeConsultationId?: string
) {
  const [data, setData] = useState<PatientHistorique | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  /** Numéro de la requête en cours — une réponse périmée est ignorée. */
  const requete = useRef(0)

  const charger = useCallback(() => {
    if (!patientId) return
    const n = ++requete.current
    setLoading(true)
    setError(false)
    getPatientHistorique(patientId, excludeConsultationId)
      .then((d) => { if (requete.current === n) setData(d) })
      .catch(() => { if (requete.current === n) setError(true) })
      .finally(() => { if (requete.current === n) setLoading(false) })
  }, [patientId, excludeConsultationId])

  useEffect(() => {
    if (!patientId) {
      requete.current++
      setData(null)
      setLoading(false)
      setError(false)
      return
    }
    charger()
  }, [patientId, charger])

  const total =
    (data?.consultations.length ?? 0) +
    (data?.comptesRendus.length ?? 0) +
    (data?.certificats.length ?? 0)

  return { data, loading, error, total, recharger: charger }
}

const NATURE_LABELS: Record<string, string> = {
  arret: "Arrêt de travail",
  prolongation: "Prolongation",
  reprise: "Reprise",
}

type Onglet = "consultations" | "comptes_rendus" | "certificats"

function ouvrirImpression(href: string) {
  window.open(href, "_blank", "noopener")
}

// ─── Entrée dépliable ─────────────────────────────────────────────────────────

function Entree({
  titre, sousTitre, badge, ouvert, onToggle, children, actions,
}: {
  titre: string
  sousTitre: string
  badge?: React.ReactNode
  ouvert: boolean
  onToggle: () => void
  children?: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <div className="rounded-lg border border-border bg-card overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-start gap-2 px-3 py-2.5 text-left transition-colors hover:bg-accent/50"
      >
        <ChevronDown
          className={`mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${
            ouvert ? "" : "-rotate-90"
          }`}
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="truncate text-sm font-medium">{titre}</span>
            {badge}
          </span>
          <span className="mt-0.5 block text-xs text-muted-foreground">{sousTitre}</span>
        </span>
      </button>
      {ouvert && (
        <div className="space-y-3 border-t border-border px-3 py-3">
          {children}
          {actions && <div className="flex flex-wrap items-center gap-2 pt-0.5">{actions}</div>}
        </div>
      )}
    </div>
  )
}

function Bloc({ titre, texte, mono }: { titre: string; texte: string; mono?: boolean }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {titre}
      </p>
      <p className={`mt-1 whitespace-pre-wrap text-sm leading-relaxed ${mono ? "font-mono text-[13px]" : ""}`}>
        {texte}
      </p>
    </div>
  )
}

function Vide({ texte }: { texte: string }) {
  return (
    <div className="py-8 text-center">
      <p className="text-sm text-muted-foreground">{texte}</p>
    </div>
  )
}

// ─── Panneau ──────────────────────────────────────────────────────────────────

/**
 * Dossier du patient : consultations passées, comptes rendus, certificats.
 * `onReutiliserOrdonnance` affiche un bouton de recopie sur chaque ordonnance
 * — le médecin repart de la dernière prescription au lieu de la retaper.
 */
export function PatientHistoriquePanel({
  data, loading, error, onReutiliserOrdonnance, onRecharger,
}: {
  data: PatientHistorique | null
  loading: boolean
  error?: boolean
  onReutiliserOrdonnance?: (consultation: HistoriqueConsultation) => void
  onRecharger?: () => void
}) {
  const [onglet, setOnglet] = useState<Onglet>("consultations")
  const [ouvert, setOuvert] = useState<string | null>(null)

  // La consultation la plus récente est dépliée d'office : c'est celle qu'on lit.
  useEffect(() => {
    if (data?.consultations[0]) setOuvert(data.consultations[0].id)
  }, [data])

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Chargement du dossier…
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex flex-col items-center gap-3 py-12 text-center">
        <AlertCircle className="h-6 w-6 text-muted-foreground/50" />
        <p className="text-sm text-muted-foreground">Impossible de charger le dossier.</p>
        {onRecharger && (
          <Button size="sm" variant="outline" onClick={onRecharger}>Réessayer</Button>
        )}
      </div>
    )
  }

  if (!data) return <Vide texte="Aucun dossier pour ce patient." />

  const { patient } = data
  const age = calcAge(patient.dateNaissance)
  const restant = data.montantDu - data.totalVerse

  const ONGLETS: { id: Onglet; label: string; n: number; icon: React.ElementType }[] = [
    { id: "consultations", label: "Consultations", n: data.consultations.length, icon: Stethoscope },
    { id: "comptes_rendus", label: "Comptes rendus", n: data.comptesRendus.length, icon: FileText },
    { id: "certificats", label: "Certificats", n: data.certificats.length, icon: ShieldCheck },
  ]

  return (
    <div className="space-y-3">
      {/* ── Fiche patient ── */}
      <div className="rounded-lg border border-border bg-muted/30 px-3 py-2.5">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <p className="text-sm font-semibold">{patient.prenom} {patient.nom}</p>
          <span className="font-mono text-[11px] text-muted-foreground">{patient.ref}</span>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {[
            age != null ? `${age} ans` : null,
            patient.sexe === "H" ? "Homme" : patient.sexe === "F" ? "Femme" : null,
            patient.telephone,
            `patient depuis le ${formatDate(patient.inscritLe.slice(0, 10))}`,
          ].filter(Boolean).join(" · ")}
        </p>

        {patient.pathologie && (
          <p className="mt-2 text-xs">
            <span className="text-muted-foreground">Pathologie : </span>
            <span className="font-medium">{patient.pathologie}</span>
          </p>
        )}

        {patient.notesMedicales && (
          <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800">
              Notes médicales du dossier
            </p>
            <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-amber-900">
              {patient.notesMedicales}
            </p>
          </div>
        )}

        {data.montantDu > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            Dû {formatCurrency(data.montantDu)} · versé {formatCurrency(data.totalVerse)} ·{" "}
            <span className={restant > 0 ? "font-semibold text-red-600" : "font-semibold text-emerald-600"}>
              {restant > 0 ? `reste ${formatCurrency(restant)}` : "soldé"}
            </span>
          </p>
        )}
      </div>

      {!data.medicalVisible && (
        <p className="rounded-md border border-border bg-muted/40 px-2.5 py-2 text-xs text-muted-foreground">
          Les données médicales (diagnostics, ordonnances, notes) sont réservées aux médecins.
        </p>
      )}

      {/* ── Onglets ── */}
      <div className="flex items-center gap-1 overflow-x-auto">
        {ONGLETS.map((o) => {
          const Icon = o.icon
          const actif = onglet === o.id
          return (
            <button
              key={o.id}
              type="button"
              onClick={() => setOnglet(o.id)}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 text-xs transition-colors ${
                actif
                  ? "border-foreground bg-foreground text-background"
                  : "border-border text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {o.label}
              <span className={`rounded-full px-1.5 text-[10px] font-semibold ${actif ? "bg-background/20" : "bg-muted"}`}>
                {o.n}
              </span>
            </button>
          )
        })}
      </div>

      {/* ── Consultations ── */}
      {onglet === "consultations" && (
        data.consultations.length === 0 ? (
          <Vide texte="Aucune consultation antérieure." />
        ) : (
          <div className="space-y-2">
            {data.consultations.map((c) => (
              <Entree
                key={c.id}
                titre={c.service ?? "Consultation"}
                sousTitre={[formatDate(c.date), c.medecin, c.ref].filter(Boolean).join(" · ")}
                badge={
                  <span className="shrink-0 text-xs font-semibold text-muted-foreground">
                    {formatCurrency(c.prixFinal)}
                  </span>
                }
                ouvert={ouvert === c.id}
                onToggle={() => setOuvert(ouvert === c.id ? null : c.id)}
                actions={
                  !data.medicalVisible && !(onReutiliserOrdonnance && c.ordonnance) ? undefined : (
                  <>
                    {onReutiliserOrdonnance && c.ordonnance && (
                      <Button size="sm" variant="outline" onClick={() => onReutiliserOrdonnance(c)}>
                        <CopyPlus className="mr-1.5 h-3.5 w-3.5" />
                        Réutiliser l&apos;ordonnance
                      </Button>
                    )}
                    {/* L'ordonnance imprimée est un document médical. */}
                    {data.medicalVisible && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => ouvrirImpression(`/print/ordonnance/${c.id}`)}
                      >
                        <Printer className="mr-1.5 h-3.5 w-3.5" />
                        Imprimer
                      </Button>
                    )}
                  </>
                  )
                }
              >
                {c.diagnostic && <Bloc titre="Diagnostic" texte={c.diagnostic} />}
                {c.ordonnance && <Bloc titre="Ordonnance" texte={c.ordonnance} mono />}
                {c.notesMedicales && <Bloc titre="Notes médicales" texte={c.notesMedicales} />}
                {!c.diagnostic && !c.ordonnance && !c.notesMedicales && (
                  <p className="text-xs text-muted-foreground">
                    {data.medicalVisible
                      ? "Aucune note médicale sur cette consultation."
                      : "Contenu médical masqué."}
                  </p>
                )}
              </Entree>
            ))}
          </div>
        )
      )}

      {/* ── Comptes rendus ── */}
      {onglet === "comptes_rendus" && (
        data.comptesRendus.length === 0 ? (
          <Vide texte="Aucun compte rendu." />
        ) : (
          <div className="space-y-2">
            {data.comptesRendus.map((cr) => (
              <Entree
                key={cr.id}
                titre={cr.type}
                sousTitre={[formatDate(cr.date), cr.medecin, cr.ref].filter(Boolean).join(" · ")}
                ouvert={ouvert === cr.id}
                onToggle={() => setOuvert(ouvert === cr.id ? null : cr.id)}
                actions={
                  data.medicalVisible ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => ouvrirImpression(`/print/compte-rendu/${cr.id}`)}
                    >
                      <Printer className="mr-1.5 h-3.5 w-3.5" />
                      Imprimer
                    </Button>
                  ) : undefined
                }
              >
                {cr.motif && <Bloc titre="Motif" texte={cr.motif} />}
                {cr.contenu ? (
                  <Bloc titre="Contenu" texte={cr.contenu} />
                ) : (
                  <p className="text-xs text-muted-foreground">Contenu médical masqué.</p>
                )}
              </Entree>
            ))}
          </div>
        )
      )}

      {/* ── Certificats ── */}
      {onglet === "certificats" && (
        data.certificats.length === 0 ? (
          <Vide texte="Aucun certificat." />
        ) : (
          <div className="space-y-2">
            {data.certificats.map((ct) => (
              <Entree
                key={ct.id}
                titre={NATURE_LABELS[ct.nature] ?? ct.nature}
                sousTitre={[formatDate(ct.date), ct.ref].filter(Boolean).join(" · ")}
                ouvert={ouvert === ct.id}
                onToggle={() => setOuvert(ouvert === ct.id ? null : ct.id)}
                actions={
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => ouvrirImpression(`/print/certificat/${ct.id}`)}
                  >
                    <Printer className="mr-1.5 h-3.5 w-3.5" />
                    Imprimer
                  </Button>
                }
              >
                {ct.nature === "reprise" ? (
                  <Bloc titre="Reprise" texte={formatDate(ct.dateReprise)} />
                ) : (
                  <Bloc
                    titre="Période"
                    texte={`${ct.nombreJours ?? "—"} jour(s) — du ${formatDate(ct.dateDebut)} au ${formatDate(ct.dateFin)}`}
                  />
                )}
              </Entree>
            ))}
          </div>
        )
      )}
    </div>
  )
}
