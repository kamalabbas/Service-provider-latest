// Run with: node --test tests/*.test.cjs
// Completion QR codes and the provider's reviews (rated inspections).
/* global __dirname */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const modules = new Map();
function load(file) {
  if (modules.has(file)) return modules.get(file);
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  vm.runInNewContext(code, {
    module, exports: module.exports, encodeURIComponent,
    require: id => {
      if (id === 'yup') return require('yup');
      if (id === './api') return {};
      assert.ok(id.startsWith('@/'), `Unexpected module: ${id}`);
      return load(`${id.slice(2)}.ts`);
    },
  }, { filename: file });
  modules.set(file, module.exports);
  return module.exports;
}

const rules = load('utility/inspectionRules.ts');
const reviews = load('utility/reviewRules.ts');
const plain = value => JSON.parse(JSON.stringify(value));

test('a completion QR carries the code for one inspection only', () => {
  const value = rules.completionQrValue(42, '123456');
  assert.deepEqual(plain(rules.parseCompletionQr(value, 42)), { code: '123456' });
  assert.deepEqual(plain(rules.parseCompletionQr(` ${value}\n`, 42)), { code: '123456' }, 'Scanner whitespace is ignored');
  assert.deepEqual(plain(rules.parseCompletionQr(value, 43)), { error: 'other_inspection' }, 'A code from another job never reaches the server');
});

test('anything that is not our completion QR is refused before it costs an attempt', () => {
  for (const data of ['123456', 'https://example.test', 'sp-complete:1:42:12345', 'sp-complete:1:42:1234567', 'sp-complete:2:42:123456', 'sp-complete:1:abc:123456']) {
    assert.deepEqual(plain(rules.parseCompletionQr(data, 42)), { error: 'not_ours' }, data);
  }
});

test('reviews show a first name and last initial, never a full name', () => {
  assert.equal(reviews.reviewerName('Kamal Abbas'), 'Kamal A.');
  assert.equal(reviews.reviewerName('  Mary Jane van der berg '), 'Mary B.');
  assert.equal(reviews.reviewerName('Cher'), 'Cher');
  assert.equal(reviews.reviewerName(''), 'A customer');
  assert.equal(reviews.reviewerName(null), 'A customer');
});

test('rated inspections become reviews, newest first; unrated or invalid scores are skipped', () => {
  const list = reviews.toReviews([
    { id: 1, ratingScore: 4, ratingNote: '  Tidy work ', requesterName: 'Ann Lee', serviceTitle: 'Wiring', ratedAtUtc: '2026-11-01T00:00:00Z' },
    { id: 2, ratingScore: 5, ratingNote: '   ', requesterName: 'Bob Ray', serviceTitle: 'Solar', ratedAtUtc: '2026-11-10T00:00:00Z' },
    { id: 3, ratingScore: null, requesterName: 'Cy', serviceTitle: 'x' },
    { id: 4, ratingScore: 7, requesterName: 'Di', serviceTitle: 'x' },
  ]);
  assert.deepEqual(plain(list.map(review => [review.id, review.reviewer, review.note])), [[2, 'Bob R.', null], [1, 'Ann L.', 'Tidy work']]);
});

test('the summary gives a one-decimal average and a 5-to-1 breakdown', () => {
  assert.deepEqual(plain(reviews.summarizeRatings([5, 5, 4, 1])), { average: 3.8, count: 4, breakdown: [2, 1, 0, 0, 1] });
  assert.deepEqual(plain(reviews.summarizeRatings([])), { average: null, count: 0, breakdown: [0, 0, 0, 0, 0] });
});

test('stars round to the nearest half', () => {
  assert.deepEqual(plain(reviews.starIcons(3.8)), ['star', 'star', 'star', 'star', 'star-outline']);
  assert.deepEqual(plain(reviews.starIcons(4.3)), ['star', 'star', 'star', 'star', 'star-half']);
  assert.deepEqual(plain(reviews.starIcons(null)), ['star-outline', 'star-outline', 'star-outline', 'star-outline', 'star-outline']);
});

test('review dates read naturally for the last week', () => {
  const now = Date.parse('2026-11-19T12:00:00Z');
  assert.equal(reviews.reviewDate('2026-11-19T08:00:00Z', now), 'Today');
  assert.equal(reviews.reviewDate('2026-11-18T08:00:00Z', now), 'Yesterday');
  assert.equal(reviews.reviewDate('2026-11-15T12:00:00Z', now), '4 days ago');
  assert.equal(reviews.reviewDate(null, now), '');
  assert.equal(reviews.reviewDate('not a date', now), '');
});

test('guide 27: the public review feed uses its own totals and shows names as returned', () => {
  const summary = reviews.summarizeRatings;
  assert.ok(summary);
  assert.deepEqual(plain(reviews.feedSummary({ providerAverageRating: 4.5, providerRatingCount: 12, ratingCounts: { 1: 0, 2: 1, 3: 0, 4: 3, 5: 8 } })),
    { average: 4.5, count: 12, breakdown: [8, 3, 0, 1, 0] }, 'Totals cover pages not loaded yet');
  assert.deepEqual(plain(reviews.feedSummary({ providerAverageRating: null, providerRatingCount: 0, ratingCounts: {} })),
    { average: null, count: 0, breakdown: [0, 0, 0, 0, 0] }, 'No reviews yet');
  assert.deepEqual(plain(reviews.feedSummary(null)), { average: null, count: 0, breakdown: [0, 0, 0, 0, 0] });
  assert.deepEqual(plain(reviews.fromServiceReview({ id: 123, score: 5, note: '  ', ratedAtUtc: '2026-11-20T03:04:05Z', serviceTitle: 'Switchboard upgrades', reviewerName: 'Kamal A.' })),
    { id: 123, score: 5, note: null, reviewer: 'Kamal A.', serviceTitle: 'Switchboard upgrades', ratedAtUtc: '2026-11-20T03:04:05Z' }, 'Score-only reviews keep a null note');
});
