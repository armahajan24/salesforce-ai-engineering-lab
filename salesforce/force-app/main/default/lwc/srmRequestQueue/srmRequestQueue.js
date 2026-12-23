import { LightningElement, wire } from 'lwc';
import getOpenRequests from '@salesforce/apex/SrmRequestController.getOpenRequests';

const PRIORITIES = ['Critical', 'High', 'Medium', 'Low'];

export default class SrmRequestQueue extends LightningElement {
    priority = '';
    rows;
    errorMessage;

    priorityOptions = [{ label: 'All', value: '' }, ...PRIORITIES.map((p) => ({ label: p, value: p }))];

    @wire(getOpenRequests, { priority: '$priority' })
    wiredRequests({ data, error }) {
        if (data) {
            const now = Date.now();
            this.rows = data.map((r) => ({ ...r, overdue: Boolean(r.Due_At__c) && Date.parse(r.Due_At__c) < now }));
            this.errorMessage = undefined;
        } else if (error) {
            this.rows = undefined;
            this.errorMessage = error.body?.message ?? 'Service requests could not be loaded.';
        }
    }

    get hasRows() {
        return Boolean(this.rows?.length);
    }

    get isEmpty() {
        return Boolean(this.rows) && this.rows.length === 0;
    }

    get overdueSummary() {
        const overdue = this.rows.filter((r) => r.overdue).length;
        return `${this.rows.length} open, ${overdue} overdue`;
    }

    handlePriorityChange(event) {
        this.priority = event.detail.value;
    }
}
