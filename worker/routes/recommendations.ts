import { withAuth } from '../lib/auth'
import { json } from '../lib/http'
import { dismissRecommendation, getRecommendations, refreshRecommendations } from '../services/recommendations'

export const handleGetRecommendations = withAuth(async ({ env, ctx, user }) => json(await getRecommendations(env, ctx, user)))

export const handleRefreshRecommendations = withAuth(async ({ env, user }) => json(await refreshRecommendations(env, user)))

export const handleDismissRecommendation = withAuth(async ({ env, params, user }) => {
  await dismissRecommendation(env, user, params.workId ?? '')
  return new Response(null, { status: 204 })
})
