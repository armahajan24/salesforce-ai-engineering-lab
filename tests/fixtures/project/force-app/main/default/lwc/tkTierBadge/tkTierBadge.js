import { LightningElement, api, wire } from 'lwc';
import { getRecord, getFieldValue } from 'lightning/uiRecordApi';
import TIER_FIELD from '@salesforce/schema/Account.TK_Tier__c';

export default class TkTierBadge extends LightningElement {
    @api recordId;
    @wire(getRecord, { recordId: '$recordId', fields: [TIER_FIELD] })
    account;
    get tier() {
        return getFieldValue(this.account.data, TIER_FIELD);
    }
}
