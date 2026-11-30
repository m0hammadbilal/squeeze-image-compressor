<div align="center">

<img src="public/logo-ui.webp" alt="Squeeze logo" width="220">

# Squeeze: Free Online Image Compressor & Resizer

**Batch compress, resize and convert images to WebP, AVIF, MozJPEG, PNG and JPEG XL. Privately, in your browser.**

[![Live demo](https://img.shields.io/badge/Live%20demo-squeeze--image--compressor.vercel.app-000000?style=for-the-badge&logo=vercel&logoColor=white)](https://squeeze-image-compressor.vercel.app)
[![Deployed on Vercel](https://img.shields.io/badge/Deployed%20on-Vercel-000000?style=flat-square&logo=vercel)](https://squeeze-image-compressor.vercel.app)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white)
![WebAssembly](https://img.shields.io/badge/WebAssembly-654FF0?style=flat-square&logo=webassembly&logoColor=white)
![No uploads](https://img.shields.io/badge/Privacy-no%20uploads-2ea44f?style=flat-square)

### [Open Squeeze](https://squeeze-image-compressor.vercel.app)

</div>

---

## Why Squeeze

- **Private by design.** Images are decoded, resized and encoded locally with WebAssembly codecs. Nothing is uploaded.
- **Batch and ZIP.** Drop a whole folder, process it with parallel workers and download one ZIP.
- **Modern formats.** WebP, AVIF, MozJPEG, OxiPNG, JPEG XL and QOI, with Lanczos3 resizing.
- **See the result before you export.** A/B compare the original with the compressed output, and set a target file size.
- **Built for web performance.** The default preset, Website WebP at 2000 px, is tuned for WordPress and fast pages.
- **No account, no limits on usage.** Free to use.

## Try it

Open **[https://squeeze-image-compressor.vercel.app](https://squeeze-image-compressor.vercel.app)**, drop some images (or press *Try a sample*), choose a preset and download.

## Tech stack

TypeScript, Vite, Web Workers, OffscreenCanvas, [jSquash](https://github.com/jamsinclair/jSquash) WASM codecs, zip.js, optional Node and SQLite (or Cloudflare Workers and D1) for aggregate usage analytics, Playwright browser tests.

## Hosting

The public demo is the static client deployed on [Vercel](https://squeeze-image-compressor.vercel.app), with aggregate analytics switched off. The Node/SQLite and Cloudflare Workers/D1 server targets described below are for self-hosting with analytics.

## Author

Built by [Mohammad Bilal](https://github.com/m0hammadbilal). Issues and ideas are welcome.

---

# Documentation

Squeeze resizes and compresses images inside the browser. Single images, batches, and ZIP exports are available without an account. The server receives aggregate usage events. Client image files and paths stay on the device.

## Run locally

Use Node.js 24 or newer and npm. From this directory:

```sh
npm ci
npm run dev
```

Open `http://localhost:4173`. The local SQLite database and migration table are created on first start. To change ports, storage, or admin settings, copy `.env.example` to `.env`. Use the configured origin exactly in the browser so same-origin analytics checks agree.

```sh
npm run check
npm test
npm run build
npm run test:browser
```

Browser tests default to installed Chrome. Set `BROWSER_CHANNEL=msedge` for Edge or install Chrome for Testing. The suite creates an isolated SQLite database, exercises the real browser worker and download files, including single-image and batch ZIP workflows. The 50-file test runs two actual codec workers.

## Private analytics access

The compression tool has no account system. The analytics dashboard is optional and both `/admin` and `/api/admin/analytics` are closed to public requests.

For operator access, set `ADMIN_ACCESS_TOKEN` to a random base64url secret in the server or Worker environment. Generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. A private reverse proxy can inject `X-Squeeze-Admin-Token` on requests to those two paths. Keep the proxy behind your existing access controls, strip incoming copies of the header, and keep the secret out of browser bundles and logs. The dashboard and API respond with HTTP 404 until the token is configured and supplied.

## Deploy

### Node and SQLite

Run `npm ci`, `npm run build`, then run `npm start` behind a TLS reverse proxy. Set `NODE_ENV=production` and `PUBLIC_ORIGIN` in the service environment. Set `BIND_HOST=0.0.0.0` inside a container. The Dockerfile is an alternative build. Persist `/app/data` on a writable volume for the non-root Node container user. Run one application replica per SQLite volume. Place ingress rate limits on `/api/event` for public installations. Set a retention period with `ANALYTICS_RETENTION_DAYS` (default 180, allowed range 30–730).

For a consistent online backup, use the SQLite CLI command `.backup backup.sqlite` on the running database, or `VACUUM INTO` a new backup file. Save backups encrypted and off-host. During restore, stop Squeeze, archive the existing database and any WAL/SHM sidecars, restore a consistent backup into the volume, and restart.

### Cloudflare Workers and D1

`npm run build:sites` creates the Workers entry point and browser assets. `wrangler.json` lists the required `DB` and `ASSETS` bindings, ensures the worker checks access before serving HTML, and references `migrations/`. Set a real D1 database ID for a direct Wrangler deployment. Locally, run `npx wrangler d1 migrations apply DB --local` and `npx wrangler dev` after the build. For a direct Wrangler deployment, use `npx wrangler d1 migrations apply DB --remote` before publishing. OpenAI Sites can apply the packaged migrations with its `DB` binding. Use D1 Time Travel or `wrangler d1 export` for managed backups and verify restore against a separate database before replacing a live binding.

Production metadata uses `PUBLIC_ORIGIN` on Node and the configured or observed HTTPS origin on Workers. Confirm that the deployed homepage, robots file, and sitemap are anonymously reachable before submitting the sitemap. Local HTTP is deliberately marked noindex. The Worker supports `INDEXABLE=false` for nonpublic deployments. Admin and API routes carry noindex headers.

## How processing works

- **Website WebP · 2000 px** uses lossy quality 75, effort 4, Lanczos3, oriented axes, locked ratio, and no upscale. A 3000 × 2000 source produces 2000 × 1333, a 2400 × 3600 source produces 2000 × 3000, and a 1200 × 800 source stays 1200 × 800.
- **Fit** preserves the whole image within the box. **Crop** centers an exact-ratio crop and shows the processed result. If the source is too small and upscale is disabled, the same aspect ratio is exported at smaller dimensions. Unlocking a bounding box allows independent width and height.
- WebP, AVIF, MozJPEG, OxiPNG, JPEG XL, QOI, and Lanczos3 load self-hosted WASM. Browser JPEG and PNG use OffscreenCanvas. Original passthrough preserves bytes. The decoded preview displays the actual output. Work in A/B mode by setting a reference with **Set A**, then changing the current settings.
- Animated GIF, APNG, WebP, and AVIF sequences are checked for animation markers. Choose Original to retain animation or explicitly enable first-frame export. Browser support governs additional source containers such as HEIC and TIFF. No experimental WebP v2 codec is exposed.
- The target-size search is capped at seven attempts after the initial encode, with the selected resize and minimum quality held as limits. A missed target is marked in the preview. Transparent RGB preservation applies to still PNG/WebP sources where processing retains those samples. JPEG always composites onto the selected background.
- Two workers run by default. Low Memory mode limits new encodes to one worker after any active jobs finish. Source and output limits are 120 MB per file, 42 MP, and 16,000 px to constrain per-job allocations. Waiting files are held as browser File objects, and only active jobs decode pixels. ZIP preparation retains completed encoded Blobs in memory. The application uses local browser storage for presets and export settings.

## Traffic definitions

Page views are valid opening-page telemetry events. Visitors use a random browser ID. Sessions rotate after 30 minutes of inactivity and are counted when they include a page view. The dashboard uses UTC date ranges. Referrers retain only external hostnames. Device class is derived from the user-agent header without retaining the header.

Single compressions count single-file exports. Completed batches count ZIP export actions with at least one successful item, including partial batches. Images processed counts exported images, including responsive variants, and downloads counts dispatched browser downloads. Net bytes saved compares each output to its own original, including negative savings. Preview encodes do not enter those counts. A client cannot detect whether the web browser later writes or discards a download. Client event IDs deduplicate retries. Client telemetry honors GPC and DNT. Image contents, filenames, raw user agents, query strings, and IP addresses are outside the analytics event schema. Client events are suitable for product usage estimates, not billing or security auditing.

## Assets and upstream licenses

The approved Squeeze logo is included as a transparent PNG with lossless WebP and PNG presentation derivatives. No vector original was supplied. The opening screen uses the supplied pink image-stack artwork as an optimized transparent WebP. The desert architecture sample is original generated art included as a local JPEG. Jost is self-hosted as variable WOFF2 subsets under the SIL Open Font License. Third-party notices are in `licenses/`.
