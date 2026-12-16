// Helper CLI for editing docs content files (used by humans and AI agents).
// Every mutating command validates the result with src/build.mjs and rolls
// back if the build fails.
//
//   node scripts/doc-edit.mjs list
//   node scripts/doc-edit.mjs get <id>
//   node scripts/doc-edit.mjs create <id> --title "Title" --category getting-started --order 3 --body-file draft.md
//   node scripts/doc-edit.mjs update <id> --title "New Title" --body-file draft.md
//   node scripts/doc-edit.mjs delete <id>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sectionsDir = path.join(root, 'content/sections');
const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const die = (msg) => { console.error('Error: ' + msg); process.exit(1); };
const sectionPath = (id) => path.join(sectionsDir, id + '.json');
const checkId = (id) => { if (!id || !ID_RE.test(id)) die('Section id must be lowercase letters, numbers and dashes (e.g. my-topic).'); };

function parseFlags(args) {
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith('--')) die(`Unexpected argument "${a}". Flags must look like --name value.`);
    let key = a.slice(2), val;
    const eq = key.indexOf('=');
    if (eq >= 0) { val = key.slice(eq + 1); key = key.slice(0, eq); }
    else {
      val = args[i + 1];
      if (val === undefined || (val.startsWith('--') && !/^--\d/.test(val))) die(`Flag --${key} needs a value.`);
      i++;
    }
    flags[key] = val;
  }
  return flags;
}

function applyFlags(sec, flags) {
  for (const [key, val] of Object.entries(flags)) {
    if (key === 'body-file') {
      sec.body = fs.readFileSync(path.resolve(process.cwd(), val), 'utf8');
    } else if (key === 'body') {
      sec.body = val;
    } else if (key === 'title') {
      sec.title = val;
    } else if (key === 'category') {
      sec.category = val;
    } else if (key === 'order') {
      if (!/^\d+$/.test(val)) die('--order must be a non-negative integer.');
      sec.order = Number(val);
    } else if (key === 'sidebar') {
      if (!['true', 'false'].includes(val)) die('--sidebar must be true or false.');
      sec.sidebar = val === 'true';
    } else if (key === 'toc-title') {
      sec.toc_title = val;
    } else if (key === 'toc-order') {
      sec.toc_order = (val === 'null' || val === '') ? null : Number(val);
      if (sec.toc_order !== null && !Number.isInteger(sec.toc_order)) die('--toc-order must be an integer or null.');
    } else if (key === 'search-title') {
      sec.search_title = val;
    } else if (key === 'search-desc') {
      sec.search_desc = val;
    } else if (key === 'search-order') {
      sec.search_order = (val === 'null' || val === '') ? null : Number(val);
      if (sec.search_order !== null && !Number.isInteger(sec.search_order)) die('--search-order must be an integer or null.');
    } else if (key === 'format') {
      if (!['html', 'markdown'].includes(val)) die('--format must be html or markdown.');
      sec.format = val;
    } else {
      die(`Unknown flag --${key}. Supported: --title --category --order --sidebar --toc-title --toc-order --search-title --search-desc --search-order --format --body --body-file`);
    }
  }
  return sec;
}

// Store fields in a stable order so diffs stay clean.
function orderedSection(sec) {
  const out = {
    id: sec.id,
    title: sec.title,
    category: sec.category ?? '',
    order: sec.order ?? 1,
    sidebar: sec.sidebar !== false,
    toc_title: sec.toc_title ?? '',
    toc_order: sec.toc_order ?? null,
  };
  if (sec.toc_action) { out.toc_action = sec.toc_action; out.toc_tab = sec.toc_tab || ''; }
  out.search_title = sec.search_title ?? '';
  out.search_desc = sec.search_desc ?? '';
  out.search_order = sec.search_order ?? null;
  out.format = sec.format || 'markdown';
  out.body = sec.body ?? '';
  return out;
}

function validateSection(sec) {
  if (!sec.title || !sec.title.trim()) die('Section needs a non-empty "title" (sidebar label).');
  const cats = JSON.parse(fs.readFileSync(path.join(root, 'content/categories.json'), 'utf8')).categories || [];
  const ids = cats.map(c => c.id);
  if (sec.sidebar !== false && !sec.category) die('Section needs "--category <id>". Valid categories: ' + ids.join(', '));
  if (sec.category && !ids.includes(sec.category)) die(`Unknown category "${sec.category}". Valid categories: ${ids.join(', ')}`);
  if (sec.toc_action && !['section', 'classTab'].includes(sec.toc_action)) die('toc_action must be "section" or "classTab".');
  if (!['html', 'markdown'].includes(sec.format)) die('format must be "html" or "markdown".');
}

// Write content + run build; restore previous file state if the build fails.
function writeAndBuild(id, sec) {
  const target = sectionPath(id);
  const hadPrev = fs.existsSync(target);
  const prev = hadPrev ? fs.readFileSync(target, 'utf8') : null;
  fs.writeFileSync(target, JSON.stringify(orderedSection(sec), null, 2) + '\n');
  try {
    execFileSync(process.execPath, [path.join(root, 'src/build.mjs')], { cwd: root, stdio: 'inherit' });
  } catch {
    if (hadPrev) fs.writeFileSync(target, prev); else fs.rmSync(target, { force: true });
    die('Build failed — change rolled back.');
  }
  console.log(`Saved content/sections/${id}.json${hadPrev ? '' : ' (new section)'}`);
}

const [cmd, id, ...rest] = process.argv.slice(2);

if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') {
  console.log(`Usage:
  node scripts/doc-edit.mjs list
  node scripts/doc-edit.mjs get <id>
  node scripts/doc-edit.mjs create <id> --title "<sidebar label>" --category <category-id> --order <n> [--format markdown|html] [--body "<text>" | --body-file <file>] [more flags]
  node scripts/doc-edit.mjs update <id> [flags...]
  node scripts/doc-edit.mjs delete <id>

Flags:
  --title <text>          Sidebar label (required on create)
  --category <id>         Category id from content/categories.json (required if sidebar is true)
  --order <int>           Position within the category (default 1)
  --sidebar <true|false>  Show in the left sidebar (default true)
  --toc-title <text>      Add/update the right-hand Quick Nav entry (empty string removes it)
  --toc-order <int|null>  Position in Quick Nav
  --search-title <text>   Title shown in search results (empty excludes from search)
  --search-desc <text>    Description shown in search results
  --search-order <int|null>
  --format <markdown|html>  markdown (default for new sections) or html (existing sections)
  --body <text>           Section content
  --body-file <path>      Read section content from a file (recommended for long content)

After a successful change, commit and push:
  git add content index.html && git commit -m "docs: ..." && git push origin main`);
  process.exit(0);
}

if (cmd === 'list') {
  const rows = fs.readdirSync(sectionsDir).filter(f => f.endsWith('.json')).map(f => {
    const s = JSON.parse(fs.readFileSync(path.join(sectionsDir, f), 'utf8'));
    return `${String(s.order ?? '').padStart(2)}  ${s.id.padEnd(32)} [${s.category}]  ${s.title}  (${s.format || 'html'})`;
  }).sort();
  console.log(rows.join('\n'));
  process.exit(0);
}

checkId(id);

if (cmd === 'get') {
  const p = sectionPath(id);
  if (!fs.existsSync(p)) die(`Section "${id}" not found.`);
  process.stdout.write(fs.readFileSync(p, 'utf8'));
} else if (cmd === 'create') {
  if (fs.existsSync(sectionPath(id))) die(`Section "${id}" already exists. Use "update" to edit it.`);
  const flags = parseFlags(rest);
  const sec = applyFlags({
    id, title: '', category: '', order: 1, sidebar: true,
    toc_title: '', toc_order: null, search_title: '', search_desc: '', search_order: null,
    format: 'markdown', body: '',
  }, flags);
  validateSection(sec);
  writeAndBuild(id, sec);
} else if (cmd === 'update') {
  const p = sectionPath(id);
  if (!fs.existsSync(p)) die(`Section "${id}" not found. Use "create" to add it.`);
  const sec = JSON.parse(fs.readFileSync(p, 'utf8'));
  applyFlags(sec, parseFlags(rest));
  validateSection(sec);
  writeAndBuild(id, sec);
} else if (cmd === 'delete') {
  const p = sectionPath(id);
  if (!fs.existsSync(p)) die(`Section "${id}" not found.`);
  const prev = fs.readFileSync(p, 'utf8');
  fs.rmSync(p);
  try {
    execFileSync(process.execPath, [path.join(root, 'src/build.mjs')], { cwd: root, stdio: 'inherit' });
  } catch {
    fs.writeFileSync(p, prev);
    die('Build failed — deletion rolled back.');
  }
  console.log(`Deleted content/sections/${id}.json`);
} else {
  die(`Unknown command "${cmd}". Run with --help for usage.`);
}
