---
name: brand-kit
description: Constructive logo, mark, lockup, favicon, app icon, and CSS-mask SVG generation from constructive-io/brand-kit. Use whenever adding, updating, sizing, or exporting Constructive brand assets in any repository.
---

# Constructive Brand Kit

For Constructive API work, follow the [endpoint discovery, storage, and CORS rules](../constructive-api-access/SKILL.md#endpoint-discovery-and-storage).

`constructive-io/brand-kit` is the single source of truth for all Constructive logos, cube marks, lockups, favicons, app icons, and CSS-mask silhouettes.

**Never redraw, trace, or hand-edit Constructive logo SVGs.** Always copy from `brand-kit`'s generated exports or generate a custom size via `brand-kit`'s CLI / `@constructive-io/brand-logo`.

## Pre-generated exports

In `constructive-io/brand-kit` (`pnpm generate` writes to `assets/generated/`):

| Asset | Path in `brand-kit` | Dimensions | Use |
| --- | --- | --- | --- |
| Mark (light / dark / brand) | `assets/generated/svg/lockups/constructive-mark-{light,dark,brand}.svg` | `612×965` | Standalone C mark |
| Horizontal lockup | `assets/generated/svg/lockups/constructive-horiz-{light,dark,brand}.svg` | `2441×648` | Headers, navbars, docs |
| Vertical lockup | `assets/generated/svg/lockups/constructive-vertical-{light,dark,brand}.svg` | `1195×1239` | Cards, splash screens |
| Favicon | `assets/generated/svg/icons/favicon-48.svg` | `48×48` | Browser tab icon (`favicon.svg`, `icon.svg`) |
| App icon (full-bleed) | `assets/generated/svg/icons/app-icon-1024.svg` | `1024×1024` | Desktop/mobile app icon source |
| App icon (macOS tile) | `assets/generated/svg/icons/app-icon-tile-1024.svg` | `1024×1024` | Rounded tile (`824×824 rx=185`) |
| CSS-mask silhouette | `assets/generated/svg/icons/mark-mask-612x965.svg` | `612×965` | CSS `mask` / `currentColor` icons |
| Outline / wireframe mark | `assets/generated/svg/mark-{outline,wireframe}.svg` | natural viewBox | Technical / line-art mark |

Canonical `assets/official/*.svg` files in `brand-kit` mirror the `lockups/` exports.

## Handmade outline logos: do not overwrite

Some repositories keep a **handmade blueprint/grid outline logo** that is not a `brand-kit` export, e.g. `assets/outline-logo.svg` in `constructive-io/constructive` (shown at the top of every package README). It is intentional artwork, not a stale copy.

- **Never** replace a handmade blueprint/grid outline logo with `brand-kit`'s generated `mark-outline.svg` (or `mark-wireframe.svg`), and never regenerate, re-trace, or "normalize" it.
- The "always copy from `brand-kit`" rule applies to filled marks, lockups, favicons, app icons, and mask silhouettes (e.g. `assets/logo.svg`), not to these outline logos.
- If an outline logo genuinely needs to change, leave it untouched and ask a maintainer first.

## Generating custom sizes or variants

From a checkout of `constructive-io/brand-kit` (after building packages):

```bash
# Lockup at a custom pixel width (height scales proportionally)
node packages/cli/dist/cli.js lockup horizontal --theme dark --width 320 --out logo.svg

# Square favicon or app icon at any size
node packages/cli/dist/cli.js icon favicon --size 48 --theme light --out favicon.svg
node packages/cli/dist/cli.js icon app-icon --size 1024 --out app-icon.svg
node packages/cli/dist/cli.js icon app-icon-tile --size 1024 --out icon.svg

# CSS-mask-safe mark
node packages/cli/dist/cli.js icon mask --width 612 --height 965 --out mark-mask.svg

# Raw mark in any colorway or mode
node packages/cli/dist/cli.js svg mark --mode filled --colorway light --width 612 --height 965 --out mark.svg
```

Programmatic API (`@constructive-io/brand-logo`): `renderMark`, `renderLockup`, `renderFavicon`, `renderAppIcon`, `renderMaskMark`.

## Colorways & rules

- **Light backgrounds** (`#FFFFFF`, `#F3F6FA`): `light` — white top/left faces, `#01A1FF` right face & stroke, `#232323` wordmark.
- **Dark backgrounds** (`#232323`, dark UI): `dark` — `#232323` top/left faces, `#01A1FF` right face & stroke, `#F3F6FA` wordmark.
- **Brand blue backgrounds** (`#01A1FF`): `brand` — `#01A1FF` top/left faces, `#FFFFFF` right face, stroke & wordmark.
- **CSS-mask icons** (e.g. `background-color: currentColor` with `mask: url(...)`): **always** use `mode: 'mask'` / `mark-mask-612x965.svg`. Never use a `filled` mark for CSS masks — opaque white/ink faces turn the mask into a solid blob.
- **Minimum size**: 24px for standard marks; use `favicon-48.svg` (heavier stroke weight) for 16–32px favicons.
- **Clear space**: keep at least one cube edge around the mark; never rotate, skew, mirror, or recolor outside the defined colorways.
