import { LightningElement, api } from 'lwc';
import getRequests from '@salesforce/apex/TkRequestController.getRequests';

export default class BadPanel extends LightningElement {
    @api recordId;
    @api title;

    async connectedCallback() {
        const rows = await getRequests({ accountId: this.recordId }); // expect: lwc-apex-no-error-handling
        console.log('rows', rows); // expect: lwc-console
        this.title = 'Requests (' + rows.length + ')'; // expect: lwc-api-mutation
        this.template.querySelector('.out').innerHTML = rows[0].Description__c; // expect: lwc-unsafe-html
        const fallbackOwner = '005000000000001AAA'; // expect: lwc-hardcoded-id
        const fn = new Function('return 1'); // expect: lwc-eval
    }
}
