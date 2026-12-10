import { withAuth } from '../lib/auth'
import { json } from '../lib/http'
import { countUnseenNewReleases, dismissRecommendation, getRecommendations, refreshRecommendations } from '../services/recommendations'

export const handleGetRecommendations = withAuth(async ({ env, ctx, user }) => json(await getRecommendations(env, ctx, user)))

export const handleRefreshRecommendations = withAuth(async ({ env, user }) => json(await refreshRecommendations(env, user)))

/** Just the number of new releases not yet seen: cheap, for a dot on the Discover button. */
export const handleCountNewReleases = withAuth(async ({ env, user }) => json({ count: await countUnseenNewReleases(env, user) }))

export const handleDismissRecommendation = withAuth(async ({ env, params, user }) => {
  await dismissRecommendation(env, user, params.workId ?? '')
  return new Response(null, { status: 204 })
})
