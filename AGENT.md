# Agent Guide — Updating EZ Docs by Direct Commit

This repo is a content-driven docs site. `index.html` is **generated** — never edit
it by hand. Edit files in `content/`, run the build, then commit and push to `main`.
The **Build & Deploy Docs** GitHub Action rebuilds and publishes to Pages.

## Files you may edit

| Path | Purpose |
|---|---|
| `content/sections/<id>.json` | One docs section: metadata + body. |
| `content/categories.json` | Left sidebar accordion groups (`categories[]`). |
| `content/site.json` | SEO/meta, version tag, header nav links and pills. |
| `src/template.html` | Page shell (CSS/JS). Only for layout/feature changes, not content. |

Do **not** edit `index.html`, `scripts/migrate.mjs`, or `admin/` unless asked.

## Workflow

```bash
# 1. Inspect what exists
node scripts/doc-edit.mjs list
node scripts/doc-edit.mjs get overview

# 2. Edit / add / remove a section (helper validates + rebuilds automatically)
node scripts/doc-edit.mjs update installation --title "Installation & PATH Setup" --body-file draft.md
node scripts/doc-edit.mjs create my-new-topic --title "My New Topic" --category primitives-syntax --order 14 --format markdown --body-file draft.md
node scripts/doc-edit.mjs delete my-new-topic

# 3. Commit and push (triggers build + deploy)
git add content index.html
git commit -m "docs: describe change"
git push origin main
```

You can also edit the JSON files directly, then run `npm run build` — the build
fails with a clear error on duplicate ids, unknown categories, or bad config.
The helper (`scripts/doc-edit.mjs`) is recommended because it validates first
and rolls back on build failure.

## Section JSON schema

```json
{
  "id": "my-new-topic",
  "title": "My New Topic",
  "category": "primitives-syntax",
  "order": 14,
  "sidebar": true,
  "toc_title": "My New Topic",
  "toc_order": null,
  "search_title": "My New Topic — overview",
  "search_desc": "Short description shown in search results",
  "search_order": null,
  "format": "markdown",
  "body": "## My New Topic\n\nText with **bold** and `code`.\n\n```bash\nez run app.ez\n```"
}
```

- `id` — lowercase letters/digits/dashes, unique. Used in the URL hash (`#my-new-topic`).
- `title` — label shown in the left sidebar.
- `category` — must match an `id` in `content/categories.json`. Required unless `sidebar` is `false`.
- `order` — position inside its category (1-based).
- `sidebar` — `false` hides it from the left sidebar (still reachable by hash).
- `toc_title` — if non-empty, appears in the right-hand Quick Navigation, numbered by sorted `toc_order`.
- `search_title` / `search_desc` — if `search_title` is non-empty, the section appears in the Ctrl+K search modal.
- `format`:
  - `"markdown"` — write Markdown. Headings, lists, tables, links and fenced code blocks
    (` ```bash `) render; fenced blocks become the site's copyable `.code-box` styling.
    Use this for all new sections.
  - `"html"` — raw HTML, used by the existing 59 sections so their highlighted
    `code-box` markup is preserved. Avoid changing existing sections to `markdown`
    unless you are also rewriting their body.
- `toc_action` / `toc_tab` — only used by `builtin-classes` (`classTab`, `file`);
  omit for normal sections.

## Adding a sidebar category

Edit `content/categories.json`:

```json
{ "id": "my-category", "title": "11. My Category", "order": 11 }
```

Then create/move sections with `"category": "my-category"`. The title is displayed
verbatim as the accordion header (the `11.` prefix is manual). The special
`builtin-classes` category also has `accordion_id` and an `items[]` list of class
tabs — leave it intact unless intentionally changing class tabs.

## Content style

- Match existing docs tone: concise, example-driven, technical.
- Put the main section heading inside `body` (`## Heading` in Markdown; existing
  HTML sections use `<h2 class="section-title">…</h2>` or `<h1>`).
- Use fenced code blocks with a language hint (e.g. ` ```ez ` or ` ```bash `).
- Existing sections are `format: "html"` with custom classes (`op-rail`, `code-box`,
  `code-header`, `builtin-entry-card`, tables, callouts). When editing an HTML
  section, keep that markup structure and only change the text/code inside it.
- Escape HTML in HTML bodies (`&lt;`, `&amp;`) inside `<code>` blocks.

## Verifying

```bash
npm run build        # prints: Built index.html: N sections, ...
git status           # confirm only intended files changed
```

If `npm run build` fails, fix the reported issue before committing. Never commit a
failing build.

## Deploy

Pushing to `main` runs `.github/workflows/deploy.yml`, which runs `npm ci`,
`npm run build`, and deploys `index.html`, `admin/`, `CNAME`, `robots.txt`,
`sitemap.xml`, `og-image.png` and `content/uploads/` to GitHub Pages. Wait for the
Action to finish before reporting the change as live.
