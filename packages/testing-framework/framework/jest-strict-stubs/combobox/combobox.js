/*
 * Strict stub for lightning-combobox.
 *
 * The default sfdx-lwc-jest stub accepts any value for `options`, so a component that
 * passes ['All', 'Gold'] instead of [{ label, value }] renders fine in Jest and shows an
 * empty dropdown in a real org. This stub enforces the documented base-component contract
 * and throws on a wrong shape, turning a silent UI defect into a failing Jest test.
 */
import { LightningElement, api } from 'lwc';

export function validateOptions(options) {
    if (options === undefined || options === null) {
        return;
    }
    if (!Array.isArray(options)) {
        throw new TypeError('lightning-combobox: options must be an array');
    }
    options.forEach((o, i) => {
        if (o === null || typeof o !== 'object' || typeof o.label !== 'string' || typeof o.value !== 'string') {
            throw new TypeError(
                `lightning-combobox: options[${i}] must be { label: string, value: string }, got ${JSON.stringify(o)}`
            );
        }
    });
}

export default class Combobox extends LightningElement {
    @api autocomplete;
    @api disabled;
    @api dropdownAlignment;
    @api fieldLevelHelp;
    @api label;
    @api messageWhenValueMissing;
    @api name;
    @api placeholder;
    @api readOnly;
    @api required;
    @api spinnerActive;
    @api validity;
    @api value;
    @api variant;
    _options;

    @api
    get options() {
        return this._options;
    }
    set options(value) {
        validateOptions(value);
        this._options = value;
    }

    @api checkValidity() {}
    @api reportValidity() {}
    @api setCustomValidity() {}
    @api showHelpMessageIfInvalid() {}
}
