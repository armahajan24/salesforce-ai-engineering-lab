Green Jest tests, empty dropdown in the org. I wrote about this bug in an earlier project. This
time I measured a fix.

The bug: a component passes `['All', 'Bronze', 'Silver', 'Gold']` to `lightning-combobox`. The
component wants `[{ label, value }]`. In the org you get a dropdown with blank options.

In Jest, the default `lightning-combobox` stub from sfdx-lwc-jest accepts anything. So only a test
that explicitly inspects `options` can catch it.

I wrote a strict stub: same API, but the `options` setter throws if an entry isn't
`{ label: string, value: string }`. Mapped in with one `moduleNameMapper` line.

Measured on my 5-test reference suite with the bug put back:
- default stubs: 1 test fails (the one that checks the options)
- strict stub: 5 of 5 fail

Same tests, no change to them. The contract check moved from "someone remembered to assert it" to
"it's enforced wherever the component renders".

This won't replace real base components. It's cheap, though, and it catches a class of bugs that
otherwise only shows up in a browser.

#LWC #Salesforce #JavaScript #Jest

---
Sources: experiments/results/jest-matrix/fixed+LWC-01__default.json and __strict.json; framework/jest-strict-stubs/combobox/
