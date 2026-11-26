import tailwindcss from '@tailwindcss/vite';
import { fileRoutes } from 'filesystem-routing/vite';
import { defineConfig } from 'vitest/config';
import solid from '@solidjs/vite-plugin';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/**
 * `import.meta.dirname`, not `__dirname`.
 *
 * This package is `"type": "module"`, so the CJS globals do not exist here. The v1
 * config used `__dirname` and worked because Vite 7 loaded it through a CJS shim;
 * relying on that under Vite 8 is a resolution error inside the config loader, which
 * reports a stack that names neither this file nor the missing global.
 */
const ROOT = import.meta.dirname;

/**
 * A short hash of everything under `public/assets/locales/`.
 *
 * Read at config-evaluation time, which is fine: these files are small, and Vite
 * already stats the whole `public/` tree to copy it.
 */
function localesHash(): string {
  return contentHash(path.resolve(ROOT, './public/assets/locales'));
}

/**
 * The same device for `public/mock/` — the fixtures the mock server reads.
 *
 * A SEPARATE stamp rather than one hash over both. Editing a translation should not
 * invalidate every fixture in a returning visitor's cache, and editing a fixture should
 * not invalidate every catalogue: they are independent bodies of content that only share
 * a caching problem.
 */
function mockHash(): string {
  return contentHash(path.resolve(ROOT, './public/mock'));
}

/**
 * A short, stable hash of a directory tree's names and contents.
 *
 * Recursive, because `public/mock/` is `<lang>/<module>/<file>.json` — a one-level
 * `readdirSync` would hash the language directory NAMES and nothing inside them, so
 * every fixture edit would leave the stamp unchanged. That failure is invisible: the
 * build succeeds, the app works locally, and only a returning visitor with a warm cache
 * sees stale data.
 *
 * Paths are relative and sorted, so the hash does not depend on the checkout location or
 * on the order the filesystem happens to return entries in.
 */
function contentHash(dir: string): string {
  if (!fs.existsSync(dir)) return 'none';
  const h = crypto.createHash('sha256');
  const walk = (current: string, prefix: string) => {
    for (const entry of fs
      .readdirSync(current, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = `${prefix}${entry.name}`;
      const abs = path.join(current, entry.name);
      if (entry.isDirectory()) walk(abs, `${rel}/`);
      else {
        h.update(rel);
        h.update(fs.readFileSync(abs));
      }
    }
  };
  walk(dir, '');
  return h.digest('hex').slice(0, 12);
}

/**
 * Cut the icon font to the glyphs this build actually draws, before anything reads the
 * stylesheet.
 *
 * ── The defect this replaced ─────────────────────────────────────────────────
 *
 * The app served the whole Material Symbols variable font: 749,756 bytes for ~4,000 icons,
 * under a fixed name, preloaded from `Document.tsx`, to draw about 195 of them. Measured
 * after cutting: 17,008 bytes, 2.3% of it. Nothing about the old arrangement was visible in
 * a build log — it is one `url()` in a stylesheet — and nothing about it degrades gracefully
 * either, which is the other half of why it stayed: icons are a TEXT CHILD, so the font is
 * load-bearing rather than decorative and "just drop it" was never available.
 *
 * ── Why the work is split across three languages ─────────────────────────────
 *
 * `scripts/icon-scan.mjs` finds the glyph names (Node, no dependencies).
 * `scripts/subset-icons.py` does the cutting (Python, fontTools). This hook decides whether
 * the second one needs to run at all, by comparing a fresh scan against the list recorded in
 * `src/generated/icon-font.ts` beside the checked-in font.
 *
 * That comparison is the whole design, and it exists because of where the production build
 * happens: the Dockerfile's builder stage is `node:24-alpine` and has no Python. So the
 * requirement "re-scan on every build" is met by scanning on every build, while the
 * expensive half runs only when the answer changed — which on a tree that is in step is
 * never. A clone with no Python builds; a clone with no Python and a CHANGED icon set fails
 * loudly, naming the script to run. What it must never do is silently ship the previous font,
 * because a glyph the font does not carry renders its own NAME at 113px wide and every gate
 * in this repo stays green while it happens.
 *
 * ── `configResolved`, not `buildStart` ───────────────────────────────────────
 *
 * `buildStart` fires once per ENVIRONMENT, and this build has two (client, then the ssr pass
 * that prerenders the shell), so the scan and any re-cut would run twice — and the second run
 * would land a new font file underneath a build that had already resolved the first one's
 * name. Config is resolved once for the whole app build, and everything here has to be
 * finished before Tailwind resolves `@import "../generated/icon-font.css"`.
 */
function iconFont() {
  /* The guard is on `globalThis`, not a closure, and that is not paranoia — measured. This
     build resolves its config THREE times (the client environment, the ssr one, and the
     prerender pass), and each resolution re-evaluates this file, so a `let done` inside the
     factory is a fresh variable every time: the log printed the same line three times. Cheap
     when the tree is in step, and three concurrent `python3` processes writing the same three
     files when it is not. */
  const FLAG = Symbol.for('design.iconFont.done');
  const store = globalThis as Record<symbol, boolean>;
  return {
    name: 'design-icon-font',
    async configResolved() {
      if (store[FLAG]) return;
      store[FLAG] = true;

      const root = ROOT;
      const meta = path.join(root, 'src', 'generated', 'icon-font.ts');
      const pinned = path.join(
        root, 'node_modules', '@fontsource-variable', 'material-symbols-outlined',
        'files', 'material-symbols-outlined-latin-wght-normal.woff2',
      );

      /* An ABSOLUTE file: URL in a dynamic import, deliberately. A static
         `import … from './scripts/icon-scan.mjs'` would be bundled into the temporary module
         Vite compiles this config into — and that module lives somewhere else, so the
         scanner's `import.meta.url`-derived project root would point at the temp directory
         and it would scan nothing. A specifier computed at runtime cannot be statically
         analysed, so it stays a real import of the real file. */
      const scannerUrl = pathToFileURL(path.join(root, 'scripts', 'icon-scan.mjs')).href;
      const { scanIcons } = (await import(scannerUrl)) as {
        scanIcons: () => { icons: string[] | null; candidates: string[]; dropped: string[] };
      };
      const scanned = scanIcons();

      /* What the checked-in font was cut for. Parsed out of the generated module as TEXT —
         the object literal is emitted as JSON for exactly this reason, so reading it needs no
         TypeScript parser and no import cache to invalidate. */
      let recorded: { file?: string; source?: string; icons?: string[] } = {};
      if (fs.existsSync(meta)) {
        const text = fs.readFileSync(meta, 'utf8');
        const open = text.indexOf('{');
        const close = text.lastIndexOf('}');
        if (open >= 0 && close > open) {
          try {
            recorded = JSON.parse(text.slice(open, close + 1));
          } catch {
            /* Left as `{}` — the mismatch below then asks for a re-cut, which rewrites it. */
          }
        }
      }

      const reasons: string[] = [];
      if (!recorded.file) reasons.push('src/generated/icon-font.ts is missing or unreadable');
      else if (!fs.existsSync(path.join(root, 'public', 'assets', 'fonts', recorded.file))) {
        reasons.push(`public/assets/fonts/${recorded.file} is missing`);
      }
      if (!scanned.icons) reasons.push('scripts/material-symbols-glyphs.txt is missing');
      else {
        const was = new Set(recorded.icons ?? []);
        const added = scanned.icons.filter((name) => !was.has(name));
        const now = new Set(scanned.icons);
        const gone = (recorded.icons ?? []).filter((name) => !now.has(name));
        /* Both directions are reported, and only one of them is a defect if it ships: a name
           the font lacks renders as a word, while a name nothing draws is a few hundred bytes.
           They are treated the same here because both mean the artefact is not what this
           source would produce, and a build that tolerates "close enough" cannot tell the two
           apart later. */
        if (added.length) reasons.push(`icons added: ${added.join(', ')}`);
        if (gone.length) reasons.push(`icons no longer used: ${gone.join(', ')}`);
      }
      /* A package version bump changes the outlines without changing a single call site, so
         the cut has to be redone even though the glyph LIST is identical. Skipped rather than
         failed when the package is absent: `check-css` is the gate for that, and a config hook
         is the wrong place to refuse to build over a missing `node_modules`. */
      if (fs.existsSync(pinned)) {
        const hash = crypto.createHash('sha256').update(fs.readFileSync(pinned)).digest('hex').slice(0, 12);
        if (recorded.source && recorded.source !== hash) {
          reasons.push(`the pinned font changed (${recorded.source} → ${hash})`);
        }
      }

      if (!reasons.length) {
        console.log(
          `icon font — ${recorded.icons?.length ?? 0} names, ${recorded.file} (in step with the source)`,
        );
        return;
      }

      console.log(`icon font — re-cutting: ${reasons.join('; ')}`);
      const python = process.env.PYTHON ?? 'python3';
      const run = spawnSync(python, [path.join('scripts', 'subset-icons.py')], {
        cwd: root,
        stdio: 'inherit',
      });
      if (run.error || run.status !== 0) {
        /* Fail the build, with the two things the reader needs: what is out of step, and the
           one command that fixes it. The alternative — carrying on with the previous font — is
           the silent-word failure described above, and it would reach production behind a
           green gate. */
        throw new Error(
          `The icon font is out of step with the source (${reasons.join('; ')}) and it could not `
          + `be re-cut.\n\n    pip install fonttools brotli\n    ${python} scripts/subset-icons.py\n\n`
          + 'Then commit `public/assets/fonts/`, `src/generated/` and '
          + '`scripts/material-symbols-glyphs.txt`. Python is needed only when the icon set '
          + 'changes; an ordinary build re-scans in Node and stops here.',
        );
      }
    },
  };
}

/**
 * Three fixups to the finished `dist/client`, in ONE `buildApp` hook — which is the
 * only place they can go in this build mode.
 *
 * ── 1. The MSW worker has to be served from the ROOT, and a Service Worker
 *       controls PAGES, not URLs ─────────────────────────────────────────────
 *
 * The script is kept at `public/mock/mockServiceWorker.js`, beside the data it serves.
 * Vite copies `public/` verbatim, so it would be served from `/mock/` — and a worker
 * served from `/mock/` has scope `/mock/`. Scope decides which CLIENTS a worker
 * controls, not which requests it sees: a page at `/records/data` is outside `/mock/`,
 * so it is never controlled, and an uncontrolled page's `fetch` never reaches the
 * worker no matter what the request URL is. Measured in v1: the worker reached
 * `activated`, `navigator.serviceWorker.controller` was `null`, and every RPC returned
 * a real 404.
 *
 * The usual fix is a `Service-Worker-Allowed: /` response header. Rejected: that comes
 * from the SERVER, and this `dist` has to run on GitHub Pages, where headers are not
 * ours to set. So the file is MOVED to the root at build time — moved, not copied, or
 * two served copies would be two registrations racing for the same scope.
 *
 * ── 2 and 3. `404.html` and `.nojekyll`, for GitHub Pages ────────────────────
 *
 * Static Web Server has `page-fallback = index.html`, so any client route resolves.
 * Pages has no such setting: it serves `404.html` for an unknown path. So `404.html`
 * has to BE the app. The status stays 404, which nothing user-facing notices.
 *
 * ── Why `buildApp`, and not `closeBundle` ────────────────────────────────────
 *
 * In this build mode `@solidjs/vite-plugin` owns the whole app build from a post-order
 * `buildApp` hook: it builds the client environment, then the ssr one, then RUNS the
 * built server handler once to prerender the shell into `dist/client/index.html`, then
 * deletes `dist/server`. So at `closeBundle` time — which fires once per environment,
 * each with its own `outDir` — `index.html` does not exist yet. The v1 shape of this
 * plugin (`closeBundle`, guarded on `outDir` from `configResolved`) silently produced a
 * green build with no `404.html` and an unhoisted worker; only reading the dist tree
 * showed it.
 *
 * `buildApp` hooks are called for every plugin in sorted order, so declaring this one
 * `post` and listing the plugin after `solid()` puts it strictly after the prerender.
 *
 * Note what this implies and what the docs get wrong: the prerender writes
 * `<root>/dist/client/index.html` by a HARDCODED path inside the plugin, so a build
 * into a different `--outDir` puts the assets somewhere else and the shell here. Two
 * agents cannot build this app into two directories at once, which is a working
 * practice this repo relies on elsewhere. Build into `dist`, one at a time.
 */
function distFixups() {
  return {
    name: 'design-dist-fixups',
    /**
     * The dev half of fixup 1: serve the worker from the ROOT under `vite dev` too.
     *
     * Without this the dev server answered `/mockServiceWorker.js` with the SPA fallback, so the
     * worker never registered, every panel showed its load error, and the dev server was the one
     * environment where the data paths could not be exercised. That mattered more than it looks:
     * Solid's reactivity diagnostics (`STRICT_READ_UNTRACKED`, `REACTIVE_WRITE_IN_OWNED_SCOPE`,
     * …) print in DEV builds only, so the code that renders data was the code no diagnostic ever
     * saw. Served from the source file rather than copied, so there is still one worker script.
     */
    configureServer(server: {
      config: { base: string };
      middlewares: {
        use: (fn: (req: { url?: string }, res: any, next: () => void) => void) => void;
      };
    }) {
      const url = `${server.config.base}mockServiceWorker.js`;
      const file = path.resolve(ROOT, 'public/mock/mockServiceWorker.js');
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== url) return next();
        res.setHeader('Content-Type', 'text/javascript');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(fs.readFileSync(file));
      });
    },
    buildApp: {
      order: 'post' as const,
      handler(builder: { config: { root: string } }) {
        /* `buildApp` is build-only, so `configureServer` above and this hook never both run. */
        const out = path.resolve(builder.config.root, 'dist/client');

        const worker = path.join(out, 'mock', 'mockServiceWorker.js');
        if (fs.existsSync(worker)) {
          fs.renameSync(worker, path.join(out, 'mockServiceWorker.js'));
        }

        const index = path.join(out, 'index.html');
        if (fs.existsSync(index)) {
          fs.copyFileSync(index, path.join(out, '404.html'));
          /* Stops Pages running the output through Jekyll, which silently drops paths
             beginning with `_`. Cheap insurance rather than a current need. */
          fs.writeFileSync(path.join(out, '.nojekyll'), '');
        }
      },
    },
  };
}

export default defineConfig({
  /**
   * Served from the domain root by default; set `VITE_BASE` for a sub-path.
   *
   *     VITE_BASE=/my-repo/ npx vite build     # → https://user.github.io/my-repo/
   *
   * Must be an ABSOLUTE path, not `'./'`. A relative base looks like it would serve
   * both cases without configuration, and it does — until a nested route: on
   * `/my-repo/records/data`, `./assets/index.js` resolves against `/my-repo/records/`
   * and 404s. Every runtime path in the app derives from `import.meta.env.BASE_URL`
   * (locale catalogues, fixtures, the worker script, the RPC prefix) and the router
   * takes it as its `base`, so one value moves all of them.
   *
   * What it does NOT move: a root-absolute `href` written by hand in `Document.tsx`.
   * Vite rebases those in `index.html` and in a stylesheet's `url()`, but the document
   * here is a COMPONENT — it is prerendered, not transformed — so `/assets/fonts/…`
   * stays exactly that. Anything in the shell that must follow the base has to say
   * `import.meta.env.BASE_URL` out loud.
   */
  base: process.env.VITE_BASE ?? '/',
  // Turnkey client mode: no index.html and no mount file — the plugin
  // generates the entries around src/App.tsx, wrapped in src/Document.tsx
  // (or a built-in shell). `vite build` prerenders the shell into
  // dist/client/index.html and emits a purely static dist/client.
  plugins: [
    // Before everything: the stylesheet imports a file this generates, so it has to exist
    // (and be current) before Tailwind resolves the import. See the plugin's own note.
    iconFont(),
    // `extensions` makes @solidjs/vite-plugin also compile the `?pick=` route
    // modules the fileRoutes plugin emits (their ids end in a query string).
    // `devtools: false` disables the optional @solidjs/start-devtools toolbar
    // (not installed in this project) — without it, autodetection can pick up
    // a stray/incompatible package resolution and crash the client entry.
    solid({ start: { devtools: false }, extensions: ['.jsx', '.tsx'] }), // add `ssr: true` for streaming SSR
    fileRoutes({ types: true }),
    // Scans source files for class names and generates their CSS into the
    // stylesheet that imports tailwindcss (src/styles/index.css).
    tailwindcss(),
    // After the prerender. See the plugin's own note for why it cannot be earlier.
    distFixups(),
  ],
  /**
   * Two build stamps, both derived from CONTENT.
   *
   * `public/assets/locales/*.json` and `public/mock/**` are not content-hashed — they
   * are copied verbatim out of `public/` and served under names that never change, with
   * `max-age=3600`. So editing a translation changes nothing a returning visitor can see
   * for up to an hour: measured on the live v1 site, where a corrected label kept
   * rendering the old wording from cache (`transferSize: 0`) while the server was
   * already returning the new one. That is a translation fix that looks like a failed
   * deploy.
   *
   * Appending the stamp to the fetch URL makes each build a distinct cache entry, which
   * keeps the long `max-age` (the file is immutable *within* a build) while making a
   * deploy invalidate it.
   *
   * From the content and not from `Date.now()`: a clock changes on every build, which
   * breaks the deploy check this repo depends on — comparing the local bundle hash
   * against the live one is the one command that distinguishes "stale cache" from "bad
   * deploy", and it started failing on every release. A content hash is stable for
   * identical inputs and changes exactly when the content does.
   */
  define: {
    __BUILD_ID__: JSON.stringify(localesHash()),
    __MOCK_ID__: JSON.stringify(mockHash()),
  },
  resolve: {
    alias: {
      '@': path.resolve(ROOT, './src'),
    },
  },
  server: {
    host: '::',
    port: 3000,
  },
  test: {
    environment: 'jsdom',
    globals: false,
    setupFiles: ['./vitest-setup.ts'],
    // if you have few tests, try commenting this
    // out to improve performance:
    isolate: false,
  },
  build: {
    target: 'esnext',
    /**
     * `oxc`, Vite 8's own minifier and its default — named explicitly rather than left
     * off. `'esbuild'` is what this said in v1 before the bump; Vite 8 does not bundle
     * esbuild, so it tries to `import()` the package and the build dies inside
     * Rolldown's plugin bridge with a stack that names neither esbuild nor the config
     * line. Worth keeping explicit for the reason it was explicit before: the minifier
     * is the tool that has broken this stylesheet twice, so which one runs should be
     * written down.
     */
    minify: 'oxc',
    /**
     * CSS gets its OWN target, deliberately older than `target`.
     *
     * Vite 8 minifies CSS with Lightning CSS, which rewrites vendor prefixes to suit its
     * target where esbuild passed them through — and `cssTarget` defaults to `target`,
     * so `esnext` means "no prefixes are needed". That deletes every
     * `-webkit-backdrop-filter` in the sheet, and Safari took the property unprefixed
     * only from 18: the whole liquid-glass surface degrades to a flat fill on any earlier
     * Safari or iOS, with a green build.
     *
     * These are the oldest versions that support everything the stylesheet uses
     * unpolyfilled — `color-mix()`, `oklab()`, `:has()`, container queries — which makes
     * the window honest in both directions: nothing is downlevelled, and nothing claims
     * to support a browser that could not render the sheet anyway. Going older is not
     * safer; a `color-mix()` flattened to a literal colour would silently pin the themes
     * to one shade.
     *
     * The floor is CHROME's, not Safari's, and that is the part worth remembering. A
     * first pass used `chrome120/safari17.2` and lost `-webkit-background-clip: text` at
     * every Safari target down to 15.4, because WebKit has taken that value unprefixed
     * for years while Chrome only did from 120. `.gradient-text` pairs
     * `background-clip: text` with `color: transparent`, so losing the prefix does not
     * fall back to a solid colour — those headings become INVISIBLE.
     *
     * `scripts/check-css.mjs` asserts this per rule block, because a prefix removal is
     * silent, valid CSS.
     */
    cssTarget: ['chrome111', 'safari16.4', 'firefox113'],
    /**
     * Named rather than inherited, for the same reason `minify` is — and `lightningcss`
     * is resolvable here because Vite 8 depends on it. This repo has already lost a build
     * to naming a tool it did not depend on.
     */
    cssMinify: 'lightningcss',
    // Every emitted artefact lives under /assets/ so a CDN/Gateway can treat that single
    // prefix as immutable (see the Dockerfile's SWS headers).
    assetsDir: 'assets',
    // Keep images as asset files instead of inlining them into the JS bundle.
    assetsInlineLimit: 0,
    rollupOptions: {
      /**
       * Rolldown inlines an imported `const` at each use site, and its `smart` default
       * has no size ceiling: msw's public-suffix trie is a single 64 kB string used from
       * three modules, so it was emitted THREE times. Measured in v1 — msw chunk 414 kB
       * with the default against 283 kB with this off, the whole of a +130 kB regression.
       *
       * Off rather than tuned: the only knobs are `all`/`smart` and a pass count, there
       * is no threshold to raise. What it costs is the inlining of genuinely small
       * constants, which is worth 128 kB.
       */
      optimization: { inlineConst: false },
      output: {
        /**
         * `app-<hash>.js`, not `[name]-<hash>.js`.
         *
         * `[name]` is the entry MODULE's id, and the entry here is a virtual module
         * `@solidjs/vite-plugin` generates — so every build shipped its main chunk and its main
         * stylesheet as `virtual_solid-ssr-entry-client-<hash>.js/.css`. Two things wrong with
         * that, both cosmetic and both real: it puts a build-tool internal in a public URL, and it
         * says `ssr-entry` about an app built in CLIENT mode, which is the opposite of informative.
         *
         * Purely a rename — same bytes, same hash input, same `index.html` wiring (the prerender
         * and the manifest both read the emitted name rather than assuming one). Note that CHUNK
         * names are still module-derived and still lie in the same way: `isObject-*.js` is msw,
         * `i18n-*.js` is the compiled dictionary. Those are left alone deliberately; renaming them
         * buys nothing and a hand-picked map of chunk names is a thing to keep in step.
         */
        entryFileNames: 'assets/app-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        /**
         * A function, because the ENTRY STYLESHEET needs the same rename the entry chunk got.
         *
         * `entryFileNames: 'assets/app-[hash].js'` renames the entry CHUNK and nothing else — an
         * emitted stylesheet is an ASSET, so it comes through here, and `[name]` here is still the
         * virtual entry module's id. So the first attempt at this rename shipped `app-<hash>.js`
         * beside `virtual_solid-ssr-entry-client-<hash>.css`, i.e. it fixed one of the two public
         * URLs and left the build-tool internal in the other. Found by verifying the SERVED
         * `index.html` rather than the config, which is the only place the two halves are visible
         * together.
         *
         * `names` is Rolldown's field and `name` is Rollup's; Vite 8 bundles Rolldown but the type
         * admits both, so both are read — a pattern that silently stops matching after a bundler
         * upgrade is exactly the failure this branch exists to fix.
         */
        assetFileNames: (asset: { names?: readonly string[]; name?: string }) => {
          const source = asset.names?.[0] ?? asset.name ?? '';
          /* The entry sheet, whatever the plugin calls its virtual module this version. Matched on
             the id fragment rather than the whole name so a suffix change does not silently revert
             this to the internal name. */
          if (/solid-ssr-entry-client/.test(source) && source.endsWith('.css')) {
            return 'assets/app-[hash][extname]';
          }
          return 'assets/[name]-[hash][extname]';
        },
      },
    },
  },
});
