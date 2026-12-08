import { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/site';

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = `${SITE_URL}`;

  const routes = [
    '',
    '/de/leads-verkaufen-deutschland',
    '/de/photovoltaik-leads',
    '/de/waermepumpen-leads',
    '/de/deutschsprachiges-callcenter',
    '/de/impressum',
    '/de/datenschutz',
  ];

  return routes.map((route) => ({
    url: `${baseUrl}${route}`,
    lastModified: new Date(),
    changeFrequency: 'weekly' as const,
    priority: route === '' ? 1.0 : 0.8,
  }));
}
