// Run with: node --test tests/*.test.cjs
// Guide 21/22: payment routes and bodies, request-ID reuse, safe Stripe links, operation and plan
// rules, booking cancellation cutoff and the provider price list.
/* global __dirname */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const calls = [];
const record = method => async (url, ...rest) => {
  const withBody = method === 'post' || method === 'put';
  calls.push({ method, url, body: withBody ? rest[0] : undefined, params: withBody ? undefined : rest[0]?.params });
  return { traceId: 'trace', code: 'Success', data: null };
};
const api = { getData: record('get'), postData: record('post'), putData: record('put'), deleteData: record('delete') };

const secure = new Map();
const opened = [];
const returns = [];
let nextSession = { type: 'dismiss' };
const stubs = {
  'expo-secure-store': {
    getItemAsync: async key => secure.get(key) ?? null,
    setItemAsync: async (key, value) => { secure.set(key, value); },
    deleteItemAsync: async key => { secure.delete(key); },
  },
  // The auth session closes itself on the return link; the next result is set per test.
  'expo-web-browser': { openAuthSessionAsync: async (url, returnUrl) => { opened.push(url); returns.push(returnUrl); return nextSession; } },
  'expo-linking': { createURL: path => `service-provider://${path}` },
  yup: require('yup'),
};

const modules = new Map();
function load(file) {
  if (modules.has(file)) return modules.get(file);
  const sandbox = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  vm.runInNewContext(code, {
    module: sandbox, exports: sandbox.exports, encodeURIComponent, URL, Intl, Promise,
    require: id => {
      if (id === './api') return api;
      if (id in stubs) return stubs[id];
      assert.ok(id.startsWith('@/'), `Unexpected module: ${id}`);
      return load(`${id.slice(2)}.ts`);
    },
  }, { filename: file });
  modules.set(file, sandbox.exports);
  return sandbox.exports;
}

const service = load('services/paymentService.ts');
const flow = load('services/paymentFlow.ts');
const rules = load('utility/paymentRules.ts');
const inspections = load('utility/inspectionRules.ts');
const prices = load('services/providerPriceService.ts');
const access = load('utility/access.ts');
const plain = value => JSON.parse(JSON.stringify(value));

const ID = '0f8c3c2a-1b2c-4d3e-8f4a-5b6c7d8e9f00';
test.beforeEach(() => { calls.length = 0; secure.clear(); opened.length = 0; });

test('member routes: account, plans, cards, operations and history', async () => {
  await service.getPaymentAccount();
  await service.listPaymentPlans();
  await service.listSavedCards();
  await service.getPaymentOperation(ID);
  await service.cancelPaymentOperation(ID, { requestId: ID, consentAccepted: false });
  await service.setDefaultSavedCard('pm_123');
  await service.removeSavedCard('pm_123');
  await service.listPaymentTransactions(2);
  await service.listPaymentConfirmations();
  await service.listInspectionRefunds();
  assert.deepEqual(plain(calls).map(call => `${call.method} ${call.url}`), [
    'get /api/payments/me', 'get /api/payments/plans', 'get /api/payments/cards', `get /api/payments/operations/${ID}`,
    `post /api/payments/operations/${ID}/cancel`, 'put /api/payments/cards/pm_123/default', 'delete /api/payments/cards/pm_123',
    'get /api/payments/transactions', 'get /api/payments/confirmations', 'get /api/payments/refunds',
  ]);
  assert.equal(calls[5].body, undefined, 'Set default has no body');
  assert.deepEqual(plain(calls[7].params), { page: 2, pageSize: 20 }, 'No userId filter is sent');
  assert.throws(() => service.getPaymentOperation('../me'), /request ID/);
  assert.throws(() => service.removeSavedCard('pm_1/../x'), /Unknown saved card/);
});

test('charging needs a request ID and explicit consent; plans are exact codes', async () => {
  await service.startSubscriptionCheckout({ requestId: ID, consentAccepted: true, planCode: 'provider' });
  await service.startSubscriptionCheckout({ requestId: ID, consentAccepted: true, planCode: 'price_list', replacementAccepted: true });
  await service.cancelSubscriptionRenewal({ requestId: ID, consentAccepted: true });
  await service.setupSavedCard({ requestId: ID, consentAccepted: true });
  assert.deepEqual(plain(calls).map(call => `${call.method} ${call.url}`), [
    'post /api/payments/subscriptions/checkout', 'post /api/payments/subscriptions/checkout', 'post /api/payments/subscriptions/cancel', 'post /api/payments/cards/setup',
  ]);
  assert.deepEqual(plain(calls[0].body), { requestId: ID, consentAccepted: true, planCode: 'provider', replacementAccepted: false });
  assert.deepEqual(plain(calls[1].body), { requestId: ID, consentAccepted: true, planCode: 'price_list', replacementAccepted: true });
  assert.deepEqual(plain(calls[2].body), { requestId: ID, consentAccepted: true });
  assert.equal(service.upgradeSubscriptionPlan, undefined, 'Guide 21: no plan-change endpoint');
  assert.throws(() => service.startSubscriptionCheckout({ requestId: ID, consentAccepted: false, planCode: 'provider' }), /Agree/);
  assert.throws(() => service.startSubscriptionCheckout({ requestId: ID, consentAccepted: true, planCode: 'gold' }), /Choose a plan/);
  assert.throws(() => service.setupSavedCard({ requestId: ID, consentAccepted: false }), /Agree/);
  assert.throws(() => service.startSubscriptionCheckout({ requestId: '', consentAccepted: true, planCode: 'provider' }), /request ID/);
});

test('inspection checkout: trimmed visit address; a free credit may omit consent', async () => {
  await service.startInspectionCheckout({ requestId: ID, consentAccepted: false, serviceId: 101, streetAddress: ' 10 Example St ', suburb: ' Sydney', regionCode: 'NSW', postalCode: '2000 ', note: '  ' });
  assert.equal(calls[0].url, '/api/payments/inspections/checkout');
  assert.deepEqual(plain(calls[0].body), {
    requestId: ID, consentAccepted: false, serviceId: 101, streetAddress: '10 Example St', suburb: 'Sydney', regionCode: 'NSW', postalCode: '2000', note: null,
  });
  assert.throws(() => service.startInspectionCheckout({ requestId: ID, consentAccepted: true, serviceId: 0, streetAddress: 'a', suburb: 'b', regionCode: 'NSW', postalCode: '1' }), /database ID/);
});

test('request IDs: reused for identical input until the server answers; new for new input', async () => {
  let next = 0;
  const create = () => [ID, '1f8c3c2a-1b2c-4d3e-8f4a-5b6c7d8e9f00'][next++];
  const first = await flow.requestIdFor('inspection', 'input-a', '7', create);
  assert.equal(await flow.requestIdFor('inspection', 'input-a', '7', create), first, 'A retry after a lost response reuses it');
  const changed = await flow.requestIdFor('inspection', 'input-b', '7', create);
  assert.notEqual(changed, first, 'Different input never reuses the ID');
  await flow.clearSubmit('inspection', '7');
  next = 0;
  assert.equal(await flow.requestIdFor('inspection', 'input-b', '7', create), ID, 'Spent after an answer');
  assert.equal((await flow.listPendingOperations('7')).length, 0);
  await flow.rememberOperation({ operationId: ID, kind: 'inspection', label: 'Inspection', userId: '7', startedAtUtc: 'now' });
  assert.equal((await flow.listPendingOperations('7')).length, 1);
  assert.equal((await flow.listPendingOperations('8')).length, 0, 'Per account');
  await flow.forgetOperation(ID);
  assert.equal((await flow.listPendingOperations('7')).length, 0);
});

test('only https Stripe pages are opened for payment', async () => {
  for (const url of ['https://checkout.stripe.com/c/pay/cs_test_1', 'https://invoice.stripe.com/i/acct/x']) {
    assert.equal(rules.isTrustedPaymentUrl(url), true, url);
  }
  for (const url of ['http://checkout.stripe.com/c', 'https://checkout.stripe.com.evil.example/c', 'https://evil.example/?u=checkout.stripe.com',
    'https://user:pw@checkout.stripe.com/c', 'javascript:alert(1)', '', null]) {
    assert.equal(rules.isTrustedPaymentUrl(url), false, String(url));
  }
  assert.equal(await flow.openPaymentPage('https://checkout.stripe.com/c/pay/cs_test_1'), null, 'Closed by hand: no return link');
  assert.deepEqual(opened, ['https://checkout.stripe.com/c/pay/cs_test_1']);
  assert.deepEqual(returns, ['service-provider://payment-return'], 'The browser closes itself on the app return link');
  await assert.rejects(flow.openPaymentPage('https://evil.example/pay'), /secure Stripe page/);
  assert.equal(opened.length, 1, 'Refused links are never opened');
  assert.equal(rules.isTrustedReceiptUrl('https://pay.stripe.com/receipts/x'), true);
  assert.equal(rules.isTrustedReceiptUrl('https://example.com/receipt'), false);
});

test('operation outcomes: polling until settled; refund-required success is explained', () => {
  for (const status of ['queued', 'processing', 'requires_action']) assert.equal(rules.isOperationSettled({ status }), false, status);
  for (const status of ['succeeded', 'failed', 'review_required']) assert.equal(rules.isOperationSettled({ status }), true, status);
  assert.equal(rules.operationView({ status: 'succeeded', refundRequired: false }).tone, 'success');
  assert.match(rules.operationView({ status: 'succeeded', refundRequired: true }).text, /refunded automatically/);
  assert.match(rules.operationView({ status: 'review_required', refundRequired: false }).text, /don't need to pay again/);
  assert.match(rules.operationView({ status: 'failed', refundRequired: false, errorCode: 'card_declined' }).text, /card_declined/);
  for (const errorCode of ['STORE_PURCHASE_INVALID', 'OTHER', null]) {
    const view = rules.operationView({ status: 'failed', refundRequired: false, errorCode }, 'store');
    assert.doesNotMatch(view.text, /nothing was charged/i, 'The store may already have charged');
    assert.match(view.text, /Don't buy again/);
    if (errorCode) assert.ok(view.text.includes(errorCode), 'The code is shown for support');
  }
  assert.doesNotMatch(rules.operationView({ status: 'requires_action', refundRequired: false }, 'retired').text, /Stripe/, 'An old plan payment can only be cancelled');
  assert.match(rules.operationView({ status: 'requires_action', refundRequired: false }, 'retired').text, /Cancel it/);
  assert.match(rules.operationView({ status: 'requires_action', refundRequired: false }).text, /Stripe/, 'Cards and inspections still use Stripe');
});

test('money in cents: formatted as AUD including zero', () => {
  assert.match(rules.formatMinor(500), /5\.00/);
  assert.match(rules.formatMinor(0), /0\.00/);
  assert.equal(rules.formatMinor(null), '—');
  // Guide 28: money shows with the code AUD, the same on every phone.
  assert.equal(rules.formatMinor(5000, 'AUD').replace(/\s/g, ' '), 'AUD 50.00');
});

const plan = (code, overrides = {}) => ({ code, name: code, description: '', isAvailable: true, isEligible: true,
  prices: [{ id: 1, channel: 'stripe', amountMinor: code === 'provider' ? 5000 : 100, currency: 'AUD', isPublished: true, createdAtUtc: 'x' }], ...overrides });
const sub = overrides => ({ subscription: { termId: 601, channel: 'stripe', planCode: 'price_list', status: 'active', paidFromUtc: '2030-11-12T10:00:00Z',
  paidUntilUtc: '2031-11-12T10:00:00Z', autoRenews: true, replacementRequired: false, renewalOffRequired: false, canReplace: false, manageUrl: null,
  upcomingPlanCode: null, upcomingStartsAtUtc: null, upcomingPaidUntilUtc: null, ...overrides } });

test('yearly plans (guide 21): subscribe, current, replacement after a member-type change', () => {
  assert.equal(rules.planAction(plan('provider'), { subscription: null }), 'subscribe');
  assert.equal(rules.planAction(plan('price_list'), sub()), 'current');
  assert.equal(rules.planAction(plan('provider'), sub()), 'unavailable', 'No upgrades: only a replacement the backend allows');
  assert.equal(rules.planAction(plan('provider'), sub({ replacementRequired: true, canReplace: true })), 'replace');
  assert.equal(rules.planAction(plan('provider', { isEligible: false }), { subscription: null }), 'unavailable', 'Provider is for tradespeople');
  assert.equal(rules.planAction(plan('provider', { prices: [] }), { subscription: null }), 'unavailable');
  assert.equal(rules.planAction(plan('price_list', { isEligible: false }), sub()), 'current', 'A held plan shows as current even when no longer sold');
  assert.equal(rules.planAction(plan('provider'), sub({ status: 'expired' })), 'subscribe', 'An ended plan can be bought again');
  assert.match(rules.subscriptionSummary(sub().subscription), /Renews automatically/);
  assert.match(rules.subscriptionSummary(sub({ autoRenews: false }).subscription), /won't renew/);
  assert.match(rules.subscriptionSummary(sub({ channel: 'google_play' }).subscription), /cancel any time in Google Play/);
  assert.match(rules.subscriptionSummary(sub({ status: 'suspended' }).subscription), /paused/);
  assert.match(rules.subscriptionSummary(sub({ status: 'expired' }).subscription), /ended/);
  const now = Date.parse('2031-11-01T00:00:00Z');
  assert.equal(rules.renewalReminder(sub(), now), null, 'Renews by itself');
  assert.match(rules.renewalReminder(sub({ autoRenews: false }), now), /won't renew/);
  assert.equal(rules.renewalReminder(sub({ autoRenews: false }), Date.parse('2031-01-01T00:00:00Z')), null, 'Only in the last 30 days');
  assert.match(rules.renewalReminder({ eligiblePlanCode: 'provider', ...sub({ replacementRequired: true, canReplace: true }) }, now), /Provider plan.*time left/);
  assert.match(rules.renewalReminder({ eligiblePlanCode: 'provider', ...sub({ channel: 'app_store', replacementRequired: true, renewalOffRequired: true }) }, now), /Turn off .*App Store/);
  assert.match(rules.renewalReminder(sub({ replacementRequired: true }), now), /won't renew/);
  assert.equal(rules.renewalReminder({ subscription: null }), null);
});

test('operation outcomes for annual access: until date, refunded activation', () => {
  assert.match(rules.operationView({ status: 'succeeded', refundRequired: false, amountMinor: 5000, accessEndsAtUtc: '2031-11-12T10:00:00Z' }).text, /access runs until/);
  assert.match(rules.operationView({ status: 'succeeded', refundRequired: true, refundStatus: 'succeeded' }).text, /was refunded/);
  assert.match(rules.operationView({ status: 'succeeded', refundRequired: true, refundStatus: 'processing' }).text, /being refunded/);
});

test('gates: reads and stopping renewal work during setup; buying needs full access', () => {
  const setup = { id: '1', accessLevel: 'profile_setup', roles: [], permissions: [], profileCompletionRequired: true };
  const full = perms => ({ id: '1', accessLevel: 'full', roles: [], permissions: perms, profileCompletionRequired: false });
  assert.equal(access.canViewPayments(setup), true);
  assert.equal(access.canDeletePayments(setup), true);
  assert.equal(access.canManagePayments(setup), false);
  assert.equal(access.canManagePayments(full(['payments.manage'])), true);
  assert.equal(access.canViewPayments(full([])), false);
});

test('booking cancellation: participants before the scheduled time; the server verdict wins', () => {
  const now = Date.parse('2030-06-01T10:00:00Z');
  const user = { id: '1', accessLevel: 'full', roles: [], permissions: ['inspections.view', 'inspections.manage', 'inspections.delete'], profileCompletionRequired: false };
  const inspection = overrides => ({ status: 'accepted', isHidden: false, requesterUserId: 1, providerUserId: 2, scheduledAtUtc: '2030-06-02T10:00:00Z', canCancel: true, ...overrides });
  assert.equal(inspections.inspectionActions(inspection(), user, now).cancel, true);
  assert.equal(inspections.inspectionActions(inspection({ scheduledAtUtc: '2030-06-01T10:00:00Z' }), user, now).cancel, false, 'At the scheduled time');
  assert.equal(inspections.inspectionActions(inspection({ canCancel: false }), user, now).cancel, false, 'Server says no');
  assert.equal(inspections.inspectionActions(inspection({ status: 'pending', scheduledAtUtc: null }), user, now).cancel, true);
  assert.match(inspections.lateCancelNote(inspection({ scheduledAtUtc: '2030-06-01T09:00:00Z' }), now), /Contact support/);
  assert.equal(inspections.lateCancelNote(inspection(), now), null);
});

test('provider price list: current route', async () => {
  await prices.listCurrentProviderPrices(2);
  assert.equal(calls[0].url, '/api/provider-prices/current');
  assert.deepEqual(plain(calls[0].params), { page: 2, pageSize: 20 });
});

test('store plans (guide 21): sold only through the phone store', () => {
  const stored = (code, channel = 'google_play') => plan(code, { prices: [...plan(code).prices,
    { id: null, channel, productId: `${code}_year`, basePlanId: 'yearly', amountMinor: null, currency: 'AUD', isPublished: true, createdAtUtc: null }] });
  assert.equal(rules.planSaleChannel('android'), 'google_play', 'Phones never fall back to Stripe');
  assert.equal(rules.planSaleChannel('ios'), 'app_store');
  assert.equal(rules.planSaleChannel('web'), 'stripe');
  assert.equal(rules.planSaleChannel(undefined), 'stripe');
  assert.equal(rules.planAction(plan('provider'), null, 'google_play'), 'unavailable', 'No store product: not for sale');
  assert.equal(rules.storePlansMissing([plan('provider')], 'google_play'), true);
  assert.equal(rules.storePlansMissing([stored('provider')], 'google_play'), false);
  assert.equal(rules.storePlansMissing([plan('provider')], 'stripe'), false);
  assert.equal(rules.planProductId(stored('provider'), 'google_play'), 'provider_year');
  assert.equal(rules.planPrice(stored('provider'), 'google_play').basePlanId, 'yearly');
  assert.equal(rules.planProductId(stored('provider'), 'stripe'), null);
  assert.equal(rules.planAction(stored('provider'), { subscription: null }, 'google_play'), 'subscribe');
  assert.equal(rules.planAction(stored('provider'), sub({ channel: 'google_play', planCode: 'provider' }), 'google_play'), 'current');
  assert.equal(rules.planAction(stored('provider'), sub({ channel: 'google_play', replacementRequired: true, canReplace: true }), 'google_play'), 'replace');
  assert.match(rules.storePurchaseErrorMessage({ code: 'STORE_PURCHASE_USED' }), /another account/);
  assert.match(rules.storePurchaseErrorMessage({ code: 'PAYMENTS_UNAVAILABLE' }), /unavailable/);
  assert.match(rules.storePurchaseErrorMessage({}), /Don't buy again/);
});

test('store purchases: open a context first, then confirm with it', async () => {
  await service.startStoreCheckout({ requestId: ID, consentAccepted: true, platform: 'android', productId: 'provider_year', replacementAccepted: false });
  await service.confirmStorePurchase({ contextId: ID, platform: 'android', productId: 'provider_year', transactionId: null, purchaseToken: 'token' });
  assert.deepEqual(plain(calls), [
    { method: 'post', url: '/api/payments/store-checkout', body: { requestId: ID, consentAccepted: true, platform: 'android', productId: 'provider_year', replacementAccepted: false } },
    { method: 'post', url: '/api/payments/store-purchases', body: { contextId: ID, platform: 'android', productId: 'provider_year', transactionId: null, purchaseToken: 'token' } },
  ]);
  assert.throws(() => service.startStoreCheckout({ requestId: ID, consentAccepted: false, platform: 'ios', productId: 'provider_year' }), /Agree/);
  assert.throws(() => service.startStoreCheckout({ requestId: ID, consentAccepted: true, platform: 'ios', productId: 'gold_year' }), /Unknown store product/);
  assert.throws(() => service.confirmStorePurchase({ contextId: ID, platform: 'android', productId: 'provider_year', transactionId: null, purchaseToken: '' }), /didn't return/);
  assert.throws(() => service.confirmStorePurchase({ contextId: ID, platform: 'web', productId: 'provider_year', transactionId: null, purchaseToken: 't' }), /iOS or Android/);
  assert.throws(() => service.confirmStorePurchase({ contextId: 'x', platform: 'ios', productId: 'provider_year', transactionId: null, purchaseToken: 't' }), /request ID/);
});

test('store contexts are kept per account until the backend confirms', async () => {
  await flow.rememberStoreContext({ contextId: 'c1', accountToken: 't1', productId: 'provider_year', userId: '1', createdAtUtc: 'x' });
  await flow.rememberStoreContext({ contextId: 'c2', accountToken: 't2', productId: 'provider_year', userId: '1', createdAtUtc: 'y' });
  await flow.rememberStoreContext({ contextId: 'c3', accountToken: 't3', productId: 'provider_year', userId: '2', createdAtUtc: 'z' });
  assert.equal((await flow.findStoreContext('1', 'provider_year', 't1')).contextId, 'c1', 'Matched by the token the store returned');
  assert.equal((await flow.findStoreContext('1', 'provider_year')).contextId, 'c2', 'Else the newest for the product');
  assert.equal(await flow.findStoreContext('1', 'price_list_year'), null);
  await flow.forgetStoreContext('c2');
  assert.equal((await flow.findStoreContext('1', 'provider_year')).contextId, 'c1');
  assert.equal((await flow.findStoreContext('2', 'provider_year', 't1')).contextId, 'c3', 'Never another account');
});

test('plans by member type: Price list for members, Provider for tradespeople; held plans stay visible', () => {
  const plans = [plan('price_list'), plan('provider')];
  const codes = list => plain(list).map(item => item.code);
  assert.deepEqual(codes(rules.plansForMember(plans, 'individual')), ['price_list']);
  assert.deepEqual(codes(rules.plansForMember(plans, 'builder')), ['price_list']);
  assert.deepEqual(codes(rules.plansForMember(plans, 'tradeperson')), ['provider']);
  assert.deepEqual(codes(rules.plansForMember(plans, 'tradeperson', sub().subscription)), ['provider'], 'Tradespeople only ever see the $50 plan');
  assert.deepEqual(codes(rules.plansForMember(plans, 'individual', { planCode: 'provider' })), ['price_list', 'provider'], 'Other members still see a plan they hold');
  assert.deepEqual(codes(rules.plansForMember(plans, null)), [], 'Nothing is offered until the member type is known');
});

test('the payment return link brings the customer back with the operation to check', async () => {
  const id = '3f2c1a9e-8b7d-4c6e-9f10-112233445566';
  assert.deepEqual(plain(rules.parsePaymentReturn(`service-provider://payment-return?operationId=${id}&checkout=success`)), { operationId: id, checkout: 'success' });
  assert.deepEqual(plain(rules.parsePaymentReturn('service-provider:///payment-return?checkout=cancel')), { operationId: null, checkout: 'cancel' });
  assert.deepEqual(plain(rules.parsePaymentReturn('service-provider://payment-return?operationId=../../x&checkout=paid')), { operationId: null, checkout: null }, 'Only a well-formed ID is kept');
  for (const url of ['service-provider://billing?operationId=' + id, 'https://evil.example/payment-return', 'other-app://payment-return?operationId=' + id, 'not a url', '', null]) {
    assert.equal(rules.parsePaymentReturn(url), null, String(url));
  }
  nextSession = { type: 'success', url: `service-provider://payment-return?operationId=${id}&checkout=success` };
  assert.deepEqual(plain(await flow.openPaymentPage('https://checkout.stripe.com/c/pay/cs_test_2')), { operationId: id, checkout: 'success' });
  nextSession = { type: 'dismiss' };
});
