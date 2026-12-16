import { validateOptions } from './combobox';

describe('strict lightning-combobox stub', () => {
    it('accepts { label, value } options', () => {
        expect(() => validateOptions([{ label: 'All', value: '' }])).not.toThrow();
    });
    it('rejects plain strings', () => {
        expect(() => validateOptions(['All'])).toThrow(/options\[0\]/);
    });
    it('rejects a non-array', () => {
        expect(() => validateOptions('All')).toThrow(/array/);
    });
});
