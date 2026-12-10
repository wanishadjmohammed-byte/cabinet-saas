import { getCertificats } from "@/actions/certificats"
import { db } from "@/lib/db"
import { profiles } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { CertificatsClient } from "./certificats-client"

export default async function CertificatsPage() {
  // La liste des patients n'est plus chargée ici : le champ de sélection
  // interroge la base à la frappe (voir PatientPicker).
  const [certificats, medecins] = await Promise.all([
    getCertificats(),
    db.query.profiles.findMany({ where: eq(profiles.role, "medecin") }),
  ])

  return <CertificatsClient certificats={certificats} medecins={medecins} />
}
