import type { MetadataRoute } from 'next';
import { SITE } from '@/config/site';
import { ROBOTS_DISALLOW } from '@/lib/robots';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ROBOTS_DISALLOW },
    sitemap: `${SITE.url}/sitemap.xml`,
    host: SITE.url,
  };
}
