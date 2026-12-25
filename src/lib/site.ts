// Names, links and structured data shared by every page.
export const SITE_NAME = 'Peaks of Pakistan';
export const MAKER = {
  name: 'The Kashkol Company',
  linkedin: 'https://www.linkedin.com/company/145583800/',
  instagram: 'https://www.instagram.com/thekashkolcompany/',
};
/** Google Search Console's HTML tag code. It is public: anyone can see it in the page. */
export const GOOGLE_VERIFICATION = 'CMCwXDVnPlB9G86TSHqxnuK4WPpoALrBPGhvfWcRKUI';
const TITLE_MAX = 60; // search results cut titles at about this length

/** The browser title: the site name is added only when it fits. */
export const pageTitle = (title: string) => {
  const full = `${title} | ${SITE_NAME}`;
  return title.includes(SITE_NAME) || full.length > TITLE_MAX ? title : full;
};

/** Breadcrumb data for search engines. The last step is the page itself. */
export const breadcrumbs = (site: URL | undefined, steps: [name: string, path: string][]) => ({
  '@type': 'BreadcrumbList',
  itemListElement: steps.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: new URL(path, site).href })),
});

export const organization = { '@type': 'Organization', name: MAKER.name, sameAs: [MAKER.linkedin, MAKER.instagram] };
