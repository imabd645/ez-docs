// Builds index.html from src/template.html + content/*.
// Usage: node src/build.mjs   (or: npm run build)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { marked } from 'marked';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));

const escHtml = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => escHtml(s).replace(/"/g, '&quot;');

// ---------------------------------------------------------------------------
// Load content
// ---------------------------------------------------------------------------
const site = readJson('content/site.json');
const categories = readJson('content/categories.json').categories || [];

const sectionsDir = path.join(root, 'content/sections');
const sections = fs.readdirSync(sectionsDir)
  .filter(f => f.endsWith('.json'))
  .map(f => {
    const data = JSON.parse(fs.readFileSync(path.join(sectionsDir, f), 'utf8'));
    if (!data.id) throw new Error(`Section ${f} is missing "id"`);
    return { ...data, _file: f, order: Number(data.order) || 0 };
  });

// Validate
const seen = new Set();
for (const s of sections) {
  if (seen.has(s.id)) throw new Error(`Duplicate section id "${s.id}" (${s._file})`);
  seen.add(s.id);
}
const catIds = new Set(categories.map(c => c.id));
for (const s of sections) {
  if (s.sidebar !== false && !catIds.has(s.category)) {
    throw new Error(`Section "${s.id}" has unknown category "${s.category}". Valid ids: ${[...catIds].join(', ')}`);
  }
}
if (!seen.has(site.default_section)) {
  console.warn(`Warning: default_section "${site.default_section}" does not exist; falling back to "${sections[0]?.id}".`);
  site.default_section = sections[0]?.id || '';
}

const sortedCategories = [...categories].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
const catOrder = new Map(sortedCategories.map((c, i) => [c.id, i]));
const flatOrder = (s) => (catOrder.has(s.category) ? catOrder.get(s.category) : 999) * 10000 + s.order;
const sortedSections = [...sections].sort((a, b) => flatOrder(a) - flatOrder(b) || a.id.localeCompare(b.id));

// ---------------------------------------------------------------------------
// Markdown renderer (for sections with "format": "markdown")
// ---------------------------------------------------------------------------
marked.use({
  gfm: true,
  breaks: false,
  renderer: {
    code({ text, lang }) {
      const label = escHtml((lang || 'code').split(/\s+/)[0]);
      return '<div class="code-box">\n' +
        `  <div class="code-header"><div class="code-title"><span class="code-dot dot-green"></span><span>${label}</span></div><button class="copy-btn" onclick="copyCode(this)">Copy</button></div>\n` +
        `  <pre><code>${escHtml(text)}</code></pre>\n` +
        '</div>';
    },
  },
});

// ---------------------------------------------------------------------------
// Sidebar
// ---------------------------------------------------------------------------
function sidebarItemsFor(category) {
  const items = [];
  for (const item of category.items || []) {
    const action = item.action || 'classTab';
    if (action !== 'classTab') continue;
    items.push(`          <li><button class="sidebar-sub-btn" id="sub-class-${escAttr(item.target)}" onclick="selectClassTab('${escAttr(item.target)}')">${escHtml(item.label)}</button></li>`);
  }
  const secs = sortedSections.filter(s => s.sidebar !== false && s.category === category.id);
  for (const s of secs) {
    const active = s.id === site.default_section ? ' active' : '';
    items.push(`          <li><button class="sidebar-sub-btn${active}" id="btn-${escAttr(s.id)}" onclick="switchSection('${escAttr(s.id)}')">${escHtml(s.title || s.id)}</button></li>`);
  }
  return items;
}

const sidebarLines = [''];
for (const cat of sortedCategories) {
  const items = sidebarItemsFor(cat);
  sidebarLines.push(`      <!-- ${escHtml(cat.title)} -->`);
  sidebarLines.push(`      <div class="sidebar-accordion open"${cat.accordion_id ? ` id="${escAttr(cat.accordion_id)}"` : ''}>`);
  sidebarLines.push('        <button class="sidebar-accordion-header" onclick="toggleAccordion(this)">');
  sidebarLines.push(`          <span>${escHtml(cat.title)}</span>`);
  sidebarLines.push('          <span class="sidebar-chevron">▶</span>');
  sidebarLines.push('        </button>');
  sidebarLines.push('        <ul class="sidebar-submenu">');
  sidebarLines.push(...items);
  sidebarLines.push('        </ul>');
  sidebarLines.push('      </div>');
  sidebarLines.push('');
}
const sidebarHtml = sidebarLines.join('\n') + '\n';

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------
function renderBody(section) {
  const body = section.body ?? '';
  if ((section.format || 'html') === 'markdown') {
    return marked.parse(body).replace(/\n$/, '');
  }
  return body.replace(/\r\n/g, '\n');
}

const sectionBlocks = sortedSections.map(s => {
  const active = s.id === site.default_section ? ' active' : '';
  return `      <!-- SECTION: ${escHtml(s.title || s.id)} -->\n` +
    `      <section class="doc-section${active}" id="sec-${escAttr(s.id)}">\n` +
    `${renderBody(s)}\n` +
    '      </section>';
});
const sectionsHtml = '\n' + sectionBlocks.join('\n\n') + '\n';

// ---------------------------------------------------------------------------
// TOC (Quick Navigation)
// ---------------------------------------------------------------------------
const tocEntries = sortedSections
  .filter(s => s.toc_title)
  .map((s, i) => ({
    s,
    order: s.toc_order === null || s.toc_order === undefined || s.toc_order === '' ? Infinity : Number(s.toc_order),
    fallback: i,
  }))
  .sort((a, b) => a.order - b.order || a.fallback - b.fallback);

const tocHtml = tocEntries.map(({ s }, i) => {
  const num = i + 1;
  const active = s.id === site.default_section ? ' active' : '';
  const onclick = s.toc_action === 'classTab'
    ? `selectClassTab('${escAttr(s.toc_tab || '')}')`
    : `switchSection('${escAttr(s.id)}')`;
  return `        <li><a href="#${escAttr(s.id)}" class="toc-link${active}" onclick="${onclick}">${num}. ${escHtml(s.toc_title)}</a></li>`;
}).join('\n');

// ---------------------------------------------------------------------------
// Search items
// ---------------------------------------------------------------------------
const searchItems = [];
sortedSections.forEach((s, i) => {
  if (s.search_title) {
    searchItems.push({
      order: s.search_order === null || s.search_order === undefined || s.search_order === '' ? Infinity : Number(s.search_order),
      fallback: i,
      onclick: `selectSearch('${s.id}')`,
      title: s.search_title,
      desc: s.search_desc || s.title || '',
    });
  }
});
categories.forEach(c => {
  (c.items || []).forEach((item, j) => {
    if (item.search_title) {
      searchItems.push({
        order: item.search_order === null || item.search_order === undefined || item.search_order === '' ? Infinity : Number(item.search_order),
        fallback: 1000 + j,
        onclick: `selectSearchClass('${item.target}')`,
        title: item.search_title,
        desc: item.search_desc || '',
      });
    }
  });
});
searchItems.sort((a, b) => a.order - b.order || a.fallback - b.fallback);
const searchHtml = searchItems.map(it =>
  `        <div class="search-item" onclick="${escAttr(it.onclick)}">\n` +
  `          <div class="search-item-title">${it.title}</div>\n` +
  `          <div class="search-item-desc">${it.desc}</div>\n` +
  '        </div>'
).join('\n');

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------
const navLinksHtml = (site.nav_links || []).map(l => {
  const cls = 'nav-link' + (l.active ? ' active' : '');
  let onclick = '';
  if (l.action === 'switchSection') onclick = ` onclick="switchSection('${escAttr(l.target)}')"`;
  else if (l.action === 'selectClassTab') onclick = ` onclick="selectClassTab('${escAttr(l.target)}')"`;
  const external = /^https?:\/\//.test(l.href || '') ? ' target="_blank" rel="noopener noreferrer"' : '';
  return `        <a href="${escAttr(l.href || '#')}" class="${cls}"${onclick}${external}>${escHtml(l.label)}</a>`;
}).join('\n');

const navPillsHtml = (site.header_pills || []).map(p => {
  const cls = 'nav-pill' + (p.accent ? ' accent' : '');
  return `\n        <a href="${escAttr(p.href)}" target="_blank" rel="noopener noreferrer" class="${cls}" title="${escAttr(p.title || p.label)}">${escHtml(p.label)}</a>`;
}).join('');

// ---------------------------------------------------------------------------
// Structured data (JSON-LD)
// ---------------------------------------------------------------------------
const personId = `${site.website_url}#person`;
const jsonld = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      '@id': `${site.canonical_url}#website`,
      url: site.canonical_url,
      name: site.site_name,
      description: site.og_description,
      inLanguage: 'en',
      publisher: { '@id': personId },
    },
    {
      '@type': 'TechArticle',
      '@id': `${site.canonical_url}#article`,
      headline: site.title,
      description: site.og_description,
      url: site.canonical_url,
      mainEntityOfPage: site.canonical_url,
      inLanguage: 'en',
      author: { '@id': personId },
      publisher: { '@id': personId },
    },
    {
      '@type': 'Person',
      '@id': personId,
      name: site.author,
      url: site.author_url,
      sameAs: site.author_same_as || [],
    },
    {
      '@type': 'SoftwareApplication',
      '@id': `${site.website_url}#software`,
      name: 'EZ Programming Language',
      url: site.website_url,
      applicationCategory: 'DeveloperApplication',
      operatingSystem: 'Windows, macOS, Linux',
      description: site.software_description || '',
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      license: site.license || 'https://opensource.org/licenses/MIT',
      sameAs: [site.github_url],
    },
  ],
};
const jsonldStr = JSON.stringify(jsonld).replace(/<\//g, '<\\/');

// ---------------------------------------------------------------------------
// Class tabs (used by JS hash routing)
// ---------------------------------------------------------------------------
const classTabs = categories.flatMap(c => (c.items || []).filter(i => (i.action || 'classTab') === 'classTab').map(i => i.target));

// ---------------------------------------------------------------------------
// Assemble
// ---------------------------------------------------------------------------
let html = fs.readFileSync(path.join(root, 'src/template.html'), 'utf8').replace(/\r\n/g, '\n');

const tokens = {
  '{{title}}': escHtml(site.title),
  '{{title_attr}}': escAttr(site.title),
  '{{description_attr}}': escAttr(site.description),
  '{{keywords_attr}}': escAttr(site.keywords),
  '{{author_attr}}': escAttr(site.author),
  '{{theme_color_attr}}': escAttr(site.theme_color),
  '{{canonical_url_attr}}': escAttr(site.canonical_url),
  '{{site_name_attr}}': escAttr(site.site_name),
  '{{og_description_attr}}': escAttr(site.og_description),
  '{{og_locale_attr}}': escAttr(site.og_locale),
  '{{og_image_attr}}': escAttr(site.og_image || `${String(site.canonical_url || '').replace(/\/$/, '')}/og-image.png`),
  '{{twitter_title_attr}}': escAttr(site.twitter_title),
  '{{twitter_description_attr}}': escAttr(site.twitter_description),
  '{{jsonld}}': jsonldStr,
  '{{default_section}}': escAttr(site.default_section),
  '{{logo_mark}}': escHtml(site.logo_mark),
  '{{logo_text}}': escHtml(site.logo_text),
  '{{version_url_attr}}': escAttr(site.version_url),
  '{{version}}': escHtml(site.version),
  '{{NAV_LINKS}}': navLinksHtml,
  '{{NAV_PILLS}}': navPillsHtml,
  '{{SIDEBAR}}': sidebarHtml,
  '{{SECTIONS}}': sectionsHtml,
  '{{TOC}}': tocHtml,
  '{{SEARCH_ITEMS}}': searchHtml,
  '{{class_tabs}}': JSON.stringify(classTabs),
};
for (const [k, v] of Object.entries(tokens)) html = html.split(k).join(v);

const leftover = html.match(/\{\{[A-Za-z_]+\}\}/);
if (leftover) throw new Error('Unreplaced template token: ' + leftover[0]);

fs.writeFileSync(path.join(root, 'index.html'), html);
console.log(`Built index.html: ${sortedSections.length} sections, ${sortedCategories.length} categories, ${tocEntries.length} TOC entries, ${searchItems.length} search items (${html.length} bytes)`);
