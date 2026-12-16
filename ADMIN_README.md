# EZ Docs — Admin Panel Setup

The docs site is generated from `content/` by `src/build.mjs`. The admin panel at
`/admin/` (Sveltia CMS) edits files in `content/` through the GitHub API. Every save
is a commit on `main`, which triggers the **Build & Deploy Docs** GitHub Action.

```
content/site.json          → site settings, SEO, header links
content/categories.json    → left sidebar accordion groups (+ class tabs)
content/sections/*.json    → one file per docs section (metadata + body)
src/template.html          → page shell (CSS, JS, header, modals)
src/build.mjs              → generates index.html
```

Locally: `npm install` once, then `npm run build` to regenerate `index.html`.

---

## One-time setup

### 1. Deploy the GitHub OAuth worker

GitHub Pages is static, so the OAuth token exchange needs a tiny worker.

1. Clone and deploy the official Sveltia authenticator to Cloudflare Workers:

   ```bash
   git clone https://github.com/sveltia/sveltia-cms-auth
   cd sveltia-cms-auth
   npm install
   npx wrangler deploy
   ```

   (Or use the **Deploy to Cloudflare Workers** button in that repo's README.)

2. Note the worker URL, e.g. `https://sveltia-cms-auth.yourname.workers.dev`.

### 2. Create the GitHub App

1. Go to GitHub → **Settings → Developer settings → GitHub Apps → New GitHub App**.
2. Fill in:
   - **Homepage URL**: `https://docs.ez-lang.site/`
   - **Callback URL**: `https://<YOUR_WORKER_URL>/callback`
   - Uncheck **Webhook → Active**
   - **Repository permissions**:
     - Contents: **Read and write**
     - Pull requests: **Read and write**
     - Metadata: **Read-only**
3. Create the app, generate a **client secret**, and copy the **Client ID**.
4. Install the app on the `imabd645/ez-docs` repository.

### 3. Configure the worker

In Cloudflare dashboard → your worker → **Settings → Variables and Secrets**:

| Variable | Value |
|---|---|
| `GITHUB_CLIENT_ID` | GitHub App Client ID |
| `GITHUB_CLIENT_SECRET` | GitHub App Client Secret (secret) |
| `ALLOWED_DOMAINS` | `docs.ez-lang.site` |

### 4. Point the CMS at the worker

Edit `admin/config.yml` and replace the `base_url` placeholder:

```yaml
backend:
  name: github
  repo: imabd645/ez-docs
  branch: main
  base_url: https://<YOUR_WORKER_URL>
```

Commit and push.

### 5. Switch GitHub Pages to GitHub Actions

Repo → **Settings → Pages → Build and deployment → Source: GitHub Actions**.

Push to `main` (or run the **Build & Deploy Docs** workflow manually). After it
finishes, open **https://docs.ez-lang.site/admin/** and sign in with GitHub.

---

## Editing in the admin panel

- **Documentation Sections**
  - Edit any section's title, sidebar category, order, Quick Nav position, search
    entry and content.
  - Add a section with **New Section**: give it a unique `id`, choose a category
    id, set `order`, keep format `markdown` (or `html` for full control), and write
    the body.
  - Markdown sections render headings, lists, tables, links and fenced code blocks.
    Fenced code blocks (` ```bash `) are rendered as the site's copyable code boxes.
    Existing sections use `format: html` so their original highlighted markup is
    preserved byte-for-byte.
- **Sidebar Categories** — rename, reorder, add or remove sidebar groups. The
  Built-in Classes category also exposes its class-tab buttons here.
- **Site Settings** — browser title, meta/SEO/social descriptions, version tag,
  header nav links and header action pills.

After saving, wait ~1 minute for the GitHub Action to rebuild and deploy. Changes
are normal Git commits, so every edit can be reviewed or reverted from GitHub.

## Notes

- `scripts/migrate.mjs` is the one-time migration used to extract content from the
  old hand-written `index.html`. It refuses to run if `content/sections` already
  has files. You can delete it once you are comfortable with the setup.
- Images uploaded in the CMS go to `content/uploads/` and are published under
  `/content/uploads/`.
- Adding a brand-new sidebar category: create it in **Sidebar Categories** first,
  save, then use its `id` in the section's **Sidebar Category ID** field.
