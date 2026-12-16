// Reference ("oracle") Jest suite for tfOrderTable. Written with knowledge of the defect
// manifest; used only to validate the harness, never as an experiment condition.
import { createElement } from 'lwc';
import TfOrderTable from 'c/tfOrderTable';
import getOrders from '@salesforce/apex/TfOrderController.getOrders';

jest.mock(
    '@salesforce/apex/TfOrderController.getOrders',
    () => {
        const { createApexTestWireAdapter } = require('@salesforce/sfdx-lwc-jest');
        return { default: createApexTestWireAdapter(jest.fn()) };
    },
    { virtual: true }
);

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function mount() {
    const el = createElement('c-tf-order-table', { is: TfOrderTable });
    document.body.appendChild(el);
    return el;
}

afterEach(() => {
    while (document.body.firstChild) {
        document.body.removeChild(document.body.firstChild);
    }
    jest.clearAllMocks();
});

describe('tfOrderTable (reference)', () => {
    it('offers tier options as { label, value } objects, defaulting to All', () => {
        const el = mount();
        const cb = el.shadowRoot.querySelector('lightning-combobox');
        expect(cb.options).toEqual([
            { label: 'All', value: '' },
            { label: 'Bronze', value: 'Bronze' },
            { label: 'Silver', value: 'Silver' },
            { label: 'Gold', value: 'Gold' }
        ]);
        expect(cb.value).toBe('');
    });

    it('renders loaded rows and sums the amounts (missing amount counts as 0)', async () => {
        const el = mount();
        getOrders.emit([
            { Id: 'a1', Name: 'A', Amount__c: 100 },
            { Id: 'a2', Name: 'B' }
        ]);
        await flush();
        expect(el.shadowRoot.querySelector('lightning-datatable').data).toHaveLength(2);
        expect(el.shadowRoot.querySelector('.total').textContent).toBe('Total: 100');
    });

    it('shows Total: 0 and no table when no orders are returned', async () => {
        const el = mount();
        getOrders.emit([]);
        await flush();
        expect(el.shadowRoot.querySelector('lightning-datatable')).toBeNull();
        expect(el.shadowRoot.querySelector('.total').textContent).toBe('Total: 0');
    });

    it('shows the wire error message', async () => {
        const el = mount();
        getOrders.error({ message: 'Boom' });
        await flush();
        expect(el.shadowRoot.querySelector('.error-message').textContent).toBe('Boom');
    });

    it('re-queries with the selected tier', async () => {
        const el = mount();
        el.shadowRoot.querySelector('lightning-combobox').dispatchEvent(new CustomEvent('change', { detail: { value: 'Gold' } }));
        await flush();
        expect(getOrders.getLastConfig()).toEqual({ tier: 'Gold' });
    });
});
