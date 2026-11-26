import type { ParentProps } from 'solid-js';
import { HydrationScript } from '@solidjs/web';
import { ICON_FONT } from '@/generated/icon-font';

/**
 * The document — this project's `index.html`, written as a component.
 *
 * ╔═══════════════════════════════════════════════════════════════════════════╗
 * ║  WHY THERE IS NO HTML FILE, AND WHAT THAT CHANGES                         ║
 * ╚═══════════════════════════════════════════════════════════════════════════╝
 *
 * `@solidjs/vite-plugin` picks this file up by the `src/Document.*` convention, wraps the
 * app in its generated entries, and PRERENDERS it into `dist/client/index.html` at build
 * time. It ships no client JavaScript of its own: in client mode `<HydrationScript />` is
 * stripped from the shell and only activates if the app ever flips to `ssr: true`.
 *
 * Three consequences that cost a round each if you learn them the hard way:
 *
 *   · **`transformIndexHtml` never fires.** There is no HTML input for it to transform.
 *     v1 used it to strip the boot loader's prose from the shipped document — measured at
 *     57% of the gzipped boot payload, on the one file re-fetched for every refresh and
 *     every deep link. Here the prose lives in TSX comments, which the compiler drops, so
 *     the strip pass is not needed rather than reimplemented. Only what is inside the
 *     `innerHTML` STRINGS below reaches the wire; keep those terse and explain them here.
 *   · **Vite does not rebase a hand-written URL here.** A root-absolute `href` in a real
 *     `index.html` is rewritten for `VITE_BASE=/repo/`, and so is a `url()` in a
 *     stylesheet — but this is a component that gets prerendered, not a document that
 *     gets transformed. Every path below therefore says `import.meta.env.BASE_URL` out
 *     loud. A missed one 404s only on a sub-path deploy, which is the deploy nobody tests.
 *   · **There is no `<div id="root">` and no mount file.** `props.children` IS the app,
 *     and the boot overlay is its SIBLING. Do not add a root div for the app to mount
 *     into; the generated entry owns that.
 */

/** `${BASE_URL}` always ends in `/`, so a path here must not start with one. */
const asset = (p: string) => `${import.meta.env.BASE_URL}${p}`;

/**
 * The app's name, and **the ONE line in this file that differs between the template and each
 * console's copy of it** (`design` → `Console`, `idaas` → `iDaaS`, `lakehouse` → `Lakehouse`).
 * Everything else here is byte-identical in all three, which is the property the `cmp` loop in
 * the root `CLAUDE.md` exists to keep — so keep the divergence to this const.
 *
 * It is a const rather than two literals because the name is now needed TWICE: as the document
 * title, and as `apple-mobile-web-app-title`, which is the label iOS puts under the home-screen
 * icon. Two literals is two chances for a console to rename one and not the other, and the one
 * that would go stale is the invisible one — nothing in a build, a typecheck or either gate reads
 * a home-screen label.
 */
const APP_NAME = 'acp-proxy';

/**
 * No-flash dark mode, before first paint.
 *
 * Reads the SAME `localStorage` key as `stores/theme.ts` (`app-theme`), and the two colours
 * below are the two values of `--page-canvas` in `styles/index.css` — the single token that
 * means "the colour this page's canvas is painted" (`html.dark`'s literal, and blue's
 * `--aurora-gradient-1` as the light default). They have to stay in step with it.
 *
 * **What these literals feed is the `theme-color` META, and NOT `html`'s background.** The
 * stylesheet paints the root on its own, in both modes, before this script's value matters
 * to anything; all this does is tint Safari's own chrome — the status bar above the page and
 * the collapsed bottom toolbar — for the window between first paint and the bundle running.
 * So a stale value here is not a wrong PAGE, it is a wrong browser-chrome tint over a
 * correct page, until `stores/theme.ts`'s effect corrects the meta by reading the canvas
 * colour back off the root (`getComputedStyle(root).backgroundColor`). That read is why the
 * store needs no literal of its own, and it is also why the mismatch is invisible in a
 * screenshot of the settled page.
 *
 * **These two literals are the trap no gate here catches.** They are not in the `cmp` loop
 * that keeps the shared layer honest (it scans `lib`, `components/ui` and `styles` only),
 * `check-css` never opens this file, and getting them wrong is not a failure — it is one
 * frame of the OLD chrome tint on every cold load, then a swap. The pair has moved twice:
 * `#262629`/`#e7f3f9` were the charcoal aurora's top edge and gradient stop 2; then
 * `#161618`/`#d8e8f8` once dark went flat; the dark half is `#111111` now. Grep both
 * literals and the `theme-color` meta below whenever `--page-canvas` changes on either side.
 *
 * ── `html.wechat`, and why a class rather than CSS ────────────────────────────
 *
 * The second thing this script does is add `wechat` to the root when the user agent says
 * MicroMessenger. `styles/index.css` uses it for one rule — below `sm`, with the SYSTEM in
 * light, the page field becomes the grey aurora while every other token keeps following the
 * reader's theme — and it has to be a class set from JS because there is no media feature,
 * no `env()` and no client hint that names a browser. It has to be set HERE, in the
 * pre-paint block, for the same reason `dark` is: applied any later, WeChat shows one frame
 * of the themed field and then swaps.
 *
 * `classList.add`, not `toggle` with a condition: this class is never removed, and nothing
 * else writes it. The regex is case-insensitive because the token's case has changed across
 * WeChat versions (`MicroMessenger`, `micromessenger`).
 *
 * ── The generated theme, and why THREE more keys ──────────────────────────────
 *
 * `app-theme` can now hold `custom`, which is not a palette but a seed plus a mode, so the two
 * literals above cannot answer either question this script asks. Three more keys carry what it
 * needs: `app-theme-mode` (`light`/`dark`/`auto`, which is what decides `html.dark` — the
 * `custom` branch must NOT read `s==='dark'`, or a light generated theme boots dark) and
 * `app-theme-canvas`, the canvas hex the store caches on every apply.
 *
 * **The canvas is cached rather than computed, and that is the whole design.** Deriving it here
 * would mean an sRGB→L\*→OKLab round trip inlined into the `<head>` of every page — a few
 * hundred bytes of numerics that must stay in step with `lib/palette.ts` forever, to answer a
 * question the store already answered on the previous visit. So the store writes the answer down
 * and this reads it. A stale value costs one frame of the wrong tint, which is the same cost the
 * two literals above already carry.
 *
 * **`--aurora-gradient-1` is the only variable this script may set, and only in light.** It is
 * an INLINE write on the root, which is the sanctioned entry point — `--page-canvas`,
 * `--field-1…6` and `--aurora-field` are set by CSS RULES ONLY, and an inline write to any of
 * them would outrank `html.dark`'s own rule and survive a mode change (see
 * `docs/background-migration.md` §6). In dark the canvas is a flat literal that a CSS rule
 * already paints, so setting the variable there would tint a surface that is meant to be flat
 * and nothing would undo it before the bundle ran. Hence the `!d` guard, which is load-bearing.
 *
 * **No gate scans this file** — not the shared-layer `cmp` loop (it reads `lib`,
 * `components/ui` and `styles`), not `check-css`, not `check-locales`. So the coupling
 * between the string `wechat` here and the `html.wechat` selector in the stylesheet is held
 * by nothing but a grep: change one and the feature stops existing, silently, with a green
 * build on every gate.
 */
const THEME_BOOT = `(function(){try{var r=document.documentElement;var s=localStorage.getItem('app-theme');var o=s==='custom'?localStorage.getItem('app-theme-mode'):null;var p=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches;var d=s==='custom'?(o==='dark'||(o!=='light'&&p)):(s==='dark'||(!s&&p));r.classList.toggle('dark',!!d);if(/micromessenger/i.test(navigator.userAgent))r.classList.add('wechat');var c=d?'#111111':'#d8e8f8';if(s==='custom'){var v=localStorage.getItem('app-theme-canvas');if(v&&/^#[0-9a-f]{6}$/i.test(v)){c=v;if(!d)r.style.setProperty('--aurora-gradient-1',v)}}var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute('content',c)}catch(e){}})();`;

/**
 * The boot loader's stylesheet.
 *
 * Inline, because it has to paint BEFORE the bundle exists — there is no asset to fetch,
 * so it also works unchanged under `VITE_BASE=/repo/` and on GitHub Pages.
 *
 * The window it covers is real: `App.tsx` starts the mock Service Worker, reads the
 * session and waits for the reader's locale before the shell renders, each for a reason
 * documented there. Until that finishes the app's slot is empty. The stylesheet has
 * already painted the aurora backdrop by then, so this is not a white screen; it is a
 * blank one, which is what the loader is for.
 *
 * WHERE IT STOPS: the first paint of the shell IN THE READER'S LANGUAGE. English is
 * compiled in and every other locale is fetched, so dismissing at first render showed a
 * `zh` reader a complete English shell for as long as the catalogue took to arrive, then
 * swapped it. A translucent scrim only dims that.
 *
 * It does NOT wait for data. Panel loading is the skeletons' job, and the two must never
 * be on screen together — a loader that waits for a query takes over work those
 * components do better and with more information.
 *
 * The visual is `nanxi.li`'s, geometry and timing verbatim: a 30px circle whose inset
 * box-shadow (spread 13px, offset -10px) leaves a ~4px uncovered core near the top edge,
 * so what you see is a translucent disc with a small pinhole orbiting inside it as the
 * element rotates. Deliberately quiet.
 *
 * Four details that look arbitrary and are not:
 *
 *   · `z-index: 1000` — above every layer in the app. The highest in use is `z-[300]`
 *     (the command palette); this is the one thing that must cover even that;
 *   · the negative margins centre the disc. `translate(-50%,-50%)` would fight the
 *     `boot-rotate` keyframes for the same `transform` property — the trap in the
 *     original, which simply left the disc 15px off-centre;
 *   · `top: 40%` rather than 50%: slightly above centre, where the eye expects a loader;
 *   · dark mode gets the reference's own values. A white disc on a light scrim needs more
 *     contrast than one on a dark scrim, which is why the light scrim is slate and not
 *     black. `html.dark` is already set by the script above, so this needs no JS.
 *
 * Reduced motion stops the rotation and changes nothing else — the same ruling this repo
 * made for the skeleton sheen. The disc still says "busy" from its shape alone.
 */
const BOOT_CSS = `@keyframes boot-rotate{100%{transform:rotate(360deg)}}
#boot{position:fixed;inset:0;z-index:1000;background-color:rgba(15,23,42,.45);transition:opacity 180ms linear}
html.dark #boot{background-color:rgba(0,0,0,.3)}
#boot[hidden]{display:none}
#boot.is-ready{opacity:0;pointer-events:none}
#boot .disc{position:absolute;top:40%;left:50%;margin:-15px 0 0 -15px;width:30px;height:30px;box-sizing:border-box;border-radius:50%;box-shadow:0 -10px 0 13px rgba(255,255,255,.75) inset;animation:boot-rotate 1s infinite linear}
html.dark #boot .disc{box-shadow:0 -10px 0 13px rgba(255,255,255,.6) inset}
@media (prefers-reduced-motion:reduce){#boot .disc{animation:none}}
#boot .failed{position:absolute;top:40%;left:50%;transform:translate(-50%,-50%);width:min(22rem,calc(100vw - 3rem));text-align:center;font:500 13px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f1f5f9}
#boot .failed button{margin-top:.75rem;padding:.4rem 1rem;font:inherit;color:#f1f5f9;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.25);border-radius:9999px;cursor:pointer}
#boot .failed button:hover{background:rgba(255,255,255,.22)}`;

/**
 * The boot loader's script — and the WATCHDOG is the important half of it.
 *
 * `reveal`: the overlay stays `hidden` until 200ms have passed. A boot from a warm cache
 * takes under 100ms, and a loader that appears and vanishes inside 100ms reads as the page
 * flickering rather than as progress.
 *
 * `watchdog`: if the bundle 404s, the Service Worker registration throws on an insecure
 * origin, or the network dies mid-download, nothing ever calls `__appReady` and a spinner
 * spins for ever — claiming something is happening when nothing is. That is the same
 * defect this console spent a day removing from its tables ("Showing the last successful
 * result" over a panel that never had one), and it is worse here because there is no page
 * behind it. Ten seconds: long enough not to fire on a slow phone on 3G, short enough that
 * nobody sits watching a dead page.
 *
 * `__appReady` is called by `App.tsx` from `onSettled`, i.e. once the reactive graph has
 * settled with the shell rendered. Deliberately NOT behind `requestAnimationFrame`: this
 * project's browser checks run in a CDP tab that reports `visibilityState: "hidden"`,
 * which throttles rAF — so a loader removed in a rAF callback can outlive the app
 * indefinitely in exactly the environment used to check it. The 180ms fade covers the
 * frame the app needs to paint underneath. `transitionend` alone is not enough for the
 * same reason, so a 400ms timer races it and whichever arrives first wins.
 */
const BOOT_JS = `(function(){var el=document.getElementById('boot');if(!el)return;var reveal=setTimeout(function(){el.hidden=false},200);var watchdog=setTimeout(function(){el.hidden=false;el.innerHTML='<div class="failed">This page did not finish loading.<br><button type="button" id="boot-retry">Reload</button></div>';var r=document.getElementById('boot-retry');if(r)r.addEventListener('click',function(){location.reload()})},10000);window.__appReady=function(){clearTimeout(reveal);clearTimeout(watchdog);if(el.hidden){el.remove();return}el.className='is-ready';var gone=false;var drop=function(){if(!gone){gone=true;el.remove()}};el.addEventListener('transitionend',drop);setTimeout(drop,400)}})();`;

export default function Document(props: ParentProps) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        {/*
          `viewport-fit=cover` is what lets the page own the safe areas: without it iOS
          insets the layout viewport itself, paints the bands beside a notch and a home
          indicator with the canvas colour, and reports every `env(safe-area-inset-*)` as
          0 — so `.aurora`'s padding and every overlay's `max(…, var(--safe-*))` were dead
          code. With it, the aurora reaches the top of the screen and the status bar reads
          as part of the page.
        */}
        <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
        {/* Tints Safari's own chrome to the colour the page paints behind it. Kept in step
            with `--page-canvas` in `styles/index.css` by the script below (before first
            paint) and by `stores/theme.ts` (on every theme change, by reading the root's
            painted background rather than by holding a literal). The value here is the light
            default — blue's palette stop 1, i.e. the aurora's floor — and is the second copy
            of it in this file; see THEME_BOOT's note above. */}
        <meta name="theme-color" content="#d8e8f8" />
        <link rel="icon" type="image/svg+xml" href={asset('assets/icons/icon.svg')} />
        {/*
          ── The home-screen icon, and why it is a PNG on an opaque plate ─────────
          iOS does not accept an SVG in `apple-touch-icon`, and it composites whatever
          transparency the image has onto BLACK — so every mark in this repo is a transparent
          glyph and a naive export of one is that glyph on black, i.e. a dark square. The three
          PNGs beside `icon.svg` (`apple-touch-icon.png` 180, `icon-192.png`, `icon-512.png`)
          are rasterised from it onto a FULL-BLEED opaque plate, with the mark inset to 72% of
          the canvas so it clears the extreme edges and stays inside Android's maskable safe
          circle.
          The plate colour is a per-app decision and the reason it is not shared: it is the
          app's own canvas (`--aurora-gradient-1`, the same value as `theme-color` below)
          wherever the mark's colours clear the contrast floor against it, and neutral white
          where they do not — a mark drawn in the canvas's own blue family measures under 3:1
          on it. Sample the rendered pixels when regenerating; `getComputedStyle` and a glance
          both fail at this.
          Two things not to do: do not pre-round the corners or add a gloss — iOS masks and
          shades it itself — and do not regenerate one size alone, since all three come from
          `icon.svg` and drift silently if they disagree.
        */}
        <link rel="apple-touch-icon" href={asset('assets/icons/apple-touch-icon.png')} />
        {/*
          The manifest carries the 192/512 icons and `display: standalone`, which iOS honours
          from 16.4 — an installed copy therefore opens with no browser chrome, which is the
          mode `viewport-fit=cover` above and every `env(safe-area-inset-*)` in the stylesheet
          are already written for.
          Its icon `src`s are RELATIVE to the manifest's own URL rather than root-absolute, and
          that is load-bearing: a file in `public/` is copied to `dist/` verbatim, so nothing
          rebases a `/…` inside it for a `VITE_BASE=/repo/` build the way Vite rebases a
          root-absolute `href` in CSS or in a real `index.html`. A relative path resolves
          against the manifest and follows the base for free.
        */}
        <link rel="manifest" href={asset('manifest.webmanifest')} />
        {/*
          The label under the home-screen icon. Without it iOS falls back to the document
          title, which a route is free to change through `@solidjs/meta` — so the icon would
          be named after whichever page happened to be open when it was added.
        */}
        <meta name="apple-mobile-web-app-title" content={APP_NAME} />
        {/*
          The icon font, preloaded — the one font this app has, and a missing one does not
          degrade: icons are a TEXT CHILD, so a face that fails to load renders the word
          `dashboard` where a glyph belongs (measured at 113px wide against 24px). Worth
          preloading rather than trusting the stylesheet to pull it, because
          `document.fonts.check()` returns true for a family whose `src` 404s, so nothing in
          the app would notice.

          The NAME comes from `ICON_FONT`, generated, because the file is cut to this app's
          own glyph set and named by the hash of the result — see
          `scripts/subset-icons.py`. Writing the URL by hand here is what it replaced, and
          the cost of that was measured on a sibling app: a fixed filename meant a browser
          holding yesterday's font kept rendering the WORD for a newly added icon.
        */}
        <link
          rel="preload"
          href={asset(`assets/fonts/${ICON_FONT.file}`)}
          as="font"
          type="font/woff2"
          crossorigin="anonymous"
        />
        <title>{APP_NAME}</title>
        <script innerHTML={THEME_BOOT} />
        <style innerHTML={BOOT_CSS} />
        <HydrationScript />
      </head>
      <body class="aurora text-text-primary">
        {/* `role="status"` so the watchdog's message is announced when it replaces the
            disc. `hidden` until the 200ms reveal — see BOOT_JS. */}
        <div id="boot" role="status" aria-label="Loading" hidden>
          <div class="disc" />
          <noscript>
            <div class="failed">
              This console is a single-page application and needs JavaScript enabled.
            </div>
          </noscript>
        </div>
        {props.children}
        <script innerHTML={BOOT_JS} />
      </body>
    </html>
  );
}
