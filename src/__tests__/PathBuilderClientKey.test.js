/** @jest-environment jsdom */
import { describe, it, expect, beforeEach } from '@jest/globals';
import ApiBase from '../ApiClient/ApiBase.js';
import ApiOptions from '../ApiOptions/ApiOptions.js';
import CalendarSelect from '../CalendarSelect/CalendarSelect.js';
import PathBuilder from '../PathBuilder/PathBuilder.js';
import RiteSelect from '../RiteSelect/RiteSelect.js';
import SubscriptionUrl from '../SubscriptionBuilder/SubscriptionUrl.js';
import { ApiOptionsFilter } from '../Enums.js';
import { FULL_METADATA } from '../__fixtures__/metadata.js';

const API_URL = 'http://localhost:8000';
const KEY = 'litclient_test_' + 'a'.repeat(64);

beforeEach(() => {
    ApiBase.reset();
    document.body.innerHTML = '';
});

/**
 * @param {string|null} clientKey - The key the base is resolved with, if any.
 * @returns {{pathBuilder: PathBuilder, apiOptions: ApiOptions, calendarSelect: CalendarSelect}}
 */
const build = (clientKey) => {
    ApiBase.resolve(API_URL, { clientKey });
    ApiBase.fromMetadata(API_URL, FULL_METADATA);
    const apiOptions = new ApiOptions('en');
    const calendarSelect = new CalendarSelect('en');
    const pathBuilder = new PathBuilder(apiOptions, calendarSelect);
    return { pathBuilder, apiOptions, calendarSelect };
};

const parts = (pathBuilder) => ({
    text: pathBuilder._domElement.querySelectorAll('code')[1].textContent,
    href: pathBuilder._domElement.querySelector('a').getAttribute('href'),
});

describe('PathBuilder with a client key', () => {
    it('shows the address without the key and opens it with the key', () => {
        const { pathBuilder } = build(KEY);
        const { text, href } = parts(pathBuilder);
        expect(text).not.toContain('client_key');
        expect(href).toBe(`${text}?client_key=${KEY}`);
    });

    it('appends the key with & when the address has a query string', () => {
        const { pathBuilder, apiOptions } = build(KEY);
        const yearType = apiOptions._yearTypeInput._domElement;
        yearType.value = 'CIVIL';
        yearType.dispatchEvent(new Event('change'));
        const { text, href } = parts(pathBuilder);
        expect(text).toContain('?');
        expect(text).not.toContain('client_key');
        expect(href).toBe(`${text}&client_key=${KEY}`);
    });

    it('shows and opens the same address when the base has no key', () => {
        const { pathBuilder } = build(null);
        const { text, href } = parts(pathBuilder);
        expect(href).toBe(text);
        expect(href).not.toContain('client_key');
    });
});

describe('SubscriptionUrl with a client key', () => {
    it('never carries the key', () => {
        ApiBase.resolve(API_URL, { clientKey: KEY });
        ApiBase.fromMetadata(API_URL, FULL_METADATA);
        const riteSelect = new RiteSelect('en');
        const calendarSelect = new CalendarSelect({
            locale: 'en',
            allowNull: true,
        });
        const apiOptions = new ApiOptions('en').filter(
            ApiOptionsFilter.LOCALE_ONLY,
        );
        apiOptions
            .linkToCalendarSelect(calendarSelect)
            .linkToRiteSelect(riteSelect);
        const url = new SubscriptionUrl(apiOptions, calendarSelect, riteSelect);
        expect(url.url).not.toContain('client_key');
        expect(url._domElement.textContent).not.toContain('client_key');
    });
});
