# API key options in the component libraries — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps
> use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let `liturgy-components-js` send a public client key and `liturgy-components-php` send a secret project key, so both keep working once the API requires keys (v6).

**Architecture:** In the JS library the key belongs to the API base (`ApiBase`), because the base makes the `/calendars` request that every client shares; `ApiClient.init()` passes
it through, every request the base or a client makes carries it as the `client_key` query parameter, and `PathBuilder`'s button (which opens the address) carries it while the
address it displays does not. In the PHP library an `ApiKeyHttpClient` decorator adds `X-Api-Key` to every request the `ApiClient` singleton's HTTP client makes.

**Tech Stack:** JS: ES2022 modules, Jest 30 (`yarn test`), JSDoc types checked by `tsc` (`yarn compile`). PHP: PHP 8.1+, PHPUnit, PHPStan, phpcs.

**Spec:** `LiturgicalCalendarAPI/docs/superpowers/specs/2026-12-17-required-api-keys-design.md`, sections "Component libraries", "What counts as a key" and "Client keys without
`Origin`". Step 2 of its "Order of work".

## Global Constraints

- JS repo `Liturgical-Calendar/liturgy-components-js`, PHP repo `Liturgical-Calendar/liturgy-components-php`: branch from `main`, PRs target `main`.
- The client key is sent as the query parameter `client_key`; the project key as the header `X-Api-Key`. Nothing else (the `api_key` query parameter is removed in v6).
- A client key has the form `/^litclient_(live|test)_[0-9a-f]{64}$/`. The JS library refuses anything else with an `Error` naming the option, so a secret `litcal_…` key is never
  put in a page (JS #94).
- The JS documentation says the client key is public and a secret key must never be put there.
- Calendar subscription addresses (`SubscriptionBuilder`, `SubscriptionUrl`) never carry a key.
- This plan does NOT change the default API address (`/api/dev`) and does NOT build a default key into the library: both happen in the release published right after API v6.0 (spec:
  "Default address", "The key is built into each release"). The pre-releases are tested with the address and key set by hand.
- The PHP library ships no key; `apiKey` comes from the developer.
- Version bumps: JS `2.12.0` (minor), PHP `4.3.0` (minor). Publishing a pre-release is done by the maintainer, not by a task.
- Never skip git hooks; signed commits.

## Review Focus

1. Two `ApiClient.init()` calls for the same address with different client keys: the second must reject (two keys on one shared base would make the `/calendars` request ambiguous),
   while a second call with the same key, or with none, reuses the base. Pinned in Task 1.
2. An address that already has a query string (`…/calendar?year=2026`) must get `&client_key=`, not a second `?`. Pinned in Task 1 (`ApiBase#withKey`).
3. The base's response cache must not serve a response fetched without the key to a request with it, or the reverse: the key is fixed per base, so it cannot change after the first
   request. Pinned in Task 1 by the rejection in item 1.
4. The PHP decorator must not overwrite an `X-Api-Key` a caller passed explicitly for one request, and must not add an empty header when `apiKey` is `''`. Pinned in Task 3.
5. The PHP `CachingHttpClient` must not cache by a key that includes the secret header value in a way that leaks it into cache file names in plain text. Checked in Task 3 (assert
   the cache key does not contain the key).

---

### Task 1: `clientKey` on the API base and client (JS)

**Files:**

- Modify: `src/ApiClient/ApiBase.js` (constructor, `resolve()`, `load()`; new getter and method)
- Modify: `src/ApiClient/ApiClient.js` (`init()`, the three calendar `fetch` calls at about lines 749, 927, 1102)
- Modify: `src/typedefs.js` if `ApiClient.init` options need a typedef
- Test: `src/__tests__/ApiClientClientKey.test.js` (new)

**Interfaces:**

- Produces:
  - `ApiClient.init(url = null, { clientKey = null } = {}): Promise<ApiClient>`
  - `ApiBase.resolve(url = ApiBase.DEFAULT_URL, { clientKey = null } = {}): ApiBase`
  - `ApiBase#clientKey: string|null` (getter)
  - `ApiBase#withKey(url: string): string` — returns `url` with `client_key=<key>` appended (`?` or `&`), or `url` unchanged when the base has no key.
  - `ApiBase.CLIENT_KEY_PATTERN: RegExp` = `/^litclient_(live|test)_[0-9a-f]{64}$/`

- [ ] **Step 1: Write the failing tests** in `src/__tests__/ApiClientClientKey.test.js`, using the existing tests' `fetch` mock pattern (see `ApiClientMultiBase.test.js`) and
      `ApiBase.reset()` in `beforeEach`:

```js
const KEY = 'litclient_test_' + 'a'.repeat(64);
const OTHER = 'litclient_test_' + 'b'.repeat(64);

test('the /calendars request carries the client key', async () => {
    await ApiClient.init('https://api.example/api/dev', { clientKey: KEY });
    expect(fetch.mock.calls[0][0]).toBe(`https://api.example/api/dev/calendars?client_key=${KEY}`);
});
test('a calendar request carries the client key', async () => {
    const client = await ApiClient.init('https://api.example/api/dev', { clientKey: KEY });
    await client.fetchCalendar();               // the general calendar path
    expect(fetch.mock.calls.at(-1)[0]).toMatch(new RegExp(`[?&]client_key=${KEY}$`));
});
test('nation and diocese requests carry the client key', /* same, fetchNationalCalendar('IT'), fetchDiocesanCalendar(<an id from the fixture>) */);
test('no key: addresses are unchanged', async () => {
    await ApiClient.init('https://api.example/api/dev');
    expect(fetch.mock.calls[0][0]).toBe('https://api.example/api/dev/calendars');
});
test('withKey appends with & when the address has a query', () => {
    const base = ApiBase.resolve('https://api.example/api/dev', { clientKey: KEY });
    expect(base.withKey('https://api.example/api/dev/calendar?year=2026')).toBe(`https://api.example/api/dev/calendar?year=2026&client_key=${KEY}`);
});
test('a secret key is refused', () => {
    expect(() => ApiBase.resolve('https://api.example/api/dev', { clientKey: 'litcal_live_' + 'c'.repeat(32) })).toThrow(/clientKey/);
});
test('a second key for the same address is refused', async () => {
    await ApiClient.init('https://api.example/api/dev', { clientKey: KEY });
    await expect(ApiClient.init('https://api.example/api/dev', { clientKey: OTHER })).rejects.toThrow(/clientKey/);
});
test('the same key, or none, reuses the base', async () => {
    const a = await ApiClient.init('https://api.example/api/dev', { clientKey: KEY });
    const b = await ApiClient.init('https://api.example/api/dev', { clientKey: KEY });
    const c = await ApiClient.init('https://api.example/api/dev');
    expect(b.base).toBe(a.base); expect(c.base).toBe(a.base); expect(c.base.clientKey).toBe(KEY);
});
test('a key added to a base registered without one is refused once that base has loaded', /* resolve without key, load(), then resolve with KEY → throws */);
```

Use the method names the existing tests use to trigger each of the three calendar requests; if they differ from the placeholders above, use the real ones.

- [ ] **Step 2: Run them to verify they fail**

Run: `yarn test src/__tests__/ApiClientClientKey.test.js`
Expected: FAIL (`init` ignores the second argument; `withKey` is not a function).

- [ ] **Step 3: Implement**
  - `ApiBase`: a private `#clientKey = null`. `resolve(url, { clientKey })`: validate a non-null key against `CLIENT_KEY_PATTERN` (throw `Error('ApiBase: clientKey must be a public
client key (litclient_live_… or litclient_test_…); a secret key must never be sent from a web page.')`); on an existing base, if it has a different non-null key throw `Error`
    naming `clientKey` and both being different; if it has none and is unloaded with no request in flight, set it; if it has none but has loaded or is loading, throw (Review Focus
    3). `load()` fetches `this.withKey(\`${url}/calendars\`)`.
  - `ApiClient.init(url, options)`: pass `options.clientKey` to `ApiBase.resolve`; the three `fetch(requestUrl, …)` calls use `this.#base.withKey(requestUrl)`.
  - Keep the existing JSDoc style; document the option on `init()` with the public-key warning.

- [ ] **Step 4: Run the tests**

Run: `yarn test`
Expected: all pass, including the existing suites (the default path adds nothing).

- [ ] **Step 5: Commit** — `feat(api-client): send a client key with every request`

### Task 2: `PathBuilder` opens the address with the key; docs and version (JS)

**Files:**

- Modify: `src/PathBuilder/PathBuilder.js` (line ~255, the button `href`)
- Modify: `docs/api-client.md`, `docs/path-builder.md`, `README.md`, `CHANGELOG.md` (if present; otherwise the README's changelog section)
- Modify: `package.json` and `src/Version.js` → `2.12.0`
- Test: extend `src/__tests__/ApiExplorer.test.js` or add `src/__tests__/PathBuilderClientKey.test.js`

**Interfaces:**

- Consumes: `ApiBase#withKey(url)` from Task 1.

- [ ] **Step 1: Write the failing test**: with a base resolved with `KEY`, after the path updates, the code element's text is the address without `client_key`, and the button's
      `href` is the same address with `client_key=KEY` appended. With no key, both are the same address.
- [ ] **Step 2: Run it to verify it fails** — `yarn test src/__tests__/PathBuilderClientKey.test.js` → FAIL.
- [ ] **Step 3: Implement**: the button `href` becomes `this.#base.withKey(finalPath)`; the displayed text stays `finalPath`. Add a test that `SubscriptionUrl`'s address never
      contains `client_key` even when the base has a key (it must not change).
- [ ] **Step 4: Docs.** In `docs/api-client.md` and the README: the `clientKey` option, that it is public by design and is recorded per website, that a secret project key
      (`litcal_…`) must never be used in a page, how to get one (the developer dashboard), and that subscription addresses need no key. In `docs/path-builder.md`: the shown address
      has no key; the button adds it. Bump the version in `package.json` and `src/Version.js`; changelog entry under 2.12.0.
- [ ] **Step 5: Run** `yarn test && yarn compile && yarn lint` (whichever of these `package.json` defines) — all pass.
- [ ] **Step 6: Commit** — `feat(path-builder): open the API address with the client key` and `docs: client keys; 2.12.0`

### Task 3: `apiKey` option (PHP)

**Files (repo `liturgy-components-php`, branch `feat/api-key`):**

- Create: `src/Http/ApiKeyHttpClient.php`
- Modify: `src/ApiClient.php` (config array, constructor, docblocks)
- Modify: `README.md`, `CHANGELOG.md` (or equivalent), version where the package records it
- Test: `tests/Http/ApiKeyHttpClientTest.php`, extend the `ApiClient` tests

**Interfaces:**

- Produces:
  - `final class ApiKeyHttpClient implements HttpClientInterface` — `__construct(HttpClientInterface $client, string $apiKey)`; `get()` and `post()` add `X-Api-Key: $apiKey` unless
    `$headers` already has an `X-Api-Key` (case-insensitive), then delegate.
  - `ApiClient::getInstance(['apiKey' => string|null, …])`: when `apiKey` is a non-empty string, the client's HTTP client (given or built) is wrapped in `ApiKeyHttpClient` as the
    outermost layer.
  - `ApiClient::defaultApiKey(): ?string` reads `LITCAL_API_KEY` from the environment like `defaultApiUrl()` reads `LITCAL_API_URL`; `getInstance()` uses it when `apiKey` is not
    passed.

- [ ] **Step 1: Write the failing tests**: the decorator adds the header on `get` and `post`; it keeps a caller's own `X-Api-Key`/`x-api-key`; `ApiClient` with `apiKey` sends the
      header on a metadata request and a calendar request (use the fake HTTP client the existing tests use); `apiKey => ''` sends none; with `LITCAL_API_KEY` set and no `apiKey`
      option the header is sent (restore the env in `tearDown`); a `CachingHttpClient` wrapped inside does not put the key's value in its cache key (Review Focus 5 — read how it
      builds the key and assert on it).
- [ ] **Step 2: Run them to verify they fail** — `composer test-filter ApiKeyHttpClient` → FAIL.
- [ ] **Step 3: Implement** the decorator and the option. Docblocks: the key is secret and server-side only; never print it into a page.
- [ ] **Step 4: Docs and version.** README: how to pass `apiKey` (or set `LITCAL_API_KEY`), that it is a project key from the developer dashboard, and that keys are required from
      API v6. Changelog 4.3.0.
- [ ] **Step 5: Run** `composer test && composer analyse && composer lint && composer lint:md` — all pass.
- [ ] **Step 6: Commit** — `feat(api-client): send a project key with every request`

### Task 4: Pull requests

- [ ] Push `feat/client-key` (JS) and `feat/api-key` (PHP) and open one PR in each repository against `main`, each body ending with the attribution lines; follow the CodeRabbit
      review loop. Do not publish packages or tag releases: the maintainer decides when to publish `2.12.0-rc.1` / `4.3.0-RC1`.
