import { getFactures } from "@/actions/factures"
import { FacturesClient } from "./factures-client"

export default async function FacturesPage() {
  // La liste des patients n'est plus chargée ici : les suggestions du champ
  // patient sont interrogées en base à la frappe.
  const factures = await getFactures()
  return <FacturesClient factures={factures} />
}
