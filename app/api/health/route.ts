import { HEALTH } from '@/lib/health/checks';
import { healthResponse } from '@/lib/health/core';

/**
 * GET /api/health: liveness only ({ ok, service, timestamp }).
 * GET /api/health?report=1: the full report (contract v1, lib/health/core.ts)
 * that https://ritwick.com/health polls. No token needed unless this site sets
 * the optional HEALTH_MONITOR_TOKEN. Setting names, never values; no user data.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 15;

export function GET(request: Request) {
  return healthResponse(request, HEALTH);
}
