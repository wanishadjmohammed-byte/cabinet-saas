import { getPatientsPage } from "@/actions/patients"
import { PAGE_SIZE } from "@/lib/pagination"
import { PatientsClient } from "./patients-client"

export default async function PatientsPage() {
  const { rows, total } = await getPatientsPage({ limit: PAGE_SIZE })
  return <PatientsClient initialPatients={rows} total={total} />
}
