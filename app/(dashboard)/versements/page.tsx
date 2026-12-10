import { getVersementsPage } from "@/actions/versements"
import { PAGE_SIZE } from "@/lib/pagination"
import { today } from "@/lib/utils"
import { VersementsClient } from "./versements-client"

export default async function VersementsPage() {
  const page = await getVersementsPage({ limit: PAGE_SIZE, jour: today() })
  return (
    <VersementsClient
      versements={page.rows}
      total={page.total}
      totalEncaisse={page.totalEncaisse}
      totalJour={page.totalJour}
    />
  )
}
