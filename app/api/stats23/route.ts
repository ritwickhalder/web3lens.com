import { loadStats23 } from '@/lib/server/stats23'

/**
 * GET /api/stats23: the numbers on the public /stats23 page as JSON, read by
 * the combined view at https://ritwick.com/stats23. Aggregate counts only, the
 * same ones the page shows (no personal data), so it is public, needs no key
 * and any origin may read it. The CDN keeps a copy for a minute on top of the
 * loader's own one-minute cache.
 */
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const SITE = 'Web3Lens'

const HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'X-Robots-Tag': 'noindex, nofollow',
}

export async function GET() {
  const data = await loadStats23()
  if (!data) {
    return Response.json(
      { version: 1, site: SITE, error: 'Stats are temporarily unavailable' },
      { status: 503, headers: { ...HEADERS, 'Cache-Control': 'no-store' } }
    )
  }
  return Response.json(
    { version: 1, site: SITE, data },
    { headers: { ...HEADERS, 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' } }
  )
}
