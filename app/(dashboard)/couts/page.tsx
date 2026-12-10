import { getCoutsPage } from "@/actions/couts"
import { currentRole } from "@/lib/auth/role"
import { PAGE_SIZE } from "@/lib/pagination"
import { CoutsClient } from "./couts-client"

export default async function CoutsPage() {
  const [page, role] = await Promise.all([
    getCoutsPage({ limit: PAGE_SIZE }),
    currentRole(),
  ])
  return (
    <CoutsClient
      couts={page.rows}
      total={page.total}
      totalFixe={page.totalFixe}
      totalVariable={page.totalVariable}
      role={role}
    />
  )
}
