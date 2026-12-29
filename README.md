# wima-docs-website-template

Astro integration package for the docs website template.

The package source lives in `src/`.

## Usage

```js
import { defineConfig } from "astro/config";
import { website } from "wima-docs-website-template";

export default defineConfig({
  integrations: [
    website({
      guideRoute: "/guide",
      examplesRoute: "/examples",
      apiRoute: "/api",
      sourceBranch: "main",
      theme: {
        default: "ocean",
        schemes: {
          ocean: {
            colors: {
              background: "#05070a",
              accent: "#7dd3fc"
            }
          },
          forest: {
            colors: {
              background: "#071a12",
              accent: "#86efac"
            }
          }
        }
      },
      guideContentDir: "content/guide",
      examplesContentDir: "examples",
      apiSourceDir: "src",
      apiEntryRoute: (path, reflection, category) => {
        return category
          ? `${category}/${reflection.name}`
          : path;
      },
    }),
  ],
});
```

`apiEntryRoute` is optional. It receives the API entry path, the serialized TypeDoc reflection, and the first `@category` value when present. It must return a deterministic path relative to `apiRoute`. Without a custom resolver, entries use a `kind/name` path such as `function/formatDate`, preserving the TypeDoc reflection name exactly. The final route is nested under `/<version>/api/`.

`sourceBranch` controls the branch used by GitHub source links. It defaults to `main`.

The entire documentation site is generated from each semantic version Git tag
in the host repository (for example, `v0.4.0`). If no semantic tags are
available, the current workspace is generated as `dev`. Each version has a site root
such as `/0.4.0/`, with its guide, examples, and API under that root. A version
selector in the header switches between releases. Builds need the repository's
Git tags available so the integration can read each tagged source snapshot.
Set `minimumVersion` in `website()` options to omit older tags. The cutoff is
inclusive: `minimumVersion: "0.3.0"` generates `0.3.0` and newer versions.
When `HEAD` differs from the latest semantic tag, the site also generates a
`dev` version from the current workspace.

SEO metadata is configured at the website level and can be overridden by Markdown
frontmatter. The integration derives Astro's `site` option from the host
package's `homepage`, enabling absolute canonical and social URLs:

```js
export default defineConfig({
  integrations: [
    website({
      minimumVersion: "0.3.0",
      seo: {
        siteName: "Wima",
        siteDescription: "Wima documentation.",
        locale: "en",
        socialImage: {
          src: "/brand/social-card.png",
          alt: "Wima documentation"
        },
        manifest: "/site.webmanifest",
        twitterHandle: "@wimaengine"
      }
    })
  ]
});
```

Logos, favicons, and Safari mask icons belong to theme schemes so light and
dark themes can provide different assets and mask colors:

```js
website({
  theme: {
    default: "auto",
    schemes: {
      light: {
        logo: { src: "/brand/logo-light.svg", alt: "Wima" },
        favicon: "/brand/icon-light.svg",
        appleTouchIcon: "/brand/apple-touch-icon-light.png",
        maskIcon: "/brand/mask-light.svg",
        maskIconColor: "#ffffff"
      },
      dark: {
        logo: { src: "/brand/logo-dark.svg", alt: "Wima" },
        favicon: "/brand/icon-dark.svg",
        appleTouchIcon: "/brand/apple-touch-icon-dark.png",
        maskIcon: "/brand/mask-dark.svg",
        maskIconColor: "#05070a"
      }
    }
  }
})
```

Guide pages, the site introduction, and package README pages support these
frontmatter fields:

```yaml
title: Installation
description: Install and configure the library in a new project.
ogImage: /images/installation.png
noindex: false
```

API page descriptions are derived from their TypeDoc summaries. Page metadata
takes precedence over the website defaults, while standalone example previews
are marked `noindex`.

The configured icon, logo, and social image paths resolve from the host
project's public asset directory. A typical asset layout is:

```text
public/
├── site.webmanifest
└── brand/
    ├── logo.svg
    ├── icon-light.svg
    ├── icon-dark.svg
    ├── apple-touch-icon-light.png
    ├── apple-touch-icon-dark.png
    ├── mask-light.svg
    ├── mask-dark.svg
    └── social-card.png
```

Theme scheme names are arbitrary identifiers. Each scheme writes the template's global CSS variables, and missing colors use the default values. Color values must be hexadecimal strings. Set `theme.default` to choose the scheme rendered on the document root. When both `dark` and `light` schemes are present, setting the default to `auto` adds an `auto` option that follows the operating system's color preference. Without both scheme names, `auto` is ignored.

The browser `theme-color` metadata is derived from each scheme's
`colors.background`. A scheme's `maskIconColor` overrides that background when
the mask icon needs a different color.

## Host Content

Create a `src/content.config.ts` file in the host project:

```ts
export { collections } from "wima-docs-website-template/loaders";
```

That keeps the host project on Astro's normal source layout. The integration injects the website routes, so there is no need to point `srcDir` at the package.

The API docs are generated with TypeDoc from each Git tag's source files. If a tag's source directory contains an `index` entry point (`.js`, `.mjs`, `.cjs`, `.ts`, or `.tsx`), TypeDoc follows that public entry point; otherwise it documents the source files in the directory. By default it reads from `src/`, and the API pages are served under `/<version>/api/`.

The host project must provide TypeScript because TypeDoc uses the host project's `tsconfig.json` (or `.configs/tsconfig.lib.json` when present) to resolve JavaScript and JSDoc types.

## Expected Project Layout

- `README.md` at the project root
- `content/guide` for guide markdown files
- `examples` for runnable example modules
- `src` for the library source files that drive the API docs
- `public` for site assets such as favicons, logos, and social cards
- `assets` for public images and example assets

All of those locations can be overridden through the integration options.
# docs-template
