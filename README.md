# radamic.com

[![deploy](https://github.com/radamic/radamic.github.io/actions/workflows/deploy.yml/badge.svg)](https://github.com/radamic/radamic.github.io/actions/workflows/deploy.yml)
[![site](https://img.shields.io/badge/site-radamic.com-be6069)](https://radamic.com)
[![built with astro](https://img.shields.io/badge/built%20with-astro%207-191c23)](https://astro.build)

Public marketing site for **radamic** - an offensive security outfit delivering
red team operations, adversary emulation, exploit development, and security
research.

The site is a single, statically-rendered landing page. It ships **no client-side
JavaScript, no trackers, and no analytics** by design; that posture is a
deliberate part of the brand and must be preserved in any change (see
[Security & privacy posture](#security--privacy-posture)).

- **Production:** <https://radamic.com>
- **Hosting:** GitHub Pages (static)
- **Owner:** radamic - `contact@radamic.com`
- **Built & maintained by:** prodrom3
- **Status:** production

---

## Table of contents

- [Tech stack](#tech-stack)
- [Prerequisites](#prerequisites)
- [Quick start](#quick-start)
- [Available scripts](#available-scripts)
- [Project structure](#project-structure)
- [Editing content](#editing-content)
- [Build & deployment](#build--deployment)
- [Security & privacy posture](#security--privacy-posture)
- [Coding conventions](#coding-conventions)
- [Quality gates](#quality-gates)
- [Browser support](#browser-support)
- [Contributing](#contributing)
- [License](#license)

---

## Tech stack

| Concern       | Choice                                              |
| ------------- | --------------------------------------------------- |
| Framework     | [Astro 7](https://astro.build) (static output)      |
| Styling       | [Tailwind CSS v4](https://tailwindcss.com) via Vite |
| Language      | TypeScript (strict), Astro components               |
| Typography    | JetBrains Mono                                      |
| Hosting / CI  | GitHub Pages + GitHub Actions                       |
| Runtime (dev) | Node.js `>= 22.23.4`                                |

## Prerequisites

- **Node.js `>= 22.23.4`** (see `engines` in `package.json`). Use a version
  manager such as `nvm`, `fnm`, or `mise` to pin it.
- **npm** (ships with Node). The repo commits `package-lock.json`; use `npm ci`
  for reproducible installs.

## Quick start

```bash
git clone git@github.com:radamic/radamic.github.io.git
cd radamic.github.io
npm ci                # reproducible install from the lockfile
npm run dev           # http://localhost:4321
```

## Available scripts

| Script            | Description                                       |
| ----------------- | ------------------------------------------------- |
| `npm run dev`     | Start the dev server at `localhost:4321`          |
| `npm run build`   | Type-check, build to `./dist`, check the output   |
| `npm test`        | Fixture tests of the output check                 |
| `npm run preview` | Serve the production build locally                |
| `npm run astro`   | Run the Astro CLI directly                        |

## Project structure

```text
.github/workflows/deploy.yml   CI: build + deploy to GitHub Pages on push to main
astro.config.mjs               site URL, sitemap + Tailwind (Vite) plugin
public/                        copied verbatim to the site root
  CNAME                        custom-domain pin (radamic.com)
  robots.txt, og.png           SEO + social share assets
  .well-known/security.txt     RFC 9116 security contact
  favicon.svg, favicon.ico
scripts/check-dist.mjs         build gate: no placeholder, no script, nothing loaded off-site, security.txt valid
scripts/check-dist.test.mjs    fixture tests of that gate (`npm test`)
src/
  layouts/Layout.astro         page shell: head, meta/OG tags, JSON-LD, fonts
  components/                  hero, about, capabilities, work, trust, contact, header, footer, holding
  pages/index.astro            single-page composition, or the holding page
  site.ts                      the holding page switch
  styles/global.css            Tailwind v4 entry + theme tokens
tsconfig.json                  extends astro/tsconfigs/strict, registers the .astro content mapper
```

## Editing content

The page is composed from section components in `src/components/` and assembled
in `src/pages/index.astro`. Most copy lives in the component that
renders it:

- **Hero headline / positioning** - `src/components/Hero.astro`
- **About / company facts** - `src/components/About.astro`
- **Capabilities** - the `capabilities` array at the top of `src/components/Capabilities.astro`
- **Selected work** - the `work` array at the top of `src/components/Work.astro`
- **Contact details / PGP / scope** - `src/components/Contact.astro`
- **Global `<title>` and meta description** - the `Layout.astro` prop defaults

Theme colors, fonts, and the terminal aesthetic are centralized as CSS custom
properties in `src/styles/global.css` (`@theme` block). Change tokens there
rather than hard-coding colors in components.

**Holding page:** `src/site.ts` holds one switch, `HOLDING`. While it is `true`
the site shows a single "under construction" page (`src/components/Holding.astro`)
in the same shell, type and colours, with the contact address and the link to
`security.txt`. Set it to `false` to show the full site again. The sections stay
in the repo and are still type-checked while the holding page is up, and the
404 page, `security.txt`, `robots.txt` and the sitemap are served either way.

## Build & deployment

Deployment is automated. Any push to `main` triggers
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), which:

1. Checks out the repo and installs with `npm ci` (Node 22).
2. Runs `npm test`, then `npm run build` to produce `./dist`. The build ends with
   `scripts/check-dist.mjs`, which fails it when the output is not fit to publish:
   an unfilled `[ complete ... ]` field in any text file; a script element other
   than a JSON-LD data block, an inline event handler, a shipped script file or a
   resource (image, stylesheet, font, frame, form target, CSS `url()`) on another
   host; a page or stylesheet that cannot be read as text; a `security.txt` that expires within 60 days or names a key that is not
   one. The script check is a text scan of the built files, not a browser: it
   catches the accident (a component or dependency that adds a script or a web
   font), not markup written to evade it. The CSP meta tag stays the control in
   the visitor's browser.
3. Uploads the artifact and publishes it to GitHub Pages.

A pull request runs steps 1 and 2 only: it is built and checked, never uploaded
or deployed. That is the check to wait for before merging a Dependabot update.

The workflow uses least-privilege permissions: every job gets `contents: read`
only, and `pages: write` plus `id-token: write` are granted to the `deploy` job
alone, so the `build` job, which runs npm dependency code, can neither publish
nor request an identity token; its checkout does not keep the job token
(`persist-credentials: false`). `concurrency` cancels superseded runs.

**Custom domain:** with a workflow deploy, GitHub Pages ignores `public/CNAME`.
The domain is attached in *Settings > Pages > Custom domain* (or
`gh api -X PUT repos/radamic/radamic.github.io/pages -f cname=radamic.com`) and
must stay attached: while the DNS records point at GitHub and no Pages site
claims the name, any GitHub account can claim it and serve its own content on
`radamic.com`. Keep the domain verified for the `radamic` organization
(*Organization settings > Pages > Verified domains*) so that only this
organization can claim it. DNS: apex `A` 185.199.108.153 - 185.199.111.153,
`AAAA` 2606:50c0:8000::153 - 2606:50c0:8003::153, and `www` as a `CNAME` to
`radamic.github.io`.

**Rollback:** revert the offending commit on `main` (or re-run the workflow from
a known-good commit via *Actions > deploy > Run workflow*). Mind the date gate:
a commit whose `security.txt` is by now less than 60 days from its `Expires`
date no longer builds, so a rollback to it needs the date refreshed on top.
There is no separate
staging environment - validate locally with `npm run build && npm run preview`
before merging.

## Security & privacy posture

This is a public site for a security company; the repo is treated accordingly.

- **No third-party runtime scripts, trackers, or analytics.** Preserve this. Any
  PR introducing a tag manager, analytics beacon, or external script should be
  rejected unless there is a signed-off reason.
- **No secrets in the repo.** This is a static marketing site - it must never
  contain credentials, internal tooling, client data, engagement artifacts, or
  API keys. CI requires none.
- **No third-party runtime requests.** The web font is self-hosted via
  `@fontsource-variable/jetbrains-mono` (latin subset only, declared in
  `global.css` and preloaded in `Layout.astro`); there are no external fonts,
  scripts, or CDNs. Do not reintroduce any (it would leak visitor IPs and break
  the no-tracking promise).
- **Content Security Policy:** set by a meta tag in `Layout.astro`:
  `default-src 'none'`, no script, styles and fonts from the site only. It has no
  `'unsafe-inline'`, so do not add `style` attributes or `<style>` blocks; the
  build is configured to emit one external stylesheet and no `data:` assets.
- **Dependencies:** keep the surface minimal. Review `npm audit` on dependency
  bumps; Dependabot opens grouped weekly updates for npm and for the pinned
  GitHub Actions (`.github/dependabot.yml`).
- **Overrides:** `package.json` forces `css-select` 7, `css-what` 8.1 or later
  and `domutils` 4.1 or later. They reach this repo only through `svgo`, which
  Astro installs and this build never runs, and `svgo` 4.1.0 still asks for the
  versions with open advisories. Remove the three overrides once `svgo` asks
  for the patched versions itself (`npm view svgo dependencies`), then check
  that `npm audit` stays clean.
- **Disclosure:** security contact and policy are published at
  `/.well-known/security.txt` (`security@radamic.com`). No PGP key is published
  yet. When the key exists, add it as `public/pgp.txt`, add the `Encryption:`
  line to `security.txt` and the fingerprint next to the contact address in
  `src/components/Contact.astro`, all in one change, and sign `security.txt`.
  Refresh its `Expires` date at least once a year; the build refuses a date that
  is less than 60 days away.

## Coding conventions

- **Components are presentational and static.** Prefer server-rendered Astro with
  zero client JS. If interactivity is ever required, justify it and keep it
  progressively enhanced.
- **Style with theme tokens.** Reference the CSS custom properties defined in
  `global.css` rather than literal hex values in markup.
- **TypeScript strict** is enabled via `astro/tsconfigs/strict`; keep the build
  type-clean. `npm run build` checks types with the TypeScript 7 compiler:
  `astro sync` writes the generated types, then `tsc --noEmit --runExternalCode`
  checks `.ts`, `.mjs` and `.astro` files. The `.astro` files are read through
  `@astrojs/ts-content-mapper`, registered under `contentMappers` in
  `tsconfig.json`; the flag is the compiler's opt-in for running that package.
- **Accessibility is a gate, not a nicety** - semantic landmarks, focus states,
  and WCAG AA contrast (see [Quality gates](#quality-gates)).

## Quality gates

Before merging to `main`, a change should:

- Build clean: `npm run build` (fails on type errors).
- Preview correctly at mobile and desktop widths: `npm run preview`.
- Preserve the zero-JS / no-tracker posture.
- Maintain WCAG 2.1 AA color contrast and keyboard operability.
- Not regress Lighthouse (target: 100 / 100 / 100 / 100 on a static page).

## Browser support

Modern evergreen browsers (last 2 versions of Chrome, Edge, Firefox, Safari) and
mobile Safari/Chrome. No IE11 support.

## Contributing

Internal contributors:

1. Branch from `main` (`feat/...`, `fix/...`, `content/...`).
2. Make the change; run `npm run build` locally.
3. Open a PR with a short description and before/after context for visual changes.
4. Merging to `main` deploys to production - review accordingly.

## License

The site **code** in this repository is available under the terms in
[`LICENSE.txt`](LICENSE.txt) (Creative Commons Attribution 3.0). The **radamic**
name, wordmark, brand assets, and site copy are proprietary and are **not**
covered by that license.
