import { HEALTH } from "@/lib/health/checks";
import { healthResponse } from "@/lib/health/core";

/**
 * GET /health23: this site's health report (contract v1, lib/health/core.ts),
 * read by https://ritwick.com/health23 and by the owner directly. No login:
 * it holds setting names, never values, and no user data. Unlisted (no
 * sitemap or nav entry) and noindex; an optional HEALTH_MONITOR_TOKEN locks it.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Same limit as the /api/v1 lookup routes on purpose: Vercel bundles routes with equal settings into one function, and
// the report can only see calls recorded in its own process. With another value it always says "no calls".
export const maxDuration = 30;

export function GET(req: Request) {
  return healthResponse(req, HEALTH);
}
