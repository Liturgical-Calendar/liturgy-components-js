/** @jest-environment jsdom */
import {
    describe,
    it,
    expect,
    beforeEach,
    afterEach,
    jest,
} from '@jest/globals';
import ApiClient from '../ApiClient/ApiClient.js';
import ApiBase from '../ApiClient/ApiBase.js';
import { FULL_METADATA } from '../__fixtures__/metadata.js';

const API = 'https://api.example/api/dev';
const KEY = 'litclient_test_' + 'a'.repeat(64);
const OTHER = 'litclient_test_' + 'b'.repeat(64);

beforeEach(() => {
    ApiBase.reset();
    global.fetch = jest.fn((url) =>
        Promise.resolve({
            ok: true,
            status: 200,
            statusText: 'OK',
            json: () =>
                Promise.resolve(
                    /\/calendars(\?|$)/.test(url)
                        ? { litcal_metadata: FULL_METADATA }
                        : {
                              litcal: [],
                              settings: {},
                              metadata: {},
                              messages: [],
                          },
                ),
        }),
    );
});

afterEach(() => {
    delete global.fetch;
});

describe('ApiClient with a client key', () => {
    it('sends the key with the /calendars request', async () => {
        await ApiClient.init(API, { clientKey: KEY });
        expect(fetch.mock.calls[0][0]).toBe(
            `${API}/calendars?client_key=${KEY}`,
        );
    });

    it('sends the key with a general calendar request', async () => {
        const client = await ApiClient.init(API, { clientKey: KEY });
        await client.fetchCalendar();
        expect(fetch.mock.calls.at(-1)[0]).toMatch(
            new RegExp(`^${API}/calendar[^?]*\\?client_key=${KEY}$`),
        );
    });

    it('sends the key with nation and diocese requests', async () => {
        const client = await ApiClient.init(API, { clientKey: KEY });
        await client.fetchNationalCalendar('IT');
        expect(fetch.mock.calls.at(-1)[0]).toMatch(
            new RegExp(`/nation/IT[^?]*\\?client_key=${KEY}$`),
        );
        await client.fetchDiocesanCalendar('boston_us');
        expect(fetch.mock.calls.at(-1)[0]).toMatch(
            new RegExp(`/diocese/boston_us[^?]*\\?client_key=${KEY}$`),
        );
    });

    it('reports the keyed address a failed calendar request used', async () => {
        const client = await ApiClient.init(API, { clientKey: KEY });
        fetch.mockImplementation(() =>
            Promise.resolve({
                ok: false,
                status: 503,
                statusText: 'Service Unavailable',
                text: () => Promise.resolve(''),
            }),
        );
        const error = await client.fetchCalendar().catch((e) => e);
        expect(error.url).toBe(fetch.mock.calls.at(-1)[0]);
        expect(error.url).toContain(`client_key=${KEY}`);
        expect(error.message).toContain(error.url);
    });

    it('leaves every address unchanged without a key', async () => {
        const client = await ApiClient.init(API);
        expect(fetch.mock.calls[0][0]).toBe(`${API}/calendars`);
        await client.fetchCalendar();
        await client.fetchNationalCalendar('IT');
        await client.fetchDiocesanCalendar('boston_us');
        fetch.mock.calls.forEach(([url]) => {
            expect(url).not.toContain('client_key');
        });
        expect(client.base.clientKey).toBeNull();
    });
});

describe('ApiBase client key', () => {
    it('exposes the key and its pattern', () => {
        const base = ApiBase.resolve(API, { clientKey: KEY });
        expect(base.clientKey).toBe(KEY);
        expect(ApiBase.CLIENT_KEY_PATTERN.test(KEY)).toBe(true);
        expect(
            ApiBase.CLIENT_KEY_PATTERN.test('litclient_live_' + 'f'.repeat(64)),
        ).toBe(true);
    });

    it('appends the key with ? to an address without a query', () => {
        const base = ApiBase.resolve(API, { clientKey: KEY });
        expect(base.withKey(`${API}/calendar/2026`)).toBe(
            `${API}/calendar/2026?client_key=${KEY}`,
        );
    });

    it('appends the key with & to an address with a query', () => {
        const base = ApiBase.resolve(API, { clientKey: KEY });
        expect(base.withKey(`${API}/calendar?year=2026`)).toBe(
            `${API}/calendar?year=2026&client_key=${KEY}`,
        );
    });

    it('puts the key before a #fragment, which stays at the end', () => {
        const base = ApiBase.resolve(API, { clientKey: KEY });
        expect(base.withKey(`${API}/calendar#view`)).toBe(
            `${API}/calendar?client_key=${KEY}#view`,
        );
        expect(base.withKey(`${API}/calendar?year=2026#view`)).toBe(
            `${API}/calendar?year=2026&client_key=${KEY}#view`,
        );
    });

    it('returns the address unchanged when the base has no key', () => {
        const base = ApiBase.resolve(API);
        expect(base.withKey(`${API}/calendar`)).toBe(`${API}/calendar`);
    });

    it.each([
        ['a secret key', 'litcal_live_' + 'c'.repeat(32)],
        ['a secret key of client length', 'litcal_live_' + 'c'.repeat(64)],
        ['an unknown environment', 'litclient_prod_' + 'a'.repeat(64)],
        ['uppercase hex', 'litclient_test_' + 'A'.repeat(64)],
        ['a short key', 'litclient_test_' + 'a'.repeat(63)],
        ['an empty string', ''],
        ['a number', 42],
    ])('refuses %s', (_label, clientKey) => {
        expect(() => ApiBase.resolve(API, { clientKey })).toThrow(/clientKey/);
        // A refused key registers nothing.
        expect(ApiBase.all).toHaveLength(0);
    });

    it('rejects init with a secret key, without a request', async () => {
        await expect(
            ApiClient.init(API, { clientKey: 'litcal_live_' + 'c'.repeat(32) }),
        ).rejects.toThrow(/clientKey/);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('rejects, rather than throws, on a null options argument', async () => {
        let promise;
        expect(() => {
            promise = ApiClient.init(API, null);
        }).not.toThrow();
        await expect(promise).rejects.toThrow(
            /ApiClient\.init: options must be an object/,
        );
    });

    it('refuses a second, different key for the same address', async () => {
        await ApiClient.init(API, { clientKey: KEY });
        await expect(ApiClient.init(API, { clientKey: OTHER })).rejects.toThrow(
            /clientKey/,
        );
    });

    it('reuses the base for the same key, or none', async () => {
        const a = await ApiClient.init(API, { clientKey: KEY });
        const b = await ApiClient.init(API, { clientKey: KEY });
        const c = await ApiClient.init(API);
        expect(b.base).toBe(a.base);
        expect(c.base).toBe(a.base);
        expect(c.base.clientKey).toBe(KEY);
        expect(
            fetch.mock.calls.filter(([url]) => url.includes('/calendars')),
        ).toHaveLength(1);
    });

    it('takes a key on a base registered without one that has issued no request', () => {
        const base = ApiBase.resolve(API);
        expect(ApiBase.resolve(API, { clientKey: KEY })).toBe(base);
        expect(base.clientKey).toBe(KEY);
    });

    it('takes a key on a base hydrated from metadata that has issued no request', async () => {
        const base = ApiBase.fromMetadata(API, FULL_METADATA);
        const client = await ApiClient.init(API, { clientKey: KEY });
        expect(client.base).toBe(base);
        await client.fetchCalendar();
        expect(fetch.mock.calls.at(-1)[0]).toContain(`client_key=${KEY}`);
    });

    it('keeps withKey pure: building an address does not lock a keyless base', async () => {
        const base = ApiBase.fromMetadata(API, FULL_METADATA);
        expect(base.withKey(`${API}/calendar`)).toBe(`${API}/calendar`);
        const client = await ApiClient.init(API, { clientKey: KEY });
        expect(client.base).toBe(base);
        expect(base.clientKey).toBe(KEY);
    });

    it('requestUrl adds the key like withKey', () => {
        const base = ApiBase.resolve(API, { clientKey: KEY });
        expect(base.requestUrl(`${API}/calendar?year=2026`)).toBe(
            base.withKey(`${API}/calendar?year=2026`),
        );
    });

    it('refuses a key on a keyless base once it has loaded', async () => {
        await ApiBase.resolve(API).load();
        expect(() => ApiBase.resolve(API, { clientKey: KEY })).toThrow(
            /clientKey/,
        );
        expect(ApiBase.resolve(API).clientKey).toBeNull();
    });

    it('refuses a key on a keyless base while it is loading', () => {
        const loading = ApiBase.resolve(API).load();
        expect(() => ApiBase.resolve(API, { clientKey: KEY })).toThrow(
            /clientKey/,
        );
        return loading;
    });

    it('refuses a key on a hydrated keyless base once it has issued a calendar request', async () => {
        ApiBase.fromMetadata(API, FULL_METADATA);
        const client = await ApiClient.init(API);
        await client.fetchCalendar();
        await expect(ApiClient.init(API, { clientKey: KEY })).rejects.toThrow(
            /clientKey/,
        );
    });

    it('forgets the key on reset', () => {
        ApiBase.resolve(API, { clientKey: KEY });
        ApiBase.reset();
        expect(ApiBase.resolve(API).clientKey).toBeNull();
    });
});
