'use strict';

// List step definitions: the open bugs of a product, the quick search, and My Bugs (the open bugs the session's
// account reported or is assigned).
//
// A list shows the bugs the session may see: a bug kept to a group stays out of an outsider's list.

const { When, Then } = require('@cucumber/cucumber');
const { friendly } = require('webship-js/tests/step-definitions/webship');
const { budget, tidy, open, waitForValue, productName, currentUser } = require('./bugzilla-helpers');

/** The summaries of the bug list on screen, and what it says of its count ("One bug found.", "Zarro Boogs found."). */
async function readList(world) {
  const summaries = await world.page.locator('table.bz_buglist tr.bz_bugitem td.bz_short_desc_column').allInnerTexts().catch(() => []);
  const count = tidy(await world.page.locator('.bz_result_count').first().innerText({ timeout: 1000 }).catch(() => ''));
  return { summaries: summaries.map(tidy), count };
}

/** Assert a list holds (or does not hold) a summary, waiting for it. */
async function listShows(world, summary, notCase, what) {
  const result = await waitForValue(() => readList(world), (l) => l.summaries.includes(summary) === !notCase, budget(world));
  if (!result.ok) {
    const l = result.value || { summaries: [], count: '' };
    throw friendly({
      message: notCase ? `Expected ${what} not to show "${summary}", but it does.` : `Expected ${what} to show "${summary}", but it shows ${l.summaries.length ? l.summaries.map((s) => `"${s}"`).join(', ') : `no bug (${l.count || 'no count'})`}.`,
      hint: 'A list shows the open bugs the session may see; a closed bug, or one kept to a group the account is not in, stays out.',
    });
  }
}

/**
 * Open the list of the open bugs of a product (the step's, else the one of cucumber.js).
 *
 * Example #1: When I open the bugs of the product "Webship site"
 * Example #2: When I open the bugs of the product
 * Example #3: And we open the bugs of the product "Webship site"
 * Example #4: Given I open the bugs of the product "Webship site"
 * Example #5: When open the bugs of the product
 *
 */
When(/^(I |we )*open the bugs of the product(?: "([^"]*)")?$/, async function (pronounCase, which) {
  const product = productName(this, which);
  this.bugzilla = Object.assign(this.bugzilla || {}, { product });
  await open(this, `/buglist.cgi?product=${encodeURIComponent(product)}&resolution=---`);
});

/**
 * Search for words with the quick search of the front page (the open bugs whose summary or comments hold them).
 *
 * Example #1: When I search for "upload"
 * Example #2: When I search for "email address"
 * Example #3: And we search for "export"
 * Example #4: When I search for "nothing matches this"
 * Example #5: When search for "upload"
 *
 */
When(/^(I |we )*search for "([^"]*)"$/, async function (pronounCase, words) {
  await open(this, '/index.cgi');
  const box = this.page.getByRole('textbox', { name: 'Quick Search' });
  await box.fill(words);
  await this.page.getByRole('button', { name: 'Quick Search' }).click();
  await this.page.locator('.bz_result_count').first().waitFor({ state: 'visible', timeout: budget(this) }).catch(() => {});
});

/**
 * Open My Bugs: the open bugs the session's account reported or is assigned (the link of the site's footer).
 *
 * Example #1: When I open my bugs
 * Example #2: When we open my bugs
 * Example #3: And I open my bugs
 * Example #4: Given I open my bugs
 * Example #5: When open my bugs
 *
 */
When(/^(I |we )*open my bugs$/, async function (pronounCase) {
  const login = await currentUser(this);
  if (!login) throw friendly({ message: 'Nobody is logged in: My Bugs is an account\'s.', hint: 'Log in first with Given I am a logged in user with the "…" user.' });
  const q = new URLSearchParams({ resolution: '---', emailassigned_to1: '1', emailreporter1: '1', emailtype1: 'exact', email1: login });
  await open(this, `/buglist.cgi?${q.toString()}`);
});

/**
 * Assert the bug list on screen (a product's, a search's, My Bugs) shows a bug by its summary, or does not.
 *
 * Example #1: Then the bug list should show "The login page does not keep the email address"
 * Example #2: Then the bug list should not show "The release checklist of the site"
 * Example #3: And the bug list should show "Webship test list"
 * Example #4: But the bug list should not show "Webship test list"
 * Example #5: Then the bug list should show "Exported reports have no date"
 *
 */
Then(/^the bug list should( not)? show "([^"]*)"$/, async function (notCase, summary) {
  await listShows(this, summary, notCase, 'the bug list');
});

/**
 * Assert the bug list on screen found no bug ("Zarro Boogs found.").
 *
 * Example #1: Then the bug list should be empty
 * Example #2: And the bug list should be empty
 * Example #3: Then the bug list should be empty
 * Example #4: But the bug list should be empty
 * Example #5: Then the bug list should be empty
 *
 */
Then(/^the bug list should be empty$/, async function () {
  const result = await waitForValue(() => readList(this), (l) => /Zarro Boogs found/i.test(l.count) && !l.summaries.length, budget(this));
  if (!result.ok) {
    const l = result.value || { summaries: [], count: '' };
    throw friendly({ message: `Expected the bug list to be empty, but it says "${l.count}" and shows ${l.summaries.map((s) => `"${s}"`).join(', ') || 'nothing'}.`, hint: 'An empty list says "Zarro Boogs found."' });
  }
});
