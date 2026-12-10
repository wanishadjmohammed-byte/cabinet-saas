"use client"

import { useCallback, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import {
  createCout, deleteCout, getCoutsPage,
  type CoutFormData, type CoutRow,
} from "@/actions/couts"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { LoadMore } from "@/components/ui/load-more"
import { PAGE_SIZE } from "@/lib/pagination"
import { formatCurrency, formatDate, today, CATEGORIES_COUT } from "@/lib/utils"
import type { Role } from "@/lib/auth/guard"
import { Trash2, TrendingDown } from "lucide-react"
import { toast } from "sonner"

const EMPTY_FORM = (): CoutFormData => ({
  date: today(), categorie: "autre", description: "", montant: 0,
  nature: "variable", recurrence: "ponctuel", notes: null,
})

export function CoutsClient({
  couts: initialCouts, total: initialTotal, totalFixe: initialFixe,
  totalVariable: initialVariable, role,
}: {
  couts: CoutRow[]
  total: number
  /** Totaux calculés en base sur toutes les dépenses, pas sur la page affichée. */
  totalFixe: number
  totalVariable: number
  role: Role
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [deletingId, setDeletingId] = useState<string | null>(null)
  // La suppression est réservée à l'admin côté serveur : on n'affiche pas un bouton voué à échouer.
  const peutSupprimer = role === "admin"
  const [form, setForm] = useState<CoutFormData>(EMPTY_FORM)

  const [couts, setCouts] = useState<CoutRow[]>(initialCouts)
  const [total, setTotal] = useState(initialTotal)
  const [totalFixe, setTotalFixe] = useState(initialFixe)
  const [totalVar, setTotalVar] = useState(initialVariable)
  const [chargement, setChargement] = useState(false)

  // Les props ne servent qu'à l'amorçage : après le premier rendu, la liste est
  // pilotée côté client. Se resynchroniser sur `initialCouts` replierait la
  // liste à 25 lignes à chaque router.refresh().
  const charger = useCallback(async (offset: number, limit: number, append: boolean) => {
    setChargement(true)
    try {
      const page = await getCoutsPage({ offset, limit })
      setCouts((prev) => (append ? [...prev, ...page.rows] : page.rows))
      setTotal(page.total)
      setTotalFixe(page.totalFixe)
      setTotalVar(page.totalVariable)
    } catch {
      toast.error("Impossible de charger les dépenses")
    } finally {
      setChargement(false)
    }
  }, [])

  /** Recharge les lignes déjà affichées, pour ne pas replier la liste. */
  const recharger = useCallback(
    () => charger(0, Math.min(200, Math.max(PAGE_SIZE, couts.length)), false),
    [charger, couts.length]
  )

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.description) { toast.error("Description requise"); return }
    startTransition(async () => {
      try {
        await createCout(form)
        toast.success("Coût enregistré")
        setForm(EMPTY_FORM())
        await recharger()
        router.refresh()
      } catch (err: unknown) { toast.error(err instanceof Error ? err.message : "Erreur") }
    })
  }

  function handleDelete(id: string) {
    setDeletingId(null)
    startTransition(async () => {
      try {
        await deleteCout(id)
        toast.success("Dépense supprimée")
        await recharger()
        router.refresh()
      } catch {
        toast.error("Suppression impossible — réservée à l'administrateur")
      }
    })
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-lg font-semibold">Coûts & Dépenses</h1>
        <p className="text-sm text-muted-foreground">
          Fixes : <strong>{formatCurrency(totalFixe)}</strong> · Variables : <strong>{formatCurrency(totalVar)}</strong> · Total : <strong>{formatCurrency(totalFixe + totalVar)}</strong>
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card>
          <CardHeader><CardTitle>Nouvelle dépense</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="space-y-1.5">
                <Label>Catégorie</Label>
                <Select value={form.categorie} onValueChange={(v) => setForm((f) => ({ ...f, categorie: v as CoutFormData["categorie"] }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(CATEGORIES_COUT).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Description *</Label>
                <Input value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} required />
              </div>
              <div className="space-y-1.5">
                <Label>Montant (DA) *</Label>
                <Input type="number" min={1} value={form.montant || ""} onChange={(e) => setForm((f) => ({ ...f, montant: Number(e.target.value) }))} required />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <Label>Nature</Label>
                  <Select value={form.nature} onValueChange={(v) => setForm((f) => ({ ...f, nature: v as "fixe" | "variable" }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="fixe">Fixe</SelectItem>
                      <SelectItem value="variable">Variable</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Récurrence</Label>
                  <Select value={form.recurrence} onValueChange={(v) => setForm((f) => ({ ...f, recurrence: v as "mensuel" | "ponctuel" }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ponctuel">Ponctuel</SelectItem>
                      <SelectItem value="mensuel">Mensuel</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Date</Label>
                <Input type="date" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} />
              </div>
              <Button type="submit" className="w-full" disabled={isPending}>{isPending ? "…" : "Enregistrer"}</Button>
            </form>
          </CardContent>
        </Card>

        <div className="lg:col-span-2">
          <div className="border border-border rounded-lg bg-card overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/30 hover:bg-muted/30">
                  <TableHead>Date</TableHead><TableHead>Catégorie</TableHead>
                  <TableHead>Description</TableHead><TableHead>Nature</TableHead>
                  <TableHead className="text-right">Montant</TableHead><TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {couts.length === 0 ? (
                  <TableRow><TableCell colSpan={6} className="text-center py-12 text-muted-foreground">
                    <TrendingDown className="w-8 h-8 mx-auto mb-2 opacity-30" />Aucune dépense
                  </TableCell></TableRow>
                ) : (
                  couts.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="text-sm">{formatDate(c.date)}</TableCell>
                      <TableCell><Badge variant="secondary" className="text-xs">{CATEGORIES_COUT[c.categorie] ?? c.categorie}</Badge></TableCell>
                      <TableCell className="text-sm">{c.description}</TableCell>
                      <TableCell><span className={`text-xs font-medium ${c.nature === "fixe" ? "text-blue-600" : "text-orange-600"}`}>{c.nature === "fixe" ? "Fixe" : "Variable"}</span></TableCell>
                      <TableCell className="text-right text-sm font-semibold">{formatCurrency(c.montant)}</TableCell>
                      <TableCell>
                        {!peutSupprimer ? null : deletingId === c.id ? (
                          <div className="flex items-center gap-1 justify-end">
                            <button onClick={() => handleDelete(c.id)} className="text-xs px-2 py-1 rounded bg-red-500 text-white hover:bg-red-600 transition-colors">Oui</button>
                            <button onClick={() => setDeletingId(null)} className="text-xs px-2 py-1 rounded border border-border hover:bg-muted transition-colors">Non</button>
                          </div>
                        ) : (
                          <button onClick={() => setDeletingId(c.id)} title="Supprimer" className="text-muted-foreground hover:text-red-600 transition-colors p-1">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <LoadMore
            affiches={couts.length}
            total={total}
            chargement={chargement}
            libelle="dépenses"
            pas={PAGE_SIZE}
            onPlus={() => charger(couts.length, PAGE_SIZE, true)}
          />
        </div>
      </div>
    </div>
  )
}
