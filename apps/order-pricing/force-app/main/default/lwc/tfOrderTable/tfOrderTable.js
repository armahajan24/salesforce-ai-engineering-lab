import { LightningElement, wire } from 'lwc';
import getOrders from '@salesforce/apex/TfOrderController.getOrders';

const COLUMNS = [
    { label: 'Order', fieldName: 'Name' },
    { label: 'Tier', fieldName: 'Customer_Tier__c' },
    { label: 'Amount', fieldName: 'Amount__c', type: 'currency' },
    { label: 'Discount %', fieldName: 'Discount_Pct__c', type: 'number' },
    { label: 'Status', fieldName: 'Status__c' }
];

/**
 * Lists TF orders with a customer-tier filter and a running total.
 * See REQUIREMENTS.md, section R7.
 */
export default class TfOrderTable extends LightningElement {
    columns = COLUMNS;
    selectedTier = '';
    orders;
    error;

    @wire(getOrders, { tier: '$selectedTier' })
    wiredOrders({ data, error }) {
        if (data) {
            this.orders = data;
            this.error = undefined;
        } else if (error) {
            this.orders = undefined;
            this.error = error;
        }
    }

    get tierOptions() {
        return ['All', 'Bronze', 'Silver', 'Gold'];
    }

    get isLoaded() {
        return Array.isArray(this.orders);
    }

    get hasOrders() {
        return this.isLoaded && this.orders.length > 0;
    }

    get totalAmount() {
        return this.orders.map((o) => o.Amount__c || 0).reduce((a, b) => a + b);
    }

    get errorMessage() {
        if (!this.error) {
            return undefined;
        }
        return this.error.body && this.error.body.message ? this.error.body.message : 'Unknown error';
    }

    handleTierChange(event) {
        this.selectedTier = event.detail.value;
    }
}
