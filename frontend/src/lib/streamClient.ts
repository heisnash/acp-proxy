import type { StreamError, StreamQueryRequest, StreamQueryResponse } from './stream';

/**
 * The transport — Connect unary over POST.
 *
 * Connect's unary protocol is deliberately plain HTTP: `POST /<package>.<Service>/<Method>`
 * with a JSON body and a JSON response, no framing and no grpc-web envelope. That is why
 * this file is thirty lines of `fetch` rather than a generated client, and why the same
 * calls reach a real Connect server unchanged.
 *
 * Errors come back as `{ code, message }` with a non-2xx status. `code` is a Connect error
 * code (`not_found`, `invalid_argument`, `permission_denied`, `internal`) — a string, not
 * an HTTP number, because the set is smaller and stable across transports.
 */

/**
 * Base path for every service.
 *
 * Two independent reasons for the two halves of this string, and v1's comment here
 * conflated them — worth stating correctly, because the wrong version of it makes the
 * `mock/` segment look like it controls Service Worker scope:
 *
 *   · **`mock/` is a URL NAMESPACE.** `src/mocks/handlers.ts` matches on it, so dropping
 *     it means no handler matches, the request goes to the network, the SPA fallback
 *     answers `200 text/html`, and `rpc` below reports `unimplemented` for every panel on
 *     every page. It also means the URLs say out loud which backend you are talking to,
 *     which is the point of keeping it once a real one exists.
 *   · **`BASE_URL` is what keeps the app inside the worker's SCOPE.** Scope is decided by
 *     where the worker SCRIPT is served from, and `src/mocks/browser.ts` registers it at
 *     `${BASE_URL}mockServiceWorker.js` — the build hoists it there out of `public/mock/`
 *     for exactly this reason. A domain-absolute `/mock/…` here would be a request from a
 *     page the worker does not control the moment the app is hosted anywhere but the root.
 *
 * `BASE_URL` always ends in `/` and `method` never begins with one, so they concatenate
 * directly — no join helper, and no doubled slash.
 */
const RPC_BASE = `${import.meta.env.BASE_URL}mock/`;

/**
 * The language the server should answer in, as an `Accept-Language` header.
 *
 * ── Why this is a registered accessor and not an import ───────────────────────
 *
 * Same rule as `lib/translate.ts`: `lib/` must compile in a project with no `stores/i18n`
 * and no `@/` alias at all. So the app registers its locale accessor once at boot and this
 * module stays dependency-free. An app that registers nothing gets `en`, which is the
 * correct answer for a console with one language rather than a degraded one.
 *
 * It is an ACCESSOR, not a value, and in v2 that matters MORE than it did in v1.
 * `createStreamQuery` reads it inside the `createMemo` that issues the request, so the
 * language is a tracked dependency of every open query and switching it re-issues them
 * all. A registered string would have frozen the language at boot — the same failure as a
 * module-level array of labels, which this repo has hit three times.
 */
let languageAccessor: () => string = () => 'en';

/** Call once at boot, before anything queries. See `src/App.tsx`. */
export const setStreamLanguage = (fn: () => string): void => {
  languageAccessor = fn;
};

export const streamLanguage = (): string => languageAccessor();

/** Thrown by `streamQuery`/`unaryGet`. Carries the Connect code, not the status. */
export class RpcError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'RpcError';
    this.code = code;
  }
}

/**
 * POST a request to one Connect method and return its response.
 *
 * `method` is the fully-qualified name without a leading slash, exactly as it appears in a
 * proto: `design.v1.Collection/Query`. Passing the whole name rather than a service and a
 * method separately keeps call sites greppable — searching for `design.v1.Collection`
 * finds every caller and the handler that answers them.
 *
 * No leading slash on `method`, because `RPC_BASE` supplies the trailing one. A slash in
 * both places yields `//design.v1.…`, which the browser resolves as a PROTOCOL-RELATIVE
 * URL — a different origin — and the request leaves the site entirely.
 *
 * ── What this returns, in v2 terms ───────────────────────────────────────────
 *
 * A plain `Promise`, and that is now the whole integration story: v2 makes async a
 * first-class citizen of the reactive graph, so a `createMemo` that returns this promise IS
 * the resource. Nothing here needs to know about Solid, there is no `createResource` to
 * hand it to, and a `throw` below surfaces at the memo's read site — where `<Loading>`
 * suspends on it and an error boundary catches it.
 */
async function rpc<Req, Res>(method: string, body: Req): Promise<Res> {
  const res = await fetch(`${RPC_BASE}${method}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      // Read at call time, so a locale switch affects the next request.
      'accept-language': streamLanguage(),
    },
    body: JSON.stringify(body),
  });

  // Parse before checking `ok`: a Connect error carries its detail in the BODY, and reading
  // only the status turns "the tenant has no such collection" into a bare 404 the UI can
  // say nothing useful about.
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // A non-JSON body on a 200 is the SPA fallback answering — the same trap the locale
    // loader guards. It means the method is not being handled at all, which is a wiring
    // mistake and not a data condition, so it gets its own code rather than a parse error.
    throw new RpcError(
      'unimplemented',
      `${method} returned a non-JSON body (${res.status}). Is the mock worker running?`,
    );
  }

  if (!res.ok) {
    const err = parsed as Partial<StreamError> | null;
    throw new RpcError(err?.code ?? 'unknown', err?.message ?? `${method} failed (${res.status})`);
  }
  return parsed as Res;
}

/** Query one collection. The only call `createStreamQuery` makes. */
export const streamQuery = <T>(
  method: string,
  request: StreamQueryRequest,
): Promise<StreamQueryResponse<T>> =>
  rpc<StreamQueryRequest, StreamQueryResponse<T>>(method, request);

/**
 * Fetch a single object.
 *
 * Not everything is a collection. The signed-in user is one object, and forcing it through
 * `StreamQuery` would mean a `total: 1` response whose `data[0]` every caller has to
 * unwrap — a category error visible at every call site. Connect has unary methods for
 * exactly this, so the mock answers `design.v1.Profile/Get` the way a real server would.
 */
export const unaryGet = <T>(method: string): Promise<T> =>
  rpc<Record<string, never>, T>(method, {});
