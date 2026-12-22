import { HEALTH } from '@/lib/health/checks';
import { healthResponse } from '@/lib/health/core';

/**
 * GET /api/health. Without credentials: liveness only ({ ok, service,
 * timestamp }). With `Authorization: Bearer $HEALTH_MONITOR_TOKEN`: the full
 * report (contract v1, lib/health/core.ts) that https://ritwick.com/health
 * polls. Setting names only, never values, and no user data.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 15;

export function GET(request: Request) {
  return healthResponse(request, HEALTH);
}
