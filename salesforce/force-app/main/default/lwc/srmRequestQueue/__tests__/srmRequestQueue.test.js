import { createElement } from 'lwc';
import SrmRequestQueue from 'c/srmRequestQueue';
import getOpenRequests from '@salesforce/apex/SrmRequestController.getOpenRequests';

jest.mock(
    '@salesforce/apex/SrmRequestController.getOpenRequests',
    () => {
        const { createApexTestWireAdapter } = require('@salesforce/sfdx-lwc-jest');
        return { default: createApexTestWireAdapter(jest.fn()) };
    },
    { virtual: true }
);

const HOUR = 3600000;
const row = (Id, dueInHours) => ({
    Id,
    Subject__c: `Subject ${Id}`,
    Priority__c: 'High',
    ...(dueInHours === null ? {} : { Due_At__c: new Date(Date.now() + dueInHours * HOUR).toISOString() })
});

describe('c-srm-request-queue', () => {
    let element;
    beforeEach(() => {
        element = createElement('c-srm-request-queue', { is: SrmRequestQueue });
        document.body.appendChild(element);
    });
    afterEach(() => document.body.removeChild(element));
    const text = (selector) => element.shadowRoot.querySelector(selector)?.textContent;

    it('flags only requests whose due date has passed', async () => {
        getOpenRequests.emit([row('late', -1), row('later', 5), row('none', null)]);
        await Promise.resolve();
        const flagged = [...element.shadowRoot.querySelectorAll('li')].filter((li) => li.querySelector('.overdue')).map((li) => li.dataset.id);
        expect(flagged).toEqual(['late']);
        expect(text('.summary')).toBe('3 open, 1 overdue');
    });

    it('shows an empty state instead of a blank card', async () => {
        getOpenRequests.emit([]);
        await Promise.resolve();
        expect(text('.empty')).toBe('No open requests.');
        expect(element.shadowRoot.querySelector('ul')).toBeNull();
    });

    it('shows the server message when loading fails, and recovers', async () => {
        getOpenRequests.error({ message: 'No access to service requests' });
        await Promise.resolve();
        expect(text('.error')).toBe('No access to service requests');
        getOpenRequests.emit([row('a', 1)]);
        await Promise.resolve();
        expect(text('.error')).toBeUndefined();
        expect(element.shadowRoot.querySelectorAll('li')).toHaveLength(1);
    });

    it('reloads with the selected priority', async () => {
        element.shadowRoot.querySelector('lightning-combobox').dispatchEvent(new CustomEvent('change', { detail: { value: 'Critical' } }));
        await Promise.resolve();
        expect(getOpenRequests.getLastConfig()).toEqual({ priority: 'Critical' });
    });
});
