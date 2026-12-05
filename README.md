# StegGuard site

Static marketing and docs site for [StegGuard](https://github.com/stegguard/stegguard), built with Astro and hand-written CSS (v2 theme: dark first, Geist type, one signal orange for findings). The landing page (`/`), an in-browser scanner (`/scan`), a demo (`/demo`), a blog (`/blog`) and a short CLI reference (`/docs`).

## Requirements

Node 22.23.4 (pinned in `.nvmrc`):

```sh
nvm use
```

## Commands

```sh
npm install     # install dependencies
npm run dev     # dev server at http://localhost:4321
npm run build   # static build to ./dist
npm run preview # serve the built site locally
npm test        # node:test suites for src/lib
```

## Structure

```text
src/layouts/Layout.astro          head/meta tags, theme toggle, top bar, footer, copy buttons
src/pages/index.astro             landing page (hero specimen, sandbox, formats, integrations)
src/pages/scan.astro              in-browser text scanner powered by Pyodide
src/pages/demo.astro              demo: walkthrough of one sample plus the full report
src/pages/blog.astro              blog: single-page article with an on-page TOC
src/pages/docs.astro              CLI reference, limits, platform support
src/pages/404.astro               custom 404 page
src/pages/sitemap.xml.ts          static XML sitemap endpoint
src/components/CodeBlock.astro    dark code panel with header strip and copy button
src/components/FormatStrip.astro  scrolling strip of scannable file formats
src/components/Integrations.astro tabbed CI and workflow integration snippets
src/components/LiveScan.astro     browser text scanner form and worker lifecycle
src/components/Sandbox.astro      interactive client-side hidden-character checker
src/components/Specimen.astro     revealable hidden-character specimen figure
src/lib/install.ts                PyPI URL, release version, and pip install helper
src/lib/markdown.ts               markdown table / code-block parser for docs content
src/lib/reveal.ts                 splits text into visible text and hidden-character runs
src/lib/highlight.ts              minimal shell highlighter for code panels
src/lib/words.ts                  count-word and capitalization helpers for copy
scripts/build_browser_scan.py     stages Pyodide runtime and detector archive into public/scan-runtime
scripts/build_demo.py             regenerates public/demo/report.html and src/data/demo.json
scripts/build_blog.py             regenerates src/data/blog.json (every output block on /blog)
src/styles/global.css             theme tokens (dark default + light) and component styles
public/scan-worker.js             Web Worker running StegGuard analyze_text in Pyodide
public/robots.txt                 crawler directives and sitemap URL
public/                           static assets (favicons, images, demo report, staged scan runtime)
astro.config.mjs                  Astro config; `site` comes from SITE_URL
.github/workflows/                CI tests/build and GitHub Pages deploy
```

## Docs content

The Resource limits and Platform support tables (and the limits example command) on `/docs` are parsed at build time from `../stegguard/docs/resource-limits.md` and `platform-support.md` (or `../stegguard-oss/docs`, which CI uses). Edit those files, not the page. The build fails with a clear error if they are missing, so set `STEGGUARD_DOCS_DIR` to the docs directory for a standalone checkout.

## Demo and blog output

`/demo` shows a real StegGuard run over the files in [stegguard/samples](https://github.com/stegguard/samples). `/blog` shows real output for sample files the script writes itself. The generated files (`public/demo/report.html`, `src/data/demo.json`, `src/data/blog.json`) are committed, so the deploy needs neither the samples nor Python.

Regenerate the demo with StegGuard 0.7.0. The blog preserves a historical 0.5.0 walkthrough and uses its own pinned CLI.

```sh
git clone https://github.com/stegguard/samples ../../stegno_samples   # first time only
uv run --no-project --with stegguard==0.7.0 python scripts/build_demo.py --stegguard stegguard
uv run --no-project --with stegguard==0.5.0 python scripts/build_blog.py
npm test
```

- `--stegguard` takes the CLI itself (a name on PATH or a path), or a uv project directory, which runs through `uv run`. Without it, `build_demo.py` runs `../stegguard` (falling back to `../stegguard-oss`). `--samples` points `build_demo.py` at another samples checkout.
- `build_blog.py` resets the post date (`generated` in `blog.json`) to the day of the run. Set it back to the publish date before committing, unless the post should show a new date.
- After regenerating, read the blog's prose around anything that changed. The output blocks update on their own, but the sentences about them don't.
- Both scripts run on Windows as well as POSIX systems, and always write forward-slash paths and LF line endings. Report element ids hash the file paths, so a Windows run gives different ids from a POSIX one, but the same ids on every rerun.

## Deploy (GitHub Pages + custom domain)

`.github/workflows/deploy.yml` builds on every push to `main` and publishes `dist/` to GitHub Pages. It checks out `stegguard/stegguard` next to this repo as `stegguard-oss/` so the docs tables can be built.

One-time setup in the site repo:

1. **Settings → Pages → Source:** GitHub Actions.
2. **Settings → Secrets and variables → Actions → Variables:** optionally add `SITE_URL` to override the default `https://stegguard.com`. It drives canonical and Open Graph URLs.
3. **Settings → Pages → Custom domain:** enter `stegguard.com`, then tick *Enforce HTTPS* once the certificate is issued.
4. **DNS** (at your registrar, or in Vercel if Vercel manages the domain's DNS):
   - apex `@`: `A` records `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - `www`: `CNAME` to `stegguard.github.io.`

If `stegguard/stegguard` is private, add a read-only token as the `OSS_REPO_TOKEN` secret and uncomment the `token:` line in the workflow.

## Before launch

- The install command and advertised version come from `src/lib/install.ts`. Bump `RELEASE` there (and its test) when a new version is published to [PyPI](https://pypi.org/project/stegguard/).

## Browser text scan

The scanner at `/scan/` loads a same-origin Python WebAssembly runtime on demand and calls
StegGuard’s `analyze_text` in a dedicated worker. The scan accepts up to 32 KiB
of UTF-8 text and limits the detector to 100 findings. Editing the input cancels
the worker. Only static assets are requested.

The build stages the locked Pyodide runtime and the website-owned Python
source archive `vendor/stegguard-browser.zip`. The snapshot comes from
StegGuard `v0.7.0` (`6edc0a2ac30d1ec346b9ffbbbe0f1a2cafb3a878`) and includes
the Apache license and project notice. The browser scanner builds independently
of the upstream checkout. The docs page still uses the checkout described above.
