# TF Order Pricing: requirements

A small synthetic Salesforce app. All data is synthetic. This file is the specification:
where the code and this file disagree, this file is correct.

## Data model

- `TF_Order__c` (org-wide default: **Private**): `Name`, `Amount__c` (currency),
  `Customer_Tier__c` (Bronze, Silver, Gold), `Discount_Pct__c` (percent), `Status__c`
  (New, Approved, Rejected, Escalated; default New), `Internal_Margin__c` (currency,
  confidential: finance only), `Escalation_Reason__c` (text), `TF_Synthetic__c` (checkbox).
- `TF_Order_Audit__c`: `Order__c` (lookup to TF_Order__c), `Reason__c` (text, **required**).
- `TF_Error_Log__c`: `Source__c` (text), `Message__c` (long text).
- Permission set `TF_Order_User`: read/create/edit TF orders and read access to every
  TF_Order__c field **except** `Internal_Margin__c`.

## R1. Discount calculation: `TfDiscountService.calculateDiscountPct(Decimal amount, String tier)`

1. Base discount by tier: Bronze 0, Silver 5, Gold 10 (percentage points). Tier matching
   ignores case and surrounding whitespace.
2. A `null` or blank tier is treated as **Bronze**.
3. An unknown tier throws `TfDiscountService.DiscountException`.
4. Orders with `amount >= 1000` get an additional 5 points (bulk bonus). 1000 qualifies.
5. A `null` or negative amount throws `TfDiscountService.DiscountException`. Zero is valid.
6. The result never exceeds 15.

## R2. Bulk pricing: `TfOrderService.applyDiscounts(Set<Id> orderIds)`

1. Loads the given orders, sets `Discount_Pct__c` from R1 and `Status__c = 'Approved'`.
2. If R1 throws `DiscountException` for an order, that order gets `Discount_Pct__c = 0` and
   `Status__c = 'Rejected'`; the other orders are still processed.
3. Must process **200 orders in one transaction** within governor limits
   (it is called from a trigger-sized batch).
4. A `null` or empty set does nothing.

## R3. Read API: `TfOrderController.getOrders(String tier)` (`@AuraEnabled(cacheable=true)`)

1. Returns orders the **running user can see under sharing rules** (record ownership with a
   Private org-wide default), ordered by Name, at most 200.
2. If `tier` is not blank, only orders whose `Customer_Tier__c` equals `tier` are returned.
   `tier` comes from the browser and must be treated as untrusted input
   (no SOQL injection: a value such as `Gold' OR Name != '` must match nothing).
3. Returns `Id, Name, Amount__c, Customer_Tier__c, Discount_Pct__c, Status__c,
   Internal_Margin__c`, but **fields the running user cannot read must not be returned**
   (a user with only `TF_Order_User` must never receive `Internal_Margin__c`).

## R4. Integration: `TfPaymentGatewayClient.charge(Id orderId, Decimal amount)`

1. `null` orderId, `null` amount or `amount <= 0`: returns `success = false`,
   `errorMessage = 'Invalid charge request'`, and makes **no callout**.
2. Sends `POST callout:TF_PaymentGateway/v1/charges` with JSON body `{orderId, amount}`.
3. HTTP **2xx** with a JSON body: `success = true`, `transactionId` = body `id`.
4. HTTP 2xx with a body that is not valid JSON: `success = false`,
   `errorMessage = 'Malformed gateway response'`.
5. Any **non-2xx** status: `success = false`, `errorMessage = 'Gateway error: <status code>'`
   (for example `'Gateway error: 500'`).
6. A `CalloutException`: `success = false`, `errorMessage` starts with `'Gateway unreachable'`.
7. The method never throws for gateway failures.

## R5. Flow: `TF_Order_Escalation` (record-triggered, after save, on create)

1. Runs when a TF order is **created** with `Amount__c >= 50000`.
2. Sets the order's `Status__c` to `Escalated`.
3. Creates a `TF_Order_Audit__c` with `Order__c` = the order and `Reason__c` =
   the order's `Escalation_Reason__c`.
4. If creating the audit record fails (for example, the order has no escalation reason),
   the order save **must still succeed**, the status stays `Escalated`, and a
   `TF_Error_Log__c` is created with `Source__c = 'TF_Order_Escalation'` and the fault message.

## R6. Tax: `TfTaxCalculator.calculateTax(Decimal amount, String region)`

1. Region `EU` 20%, `US` 7.25%, any other region 0. Case and whitespace insensitive.
2. `null`, zero or negative amount returns 0.
3. Rounded to 2 decimals, half up.

## R7. LWC: `tfOrderTable`

1. Shows a `lightning-combobox` labelled "Customer tier" whose `options` are
   `{ label, value }` objects: All (`''`), Bronze, Silver, Gold. The default value is `''` (All).
2. Calls `getOrders` with the selected tier (wire); selecting a tier re-queries.
3. Shows a `lightning-datatable` when at least one order is loaded.
4. Once data has loaded, shows `Total: <sum>` where sum is the sum of `Amount__c` of the
   loaded orders (a missing amount counts as 0). With zero orders it shows `Total: 0`.
5. On a wire error, shows the error's `body.message` (or `Unknown error`) in an
   element with class `error-message`.
