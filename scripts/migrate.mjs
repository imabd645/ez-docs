// One-time migration: splits the hand-written index.html into
//   content/site.json, content/categories.json, content/sections/*.json
//   and src/template.html
// Usage: node scripts/migrate.mjs   (run once, before the first build)
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const existing = path.join(root, 'content/sections');
if (fs.existsSync(existing) && fs.readdirSync(existing).some(f => f.endsWith('.json'))) {
  console.error('content/sections already contains section files — migration has already run. Aborting.');
  process.exit(1);
}
const htmlPath = path.join(root, 'index.html');
let html = fs.readFileSync(htmlPath, 'utf8').replace(/\r\n/g, '\n');

const decode = (s) => s
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ---------------------------------------------------------------------------
// 1. Sections
// ---------------------------------------------------------------------------
const lines = html.split('\n');
const sections = new Map();
for (let i = 0; i < lines.length; i++) {
  const m = lines[i].match(/^\s*<section class="doc-section([^"]*)" id="sec-([^"]+)">\s*$/);
  if (!m) continue;
  let end = i + 1;
  while (end < lines.length && lines[end].trim() !== '</section>') end++;
  if (end >= lines.length) throw new Error('Unclosed section: ' + m[2]);
  const body = lines.slice(i + 1, end).join('\n');
  sections.set(m[2], { id: m[2], active: m[1].includes('active'), body });
  i = end;
}
console.log('sections:', sections.size);

// ---------------------------------------------------------------------------
// 2. Sidebar
// ---------------------------------------------------------------------------
const sidebarStart = html.indexOf('<aside class="sidebar">');
const sidebarEnd = html.indexOf('</aside>', sidebarStart);
const sidebarHtml = html.slice(sidebarStart, sidebarEnd);
const categories = [];
const sidebarSectionMeta = new Map(); // sectionId -> { label, category, order }
const classItems = []; // { label, action:'classTab', target, search... }

const catRe = /<div class="sidebar-accordion open"(?: id="([^"]+)")?>\s*<button class="sidebar-accordion-header"[^>]*>\s*<span>([\s\S]*?)<\/span>\s*<span class="sidebar-chevron">[\s\S]*?<\/button>\s*<ul class="sidebar-submenu">([\s\S]*?)<\/ul>\s*<\/div>/g;
let cm;
while ((cm = catRe.exec(sidebarHtml))) {
  const [, accordionId, rawTitle, submenu] = cm;
  const title = decode(rawTitle.trim());
  const numMatch = title.match(/^(\d+)\.\s*(.*)$/);
  const catOrder = numMatch ? Number(numMatch[1]) : categories.length + 1;
  let catId = slug(numMatch ? numMatch[2] : title);
  if (/built-in-classes/.test(catId)) catId = 'builtin-classes';
  const cat = { id: catId, title, order: catOrder };
  if (accordionId) cat.accordion_id = accordionId;

  const liRe = /<li><button class="sidebar-sub-btn[^"]*" id="([^"]+)" onclick="(switchSection|selectClassTab)\('([^']+)'\)">([\s\S]*?)<\/button><\/li>/g;
  let lm;
  let order = 0;
  let hasClassItems = false;
  while ((lm = liRe.exec(submenu))) {
    const [, btnId, action, target, rawLabel] = lm;
    const label = rawLabel.trim();
    if (action === 'switchSection') {
      order++;
      sidebarSectionMeta.set(target, { label: decode(label), category: cat.id, order });
    } else {
      hasClassItems = true;
      classItems.push({ label: decode(label), action: 'classTab', target });
    }
  }
  if (hasClassItems) cat.items = classItems.length ? null : null; // filled below
  categories.push(cat);
}
// attach class items to their category (the one with accordion id or builtin-classes)
const classCat = categories.find(c => c.id === 'builtin-classes');
if (!classCat) throw new Error('builtin-classes category not found');
classCat.items = classItems;
console.log('categories:', categories.length, categories.map(c => c.id).join(', '));
console.log('sidebar sections:', sidebarSectionMeta.size);

// ---------------------------------------------------------------------------
// 3. TOC
// ---------------------------------------------------------------------------
const tocRe = /<li><a href="([^"]+)" class="toc-link[^"]*" onclick="(switchSection|selectClassTab)\('([^']+)'\)">([^<]+)<\/a><\/li>/g;
const tocMeta = new Map();
let tm;
while ((tm = tocRe.exec(html))) {
  const [, href, action, target, rawLabel] = tm;
  const m = rawLabel.match(/^(\d+)\.\s*(.*)$/);
  const tocOrder = m ? Number(m[1]) : null;
  const tocTitle = decode(m ? m[2] : rawLabel);
  const secId = action === 'switchSection' ? target : 'builtin-classes';
  const rec = { toc_title: tocTitle, toc_order: tocOrder };
  if (action === 'selectClassTab') { rec.toc_action = 'classTab'; rec.toc_tab = target; }
  tocMeta.set(secId, rec);
}
console.log('toc entries:', tocMeta.size);

// ---------------------------------------------------------------------------
// 4. Search items
// ---------------------------------------------------------------------------
const searchItemRe = /<div class="search-item" onclick="(selectSearch|selectSearchClass)\('([^']+)'\)">\s*<div class="search-item-title">([\s\S]*?)<\/div>\s*<div class="search-item-desc">([\s\S]*?)<\/div>\s*<\/div>/g;
const searchMeta = new Map();
let sm;
let searchOrder = 0;
while ((sm = searchItemRe.exec(html))) {
  searchOrder++;
  const [, action, target, title, desc] = sm;
  const key = (action === 'selectSearch' ? 'sec:' : 'cls:') + target;
  searchMeta.set(key, { search_title: title.trim(), search_desc: desc.trim(), search_order: searchOrder });
}
console.log('search items:', searchOrder);

// Attach search metadata to class items
for (const item of classItems) {
  const meta = searchMeta.get('cls:' + item.target);
  if (meta) {
    item.search_title = meta.search_title;
    item.search_desc = meta.search_desc;
    item.search_order = meta.search_order;
  } else {
    console.warn('no search item for class tab', item.target);
  }
}

// ---------------------------------------------------------------------------
// 5. Write section files
// ---------------------------------------------------------------------------
fs.mkdirSync(path.join(root, 'content/sections'), { recursive: true });
let missingSidebar = [];
for (const [id, sec] of sections) {
  const side = sidebarSectionMeta.get(id);
  const toc = tocMeta.get(id) || {};
  const search = searchMeta.get('sec:' + id) || {};
  const out = {
    id,
    title: side ? side.label : id,
    category: side ? side.category : '',
    order: side ? side.order : 0,
    sidebar: Boolean(side),
    toc_title: toc.toc_title || '',
    toc_order: toc.toc_order ?? null,
  };
  if (toc.toc_action) { out.toc_action = toc.toc_action; out.toc_tab = toc.toc_tab; }
  out.search_title = search.search_title || '';
  out.search_desc = search.search_desc || '';
  out.search_order = search.search_order ?? null;
  out.body = sec.body;
  if (!side) missingSidebar.push(id);
  fs.writeFileSync(path.join(root, 'content/sections', id + '.json'), JSON.stringify(out, null, 2) + '\n');
}
console.log('sections without sidebar entry:', missingSidebar.join(', ') || '(none)');

// Section ids present in sidebar/toc/search but missing a <section>
for (const id of sidebarSectionMeta.keys()) if (!sections.has(id)) console.warn('sidebar id has no section:', id);
for (const [key] of searchMeta) {
  if (key.startsWith('sec:')) {
    const id = key.slice(4);
    if (!sections.has(id)) console.warn('search id has no section:', id);
  }
}
for (const c of categories) if (c.id === 'builtin-classes') { /* items attached */ }

// ---------------------------------------------------------------------------
// 6. categories.json
// ---------------------------------------------------------------------------
fs.writeFileSync(path.join(root, 'content/categories.json'), JSON.stringify({ categories }, null, 2) + '\n');

// ---------------------------------------------------------------------------
// 7. site.json
// ---------------------------------------------------------------------------
const site = {
  site_name: 'EZ Language Documentation',
  title: 'EZ Language — Official Documentation & Complete Language Specification',
  description: 'Official comprehensive documentation, language specification, built-in classes, and complete API reference for the EZ Language — the modern scripting language for Windows with built-in GUI, SQLite, async/await, and single .exe bundler.',
  keywords: 'EZ language, EZ programming language, EZ documentation, EZ language specification, EZ builtins, EZ standard library, EZ CLI, EZ SQLite, EZ GUI, EZ async, EZ FFI',
  author: 'Abdullah Masood',
  canonical_url: 'https://docs.ez-lang.site/',
  og_locale: 'en_US',
  og_description: 'Official documentation, language specification, built-in classes, standard library and complete API reference for the EZ programming language.',
  twitter_title: 'EZ Language — Official Documentation',
  twitter_description: 'Official documentation, language specification, built-in classes, standard library and complete API reference for the EZ programming language.',
  theme_color: '#0d0f14',
  logo_mark: 'EZ',
  logo_text: 'EZ-Language',
  version: 'v5.5.1',
  version_url: 'https://github.com/imabd645/EZ-language/releases',
  github_url: 'https://github.com/imabd645/EZ-language',
  website_url: 'https://ez-lang.site/',
  author_url: 'https://ez-lang.site/creator.html',
  packages_url: 'https://packages.ez-lang.site/',
  default_section: 'overview',
  nav_links: [
    { label: 'Docs', href: '#overview', action: 'switchSection', target: 'overview', active: true },
    { label: 'Classes', href: '#builtin-classes', action: 'selectClassTab', target: 'file' },
    { label: 'Builtins', href: '#builtins-math', action: 'switchSection', target: 'builtins-math' },
    { label: 'Standard Lib', href: '#stdlib-sqlite', action: 'switchSection', target: 'stdlib-sqlite' },
    { label: 'Website', href: 'https://ez-lang.site/' },
    { label: 'Packages', href: 'https://packages.ez-lang.site/' },
  ],
  header_pills: [
    { label: 'GitHub', href: 'https://github.com/imabd645/EZ-language', title: 'GitHub Repository' },
    { label: 'Releases', href: 'https://github.com/imabd645/EZ-language/releases', title: 'Download Releases', accent: true },
  ],
};
fs.writeFileSync(path.join(root, 'content/site.json'), JSON.stringify(site, null, 2) + '\n');

// ---------------------------------------------------------------------------
// 8. Build template from index.html
// ---------------------------------------------------------------------------
let tpl = html;

// --- head ---
const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => escHtml(s).replace(/"/g, '&quot;');
tpl = tpl
  .replace(/<title>[\s\S]*?<\/title>/, '<title>{{title}}</title>')
  .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="{{description_attr}}">`)
  .replace(/<meta name="author" content="[^"]*">/, '<meta name="author" content="{{author_attr}}">')
  .replace(/<meta name="keywords" content="[^"]*">/, '<meta name="keywords" content="{{keywords_attr}}">')
  .replace(/<meta name="theme-color" content="[^"]*">/, '<meta name="theme-color" content="{{theme_color_attr}}">')
  .replace(/<link rel="canonical" href="[^"]*">/, '<link rel="canonical" href="{{canonical_url_attr}}">')
  .replace(/<meta property="og:site_name" content="[^"]*">/, '<meta property="og:site_name" content="{{site_name_attr}}">')
  .replace(/<meta property="og:title" content="[^"]*">/, '<meta property="og:title" content="{{title_attr}}">')
  .replace(/<meta property="og:description" content="[^"]*">/, '<meta property="og:description" content="{{og_description_attr}}">')
  .replace(/<meta property="og:url" content="[^"]*">/, '<meta property="og:url" content="{{canonical_url_attr}}">')
  .replace(/<meta property="og:locale" content="[^"]*">/, '<meta property="og:locale" content="{{og_locale_attr}}">')
  .replace(/<meta name="twitter:title" content="[^"]*">/, '<meta name="twitter:title" content="{{twitter_title_attr}}">')
  .replace(/<meta name="twitter:description" content="[^"]*">/, '<meta name="twitter:description" content="{{twitter_description_attr}}">')
  .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, '<script type="application/ld+json">{{jsonld}}</script>');

// --- header logo + nav + pills ---
tpl = tpl
  .replace(
    /<div class="logo" onclick="switchSection\('overview'\)">\s*<div class="mark">EZ<\/div>\s*<span>EZ-Language<\/span>\s*<a href="[^"]*" target="_blank" rel="noopener noreferrer" class="version-tag" onclick="event.stopPropagation\(\)" title="View Releases">v5\.5\.1<\/a>\s*<\/div>/,
    `<div class="logo" onclick="switchSection('{{default_section}}')">
        <div class="mark">{{logo_mark}}</div>
        <span>{{logo_text}}</span>
        <a href="{{version_url_attr}}" target="_blank" rel="noopener noreferrer" class="version-tag" onclick="event.stopPropagation()" title="View Releases">{{version}}</a>
      </div>`
  )
  .replace(/<nav class="nav-links">[\s\S]*?<\/nav>/, '<nav class="nav-links">\n{{NAV_LINKS}}\n      </nav>');

// pills inside nav-actions (keep the search/theme buttons)
const pillsRe = /(<div class="nav-actions">\s*)[\s\S]*?(\s*<button class="search-btn")/;
if (!pillsRe.test(tpl)) throw new Error('nav-actions block not found');
tpl = tpl.replace(pillsRe, '$1{{NAV_PILLS}}$2');

// --- sidebar ---
const sStart = tpl.indexOf('<aside class="sidebar">');
const sEnd = tpl.indexOf('</aside>', sStart);
tpl = tpl.slice(0, sStart) + '<aside class="sidebar">\n{{SIDEBAR}}\n    ' + tpl.slice(sEnd);

// --- main sections ---
const mainStart = tpl.indexOf('<main class="content">');
const mainEnd = tpl.indexOf('</main>', mainStart);
const mainOpenEnd = tpl.indexOf('\n', mainStart);
tpl = tpl.slice(0, mainOpenEnd) + '\n{{SECTIONS}}\n    ' + tpl.slice(mainEnd);

// --- toc ---
const tocStart = tpl.indexOf('<ul class="toc-list" id="tocList">');
const tocEnd = tpl.indexOf('</ul>', tocStart);
const tocOpenEnd = tpl.indexOf('\n', tocStart);
tpl = tpl.slice(0, tocOpenEnd) + '\n{{TOC}}\n      ' + tpl.slice(tocEnd);

// --- search items ---
const srStart = tpl.indexOf('<div class="search-results" id="searchResults">');
const srClose = tpl.indexOf('\n      </div>\n    </div>\n  </div>\n\n  <script>', srStart);
if (srStart < 0 || srClose < 0) throw new Error('search results block not found');
const srOpenEnd = tpl.indexOf('\n', srStart);
tpl = tpl.slice(0, srOpenEnd) + '\n{{SEARCH_ITEMS}}\n      ' + tpl.slice(srClose + 1);

// --- class tab list in JS ---
tpl = tpl.replace(
  /const classNames = \[[^\]]*\];/,
  'const classNames = {{class_tabs}};'
);

fs.mkdirSync(path.join(root, 'src'), { recursive: true });
fs.writeFileSync(path.join(root, 'src/template.html'), tpl);
console.log('template written:', tpl.length, 'bytes');
console.log('class tabs:', classItems.map(i => i.target).join(', '));
// sanity: no leftover raw region content
if (tpl.includes('class="search-item"')) throw new Error('search items still present in template');
if (tpl.includes('class="sidebar-accordion')) throw new Error('sidebar still present in template');
if (tpl.includes('class="doc-section')) throw new Error('sections still present in template');
console.log('OK');
