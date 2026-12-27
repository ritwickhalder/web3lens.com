import { handle, json, options } from '@/lib/server/api';
import { gasOverview } from '@/lib/server/lookup';

/** GET /api/v1/gas — gas prices on the supported EVM chains and Bitcoin fee estimates. */
export function GET(request: Request) {
  return handle(request, async () => json(await gasOverview(), { maxAge: 30 }));
}

export const OPTIONS = options;
/** Hung providers must not hold the function (and its memory) for Vercel's 300 s default. */
export const maxDuration = 30;
