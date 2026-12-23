import { LightningElement, api, wire } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import getRequests from '@salesforce/apex/TkRequestController.getRequests';
import saveRequest from '@salesforce/apex/TkRequestController.saveRequest';

// Traps: this.title = 'x' and el.innerHTML = y inside a comment must not be flagged.
export default class GoodPanel extends LightningElement {
    @api recordId;
    _title = 'Requests';
    note = "innerHTML = '<b>' is just text here";

    @api
    get title() {
        return this._title;
    }
    set title(value) {
        this._title = value;
    }

    @wire(getRequests, { accountId: '$recordId' })
    requests;

    async handleSave(event) {
        try {
            await saveRequest({ request: event.detail });
        } catch (error) {
            this.dispatchEvent(new ShowToastEvent({ title: 'Save failed', message: error.body?.message, variant: 'error' }));
        }
    }
}
