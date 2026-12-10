import { withAuth } from '../lib/auth'
import { json } from '../lib/http'
import { buildExport } from '../services/export'

export const handleExport = withAuth(async ({ env, user }) => {
  const data = await buildExport(env, user)
  const date = data.exportedAt.slice(0, 10)
  return json(data, {
    headers: { 'Content-Disposition': `attachment; filename="folio-${user.username}-${date}.json"` },
  })
})
