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
export const maxDuration = 15;

export function GET(req: Request) {
  return healthResponse(req, HEALTH);
}
