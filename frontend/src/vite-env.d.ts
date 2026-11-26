/// <reference types="vite/client" />
/**
 * The generated route table's types.
 *
 * `fileRoutes({ types: true })` rewrites `file-routes.d.ts` at the project root whenever
 * a file under `src/routes/` appears or disappears, emitting the route list as a LITERAL
 * TUPLE — which is what makes `paths.settings(section, panel)` in `src/router.ts` a typed
 * builder rather than a string concatenation. It is referenced here, and named in
 * `tsconfig.json`'s `include`, because nothing in `src/` imports it.
 */
/// <reference types="../file-routes.d.ts" />

/**
 * Injected by `define` in vite.config.ts — a per-build stamp appended to the locale
 * fetch URL. Declared here because `define` performs a text substitution and so
 * gives TypeScript nothing to infer from.
 */
declare const __BUILD_ID__: string;

/**
 * The same device for `public/mock/`, keyed to that directory's content.
 *
 * Two stamps rather than one, deliberately: editing a translation should not bust the
 * cache of every fixture, and editing a fixture should not bust every locale
 * catalogue. They are independent bodies of content that happen to share a caching
 * problem.
 */
declare const __MOCK_ID__: string;
