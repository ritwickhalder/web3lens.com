import { BLOG_CATEGORIES } from '@/config/blog';
import { EXTENSION_STORES, OTHER_PRODUCTS, PRO_ON_SALE, SITE } from '@/config/site';
import { TOOLS } from '@/config/tools';
import { getAllPosts } from '@/lib/blog/posts';

/**
 * llms.txt (https://llmstxt.org): a plain Markdown map of the site for language models and answer engines, built
 * from the same data as the pages so the two can't disagree.
 */
export function llmsTxt(): string {
  const posts = getAllPosts();
  const lines = [
    `# ${SITE.name}`,
    '',
    '> A free search engine and block explorer for 700+ blockchains. Paste any address, transaction hash, block or name; Web3Lens detects what it is, shows native results where it can, and links to the exact page on the right block explorer for the rest.',
    '',
    'Web3Lens only reads public blockchain data. It never asks for a wallet connection, a private key or a recovery phrase. Each result names its source and when it was fetched, and a check without reports is not worded as "safe".',
    '',
    '## Install the extension',
    '',
    ...EXTENSION_STORES.filter((s) => s.url).map((s) => `- [${s.name}](${s.url})`),
    '',
    '## Main pages',
    '',
    `- [Search](${SITE.url}): look up an address, transaction, block or name`,
    `- [Developer tools](${SITE.url}/tools): converters, validators and decoders`,
    `- [Batch search](${SITE.url}/batch): check a list of addresses at once`,
    `- [Block explorers](${SITE.url}/explorer): the explorer directory, chain by chain`,
    `- [Gas tracker](${SITE.url}/gas): live network fees`,
    `- [Blockchain guide](${SITE.url}/blockchain-guide): the basics explained`,
    `- [Extension](${SITE.url}/extension): right-click lookups in Chrome, Firefox and Edge`,
    ...(PRO_ON_SALE ? [`- [Pricing](${SITE.url}/pricing): Free and Pro compared`] : []),
    `- [Changelog](${SITE.url}/changelog): release notes`,
    `- [About](${SITE.url}/about)`,
    `- [Privacy policy](${SITE.url}/privacy-policy)`,
    `- Contact: ${SITE.email}`,
    '',
    '## Developer tools',
    '',
    ...TOOLS.map((t) => `- [${t.title}](${SITE.url}/tools/${t.slug}): ${t.description}`),
    '',
    '## Guides',
    '',
  ];
  for (const c of BLOG_CATEGORIES) {
    const inCategory = posts.filter((p) => p.category === c.slug);
    if (inCategory.length) lines.push(`### ${c.name}`, '', ...inCategory.map((p) => `- [${p.title}](${SITE.url}/blog/${p.slug}): ${p.description}`), '');
  }
  lines.push('## Related products from the same developer', '', ...OTHER_PRODUCTS.map((p) => `- [${p.name}](${p.href}): ${p.description}`), '');
  return lines.join('\n');
}
