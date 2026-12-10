import { getConsultationsPage } from "@/actions/consultations"
import { getActiveServices } from "@/actions/services"
import { PAGE_SIZE } from "@/lib/pagination"
import { ConsultationsClient } from "./consultations-client"

export default async function ConsultationsPage() {
  const [page, services] = await Promise.all([
    getConsultationsPage({ limit: PAGE_SIZE }),
    getActiveServices(),
  ])
  return (
    <ConsultationsClient
      consultations={page.rows}
      total={page.total}
      caTotal={page.caTotal}
      services={services}
    />
  )
}
