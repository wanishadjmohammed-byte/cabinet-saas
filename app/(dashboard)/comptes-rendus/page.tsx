import { getComptesRendus } from "@/actions/comptes-rendus"
import { db } from "@/lib/db"
import { profiles } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { ComptesRendusClient } from "./comptes-rendus-client"

export default async function ComptesRendusPage() {
  // La liste des patients n'est plus chargée ici : le champ de sélection
  // interroge la base à la frappe (voir PatientPicker).
  const [comptesRendus, medecins] = await Promise.all([
    getComptesRendus(),
    db.query.profiles.findMany({ where: eq(profiles.role, "medecin") }),
  ])

  return <ComptesRendusClient comptesRendus={comptesRendus} medecins={medecins} />
}
