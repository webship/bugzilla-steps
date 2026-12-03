'use strict';

// Bug step definitions: the test content a scenario makes and closes (through the site's JSON-RPC API, as the managing
// account), filing a bug through the form, one bug and what a person changes on it through its page (its status and
// resolution through the workflow, a comment, its assignee, CC, keywords, a dependency, a group it is kept to, an
// attachment), and what an account may not do.
//
// What a scenario makes is closed after it: Bugzilla's API removes no bug, so the bugs a Given step made and the ones a
// scenario filed through the form are resolved as INVALID, as the managing account, and leave the lists of open bugs.
// Name test content "Webship test …": `cmd-tools-bugzilla-cli.sh <site> --tidy` removes it from a site of the Webship
// Workspace, with Bugzilla's own removal.

const { Given, When, Then, After, AfterAll } = require('@cucumber/cucumber');
const { smartSettle, friendly } = require('webship-js/tests/step-definitions/webship');
const {
  budget,
  exactly,
  tidy,
  open,
  pageTitle,
  actOrExplain,
  assertPresence,
  waitForValue,
  productName,
  findBugs,
  bugNamed,
  remember,
  closeBug,
  makeBug,
  managerContexts,
} = require('./bugzilla-helpers');

/** The bug page on screen: its number, from the address or the form, or a friendly error. */
async function openBug(world) {
  const m = world.page.url().match(/show_bug\.cgi\?id=(\d+)/);
  if (m) return m[1];
  const id = await world.page.locator('form[name="changeform"] input[name="id"]').first().inputValue({ timeout: 1000 }).catch(() => '');
  if (id) return id;
  throw friendly({ message: `No bug is open (the page is ${world.page.url()}).`, hint: 'Open one first with When I open the bug "…".' });
}

/** Open a bug by its number and wait for its page. */
async function showBug(world, id) {
  await open(world, `/show_bug.cgi?id=${id}`);
  world.bugzilla = Object.assign(world.bugzilla || {}, { bug: String(id) });
}

/** The value a row of the bug's page shows ("Status:", "Assignee:", "Depends on:"), as text; '' when it shows none. */
async function row(world, label) {
  return tidy(await world.page.locator('#bz_show_bug_column_1 tr, #bz_show_bug_column_2 tr, .bz_show_bug_column tr').filter({ has: world.page.locator('th', { hasText: label }) }).first()
    .locator('td').first().innerText({ timeout: 2000 }).catch(() => ''));
}

/**
 * Change the open bug through its page: `fill` sets the fields of its form, then "Save Changes"; the site answers
 * "Changes submitted for bug N", or with a refusal, which throws with what the site said. The bug is shown again after.
 */
async function save(world, label, target, fill, hint) {
  const id = await openBug(world);
  await actOrExplain(label, target, async () => {
    const form = world.page.locator('form[name="changeform"]');
    await form.waitFor({ state: 'visible', timeout: budget(world) });
    await fill(form);
    await world.page.locator('#commit').first().click();
  }, hint);
  await smartSettle(world.page, 2000);
  const done = await waitForValue(() => world.page.locator('#bugzilla-body').first().innerText({ timeout: 1000 }), (t) => /Changes submitted for bug|Mid-air collision/i.test(t) || /Denied|Required|Error|Invalid/i.test(t), budget(world));
  const title = await pageTitle(world);
  if (!done.ok || !/Changes submitted for bug/i.test(done.value || '')) {
    const said = tidy(await world.page.locator('#error_msg').first().innerText({ timeout: 500 }).catch(() => ''));
    throw friendly({ message: `The site refused to ${label} "${target}": ${said || title}.`, hint });
  }
  await showBug(world, id);
}

/** A select of the bug's form, set by the text of its option. */
async function choose(locator, text) {
  const options = await locator.locator('option').allInnerTexts();
  const found = options.find((o) => exactly(text).test(o));
  if (!found) throw new Error(`"${text}" is not one of ${options.map((o) => `"${tidy(o)}"`).join(', ')}`);
  await locator.selectOption({ label: found });
}

// ---------------------------------------------------------------------------
// Test content
// ---------------------------------------------------------------------------

/**
 * File a bug through the site's JSON-RPC API as the managing account, confirmed, in the product's first component
 * (or the one named); an open one of the summary left by a stopped run is closed first. It is closed again after the
 * scenario.
 *
 * Example #1: Given there is a bug "Webship test status" in the product "Webship site"
 * Example #2: Given there is a bug "Webship test comment"
 * Example #3: And there is a bug "Webship test assignee" in the product "Webship site"
 * Example #4: Given there is a bug "Webship test list" in the component "Interface"
 * Example #5: Given there is a bug "Webship test kept"
 *
 */
Given(/^there is a bug "([^"]*)"(?: in the (product|component) "([^"]*)")?$/, async function (summary, kind, which) {
  const product = productName(this, kind === 'product' ? which : undefined);
  for (const old of await findBugs(this, product, summary, true)) await closeBug(this, old.id);
  const id = await makeBug(this, product, summary, kind === 'component' ? { component: which } : {});
  this.bugzilla = Object.assign(this.bugzilla || {}, { product, bug: String(id) });
});

/**
 * Make sure no open bug of the summary is in the product: one there is closed, as the managing account.
 *
 * Example #1: Given there is no bug "Webship test new" in the product "Webship site"
 * Example #2: Given there is no bug "Webship test new"
 * Example #3: And there is no bug "Webship test filed"
 * Example #4: Given there is no bug "Webship test viewer"
 * Example #5: Then there is no bug "Webship test new" in the product "Webship site"
 *
 */
Given(/^there is no bug "([^"]*)"(?: in the product "([^"]*)")?$/, async function (summary, which) {
  const product = productName(this, which);
  for (const old of await findBugs(this, product, summary, true)) await closeBug(this, old.id);
});

// ---------------------------------------------------------------------------
// Filing a bug
// ---------------------------------------------------------------------------

/**
 * File a bug through the site's form ("New"): the component, the summary and the description, then "Submit Bug". With
 * one product the account may file bugs in, the form is that product's; with several, the step's product is chosen.
 * The bug is closed after the scenario.
 *
 * Example #1: When I file a bug "Webship test new" in the component "Interface"
 * Example #2: When I file a bug "Webship test filed" in the component "Back end" with the description "It does not work."
 * Example #3: And we file a bug "Webship test new" in the component "Interface"
 * Example #4: When I file a bug "Webship test reporter" in the component "Back end"
 * Example #5: When file a bug "Webship test new" in the component "Interface" with the description "Steps to see it."
 *
 */
When(/^(I |we )*file a bug "([^"]*)" in the component "([^"]*)"(?: with the description "([^"]*)")?$/, async function (pronounCase, summary, component, description) {
  const product = productName(this);
  await open(this, `/enter_bug.cgi?product=${encodeURIComponent(product)}`);
  const title = await pageTitle(this);
  if (!/^Enter Bug/i.test(title)) {
    throw friendly({ message: `The form to file a bug in ${product} did not open: the page is "${title}".`, hint: 'The account must be allowed to file bugs in the product (a reporter of it); "No Products" is the site\'s refusal.' });
  }
  await actOrExplain('file the bug', summary, async () => {
    const form = this.page.locator('form[name="Create"]');
    await choose(form.locator('#component'), component);
    await form.locator('#short_desc').fill(summary);
    await form.locator('#comment').fill(description || 'Filed by a test scenario; it is closed after the scenario.');
    await form.locator('#commit').click();
  }, 'The form of a new bug has a Component, a Summary and a description field, and its "Submit Bug" button.');
  const made = await waitForValue(() => this.page.locator('#bugzilla-body').first().innerText({ timeout: 1000 }), (t) => /Bug \d+ has been successfully created/i.test(t), budget(this));
  if (!made.ok) {
    const said = tidy(await this.page.locator('#error_msg').first().innerText({ timeout: 500 }).catch(() => ''));
    throw friendly({ message: `The bug "${summary}" was not filed: ${said || await pageTitle(this)}.`, hint: 'The site says "Bug N has been successfully created" when it files one.' });
  }
  const id = String(made.value).match(/Bug (\d+) has been successfully created/i)[1];
  remember(this, id);
  this.bugzilla = Object.assign(this.bugzilla || {}, { product, bug: id });
});

// ---------------------------------------------------------------------------
// One bug
// ---------------------------------------------------------------------------

/**
 * Open a bug by its summary (the open one of the product, else the last closed one).
 *
 * Example #1: When I open the bug "Webship test status"
 * Example #2: When I open the bug "The login page does not keep the email address"
 * Example #3: And we open the bug "Webship test comment"
 * Example #4: Given I open the bug "Exported reports have no date"
 * Example #5: When open the bug "Webship test assignee"
 *
 */
When(/^(I |we )*open the bug "([^"]*)"$/, async function (pronounCase, summary) {
  const bug = await bugNamed(this, summary);
  await showBug(this, bug.id);
});

/**
 * Set the status of the open bug to one the workflow allows from its status; a closed status takes a resolution
 * ("RESOLVED" with "FIXED"), and is saved with it.
 *
 * Example #1: When I set the status of the bug to "IN_PROGRESS"
 * Example #2: When I set the status of the bug to "RESOLVED" with the resolution "FIXED"
 * Example #3: And we set the status of the bug to "CONFIRMED"
 * Example #4: When I set the status of the bug to "VERIFIED"
 * Example #5: When I set the status of the bug to "RESOLVED" with the resolution "WONTFIX"
 *
 */
When(/^(I |we )*set the status of the bug to "([^"]*)"(?: with the resolution "([^"]*)")?$/, async function (pronounCase, status, resolution) {
  await save(this, 'set the status of the bug to', resolution ? `${status} ${resolution}` : status, async (form) => {
    await choose(form.locator('#bug_status'), status);
    if (resolution) {
      await form.locator('#resolution').waitFor({ state: 'visible', timeout: budget(this) });
      await choose(form.locator('#resolution'), resolution);
    }
  }, 'The status list offers only what the workflow allows from the bug\'s status, to an account that may change it; a closed status takes a resolution.');
});

/**
 * Add a comment to the open bug ("Additional Comments", then "Save Changes").
 *
 * Example #1: When I add the comment "Checked on the test site" to the bug
 * Example #2: When I add the comment "It happens in every browser" to the bug
 * Example #3: And we add the comment "Seen again today" to the bug
 * Example #4: When I add the comment "Fixed in the export" to the bug
 * Example #5: When add the comment "A comment" to the bug
 *
 */
When(/^(I |we )*add the comment "([^"]*)" to the bug$/, async function (pronounCase, text) {
  await save(this, 'add the comment', text, async (form) => {
    await form.locator('#comment').fill(text);
  }, 'An account the product lets change its bugs may comment; a viewer is refused with "Product Edit Access Denied".');
});

/**
 * Assign the open bug to an account, by its login (its email address), through the Assignee's "(edit)".
 *
 * Example #1: When I assign the bug to "developer@example.com"
 * Example #2: When I assign the bug to "owner@example.com"
 * Example #3: And we assign the bug to "developer@example.com"
 * Example #4: When I assign the bug to "reporter@example.com"
 * Example #5: When assign the bug to "owner@example.com"
 *
 */
When(/^(I |we )*assign the bug to "([^"]*)"$/, async function (pronounCase, login) {
  await save(this, 'assign the bug to', login, async (form) => {
    if (!(await form.locator('#assigned_to').isVisible())) await this.page.locator('#bz_assignee_edit_action').click();
    await form.locator('#assigned_to').fill(login);
  }, 'An account with editbugs may assign a bug; the Assignee row has an "(edit)" link for it.');
});

/**
 * Add an account to the CC list of the open bug, by its login.
 *
 * Example #1: When I add "owner@example.com" to the CC of the bug
 * Example #2: When I add "reporter@example.com" to the CC of the bug
 * Example #3: And we add "developer@example.com" to the CC of the bug
 * Example #4: When I add "viewer@example.com" to the CC of the bug
 * Example #5: When add "owner@example.com" to the CC of the bug
 *
 */
When(/^(I |we )*add "([^"]*)" to the CC of the bug$/, async function (pronounCase, login) {
  await save(this, 'add to the CC of the bug', login, async (form) => {
    if (!(await form.locator('#newcc').isVisible())) await this.page.locator('#cc_edit_area_showhide').click();
    await form.locator('#newcc').fill(login);
  }, 'An account with editbugs may add others to the CC list; its "(edit)" link shows the field.');
});

/**
 * Set the keywords of the open bug (the site's keywords, separated by commas).
 *
 * Example #1: When I set the keywords of the bug to "export"
 * Example #2: When I set the keywords of the bug to "login, export"
 * Example #3: And we set the keywords of the bug to "login"
 * Example #4: When I set the keywords of the bug to ""
 * Example #5: When set the keywords of the bug to "export"
 *
 */
When(/^(I |we )*set the keywords of the bug to "([^"]*)"$/, async function (pronounCase, keywords) {
  await save(this, 'set the keywords of the bug to', keywords, async (form) => {
    await form.locator('#keywords').fill(keywords);
  }, 'Keywords are the site\'s own (Administration → Keywords); an account with editbugs may set them.');
});

/**
 * Make the open bug depend on another bug, by its summary.
 *
 * Example #1: When I make the bug depend on "Attachments larger than 2 MB fail"
 * Example #2: When I make the bug depend on "Webship test first"
 * Example #3: And we make the bug depend on "Exported reports have no date"
 * Example #4: When I make the bug depend on "Webship test blocker"
 * Example #5: When make the bug depend on "Attachments larger than 2 MB fail"
 *
 */
When(/^(I |we )*make the bug depend on "([^"]*)"$/, async function (pronounCase, summary) {
  const other = await bugNamed(this, summary);
  await save(this, 'make the bug depend on', summary, async (form) => {
    if (!(await form.locator('#dependson').isVisible())) await this.page.locator('#dependson_edit_action').click();
    const now = tidy(await form.locator('#dependson').inputValue());
    await form.locator('#dependson').fill(now ? `${now}, ${other.id}` : String(other.id));
  }, 'An account with editbugs may set the bugs a bug depends on.');
});

/**
 * Keep the open bug to a group of the product (its box under "Only users in at least one of the selected groups can
 * view this bug"), or open it to everyone again.
 *
 * Example #1: When I keep the bug to the group "Webship insiders"
 * Example #2: When I open the bug to everyone from the group "Webship insiders"
 * Example #3: And we keep the bug to the group "Webship insiders"
 * Example #4: When I keep the bug to the group "Webship insiders"
 * Example #5: When open the bug to everyone from the group "Webship insiders"
 *
 */
When(/^(I |we )*(keep the bug to|open the bug to everyone from) the group "([^"]*)"$/, async function (pronounCase, action, group) {
  const keep = /^keep/.test(action);
  await save(this, keep ? 'keep the bug to the group' : 'open the bug to everyone from the group', group, async (form) => {
    const box = form.locator(`input[name="groups"][value="${group.replace(/"/g, '\\"')}"]`);
    if (!(await box.count())) throw new Error(`the bug's page offers no group "${group}" (the groups a member may set)`);
    if (keep) await box.check(); else await box.uncheck();
  }, 'A member of the group may keep a bug of the product to it, when the product lets its members set it.');
});

/**
 * Attach a small text file to the open bug ("Add an attachment"), with its description.
 *
 * Example #1: When I attach the file "notes.txt" with the description "What I saw" to the bug
 * Example #2: When I attach the file "steps.txt" with the description "The steps" to the bug
 * Example #3: And we attach the file "log.txt" with the description "The log" to the bug
 * Example #4: When I attach the file "webship-test.txt" with the description "A test file" to the bug
 * Example #5: When attach the file "notes.txt" with the description "Notes" to the bug
 *
 */
When(/^(I |we )*attach the file "([^"]*)" with the description "([^"]*)" to the bug$/, async function (pronounCase, name, description) {
  const id = await openBug(this);
  await open(this, `/attachment.cgi?bugid=${id}&action=enter`);
  await actOrExplain('attach the file', name, async () => {
    await this.page.locator('#data').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(`${description}\nAttached by a test scenario.\n`) });
    await this.page.locator('#description').fill(description);
    // The answer is a new page: wait for it to load whole before reading it (an upload takes a moment).
    await Promise.all([
      this.page.waitForURL(/attachment\.cgi/, { waitUntil: 'load', timeout: budget(this) * 3 }).catch(() => {}),
      this.page.locator('#create').click(),
    ]);
  }, 'The page "Create New Attachment for Bug #N" has a File, a Description and its "Submit" button.');
  const made = await waitForValue(() => this.page.locator('#bugzilla-body').first().innerText({ timeout: 1000 }), (t) => /Attachment #\d+ to bug \d+ created/i.test(t), budget(this) * 2);
  if (!made.ok) {
    const said = tidy(await this.page.locator('#error_msg').first().innerText({ timeout: 500 }).catch(() => ''));
    throw friendly({ message: `The file "${name}" was not attached: ${said || await pageTitle(this)}.`, hint: 'An account the product lets change its bugs may attach files.' });
  }
  await showBug(this, id);
});

/**
 * Assert the status of the open bug, with its resolution when it has one ("RESOLVED FIXED").
 *
 * Example #1: Then the status of the bug should be "IN_PROGRESS"
 * Example #2: Then the status of the bug should be "RESOLVED FIXED"
 * Example #3: And the status of the bug should be "UNCONFIRMED"
 * Example #4: Then the status of the bug should be "CONFIRMED"
 * Example #5: Then the status of the bug should be "VERIFIED FIXED"
 *
 */
Then(/^the status of the bug should be "([^"]*)"$/, async function (status) {
  const read = async () => tidy((await this.page.locator('#static_bug_status').first().innerText({ timeout: 1000 })).replace(/\(edit\)/, ''));
  const result = await waitForValue(read, (s) => exactly(status).test(s), budget(this));
  if (!result.ok) throw friendly({ message: `Expected the bug to be "${status}", but it is "${result.value || 'not shown'}".`, hint: 'The status shows with its resolution once the bug is closed: "RESOLVED FIXED".' });
});

/**
 * Assert that the open bug shows a comment that holds the text, by the account of that real name.
 *
 * Example #1: Then the bug should show the comment "Checked on the test site" by "Developer Test"
 * Example #2: Then the bug should show the comment "Reproduced" by "Developer Test"
 * Example #3: And the bug should show the comment "It happens in every browser" by "Reporter Test"
 * Example #4: Then the bug should show the comment "Fixed with a larger upload limit" by "Developer Test"
 * Example #5: Then the bug should show the comment "Seen again" by "Owner Test"
 *
 */
Then(/^the bug should show the comment "([^"]*)" by "([^"]*)"$/, async function (text, who) {
  const comment = this.page.locator('.bz_comment:not(#comment_preview)').filter({ has: this.page.locator('.bz_comment_text', { hasText: text }) })
    .filter({ has: this.page.locator('.bz_comment_user', { hasText: who }) });
  await assertPresence(comment, null, { label: `the comment "${text}" by ${who}`, hint: 'Comments show under the bug\'s fields, each with its author\'s real name.', timeout: budget(this) });
});

/**
 * Assert the assignee of the open bug, by the real name the page shows (or the login of an account with none).
 *
 * Example #1: Then the bug should be assigned to "Developer Test"
 * Example #2: Then the bug should be assigned to "Owner Test"
 * Example #3: And the bug should be assigned to "Developer Test"
 * Example #4: Then the bug should be assigned to "Reporter Test"
 * Example #5: Then the bug should be assigned to "Owner Test"
 *
 */
Then(/^the bug should be assigned to "([^"]*)"$/, async function (who) {
  const result = await waitForValue(() => row(this, 'Assignee'), (v) => new RegExp(`(^|\\s)${who.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`, 'i').test(v), budget(this));
  if (!result.ok) throw friendly({ message: `Expected the bug to be assigned to ${who}, but its Assignee is "${result.value || 'not shown'}".`, hint: 'The Assignee row shows the real name of the account.' });
});

/**
 * Assert that an account is in the CC list of the open bug, by its login.
 *
 * Example #1: Then the CC list of the bug should include "owner@example.com"
 * Example #2: Then the CC list of the bug should include "reporter@example.com"
 * Example #3: And the CC list of the bug should include "developer@example.com"
 * Example #4: Then the CC list of the bug should include "viewer@example.com"
 * Example #5: Then the CC list of the bug should include "owner@example.com"
 *
 */
Then(/^the CC list of the bug should include "([^"]*)"$/, async function (login) {
  const options = await this.page.locator('select#cc option').allInnerTexts().catch(() => []);
  if (!options.some((o) => exactly(login).test(o))) {
    throw friendly({ message: `Expected ${login} in the CC list of the bug, but it holds ${options.length ? options.map((o) => `"${tidy(o)}"`).join(', ') : 'nobody the page shows'}.`, hint: 'The CC list shows to an account that may change it; add someone with When I add "…" to the CC of the bug.' });
  }
});

/**
 * Assert the keywords of the open bug hold a keyword.
 *
 * Example #1: Then the keywords of the bug should include "export"
 * Example #2: Then the keywords of the bug should include "login"
 * Example #3: And the keywords of the bug should include "export"
 * Example #4: Then the keywords of the bug should include "login"
 * Example #5: Then the keywords of the bug should include "export"
 *
 */
Then(/^the keywords of the bug should include "([^"]*)"$/, async function (keyword) {
  const read = async () => {
    const field = this.page.locator('#keywords');
    if (await field.count()) return tidy(await field.inputValue());
    return row(this, 'Keywords');
  };
  const result = await waitForValue(read, (v) => v.split(/[\s,]+/).some((k) => k.toLowerCase() === keyword.toLowerCase()), budget(this));
  if (!result.ok) throw friendly({ message: `Expected the keywords of the bug to include "${keyword}", but they are "${result.value || ''}".`, hint: 'Keywords are separated by commas.' });
});

/**
 * Assert that the open bug depends on another, by its summary.
 *
 * Example #1: Then the bug should depend on "Attachments larger than 2 MB fail"
 * Example #2: Then the bug should depend on "Webship test first"
 * Example #3: And the bug should depend on "Exported reports have no date"
 * Example #4: Then the bug should depend on "Webship test blocker"
 * Example #5: Then the bug should depend on "Attachments larger than 2 MB fail"
 *
 */
Then(/^the bug should depend on "([^"]*)"$/, async function (summary) {
  const other = await bugNamed(this, summary);
  const result = await waitForValue(() => row(this, 'Depends on'), (v) => new RegExp(`(^|\\D)${other.id}(\\D|$)`).test(v), budget(this));
  if (!result.ok) throw friendly({ message: `Expected the bug to depend on bug ${other.id} ("${summary}"), but it depends on "${result.value || 'nothing'}".`, hint: 'The "Depends on" row lists the numbers of the bugs.' });
});

/**
 * Assert that the open bug lists an attachment of that description.
 *
 * Example #1: Then the bug should have the attachment "What I saw"
 * Example #2: Then the bug should have the attachment "The error the upload ends with"
 * Example #3: And the bug should have the attachment "The steps"
 * Example #4: Then the bug should have the attachment "A test file"
 * Example #5: Then the bug should have the attachment "Notes"
 *
 */
Then(/^the bug should have the attachment "([^"]*)"$/, async function (description) {
  const link = this.page.locator('#attachment_table a').filter({ hasText: description });
  await assertPresence(link, null, { label: `the attachment "${description}"`, hint: 'The Attachments table of the bug lists each file by its description.', timeout: budget(this) });
});

/**
 * Assert that the open bug is kept to a group (its box checked), or open to everyone ("should not be kept").
 *
 * Example #1: Then the bug should be kept to the group "Webship insiders"
 * Example #2: Then the bug should not be kept to the group "Webship insiders"
 * Example #3: And the bug should be kept to the group "Webship insiders"
 * Example #4: But the bug should not be kept to the group "Webship insiders"
 * Example #5: Then the bug should be kept to the group "Webship insiders"
 *
 */
Then(/^the bug should( not)? be kept to the group "([^"]*)"$/, async function (notCase, group) {
  const box = this.page.locator(`input[name="groups"][value="${group.replace(/"/g, '\\"')}"]`).first();
  const result = await waitForValue(() => box.isChecked({ timeout: 1000 }), (checked) => checked === !notCase, budget(this));
  if (!result.ok) throw friendly({ message: `Expected the bug ${notCase ? 'not ' : ''}to be kept to the group "${group}", but it is${result.value ? '' : ' not'}.`, hint: 'Only a member of the group sees its box on the bug\'s page.' });
});

/**
 * Assert that the session may not change the status of the open bug (the page offers it no status list), as a reporter
 * on someone else's bug or a viewer.
 *
 * Example #1: Then I should not be able to change the status of the bug
 * Example #2: Then we should not be able to change the status of the bug
 * Example #3: And I should not be able to change the status of the bug
 * Example #4: But I should not be able to change the status of the bug
 * Example #5: Then should not be able to change the status of the bug
 *
 */
Then(/^(I |we )*should not be able to change the status of the bug$/, async function (pronounCase) {
  await openBug(this);
  if (await this.page.locator('#bug_status').count()) {
    throw friendly({ message: 'Expected no status list on the bug\'s page, but the page offers one.', hint: 'The reporter of a bug, its assignee and an account with editbugs may change its status.' });
  }
});

/**
 * Open a bug by its summary and assert that the site refuses it to the session ("Bug Access Denied"): a bug kept to a
 * group the account is not in. The bug is found as the managing account.
 *
 * Example #1: Then I should be refused the bug "The release checklist of the site"
 * Example #2: Then we should be refused the bug "Webship test kept"
 * Example #3: And I should be refused the bug "The release checklist of the site"
 * Example #4: But I should be refused the bug "Webship test kept"
 * Example #5: Then should be refused the bug "The release checklist of the site"
 *
 */
Then(/^(I |we )*should be refused the bug "([^"]*)"$/, async function (pronounCase, summary) {
  const bug = await bugNamed(this, summary);
  await open(this, `/show_bug.cgi?id=${bug.id}`);
  const result = await waitForValue(() => pageTitle(this), (t) => /^Bug Access Denied$/i.test(t), budget(this));
  if (!result.ok) throw friendly({ message: `Expected the bug ${bug.id} ("${summary}") to be refused, but the page is "${result.value}".`, hint: 'A bug kept to a group is refused to an account outside it, and to a visitor.' });
});

// ---------------------------------------------------------------------------
// After a scenario
// ---------------------------------------------------------------------------

// The bugs a scenario made, closed as the managing account (Bugzilla's API removes no bug). A failure to close one is
// reported but does not fail the scenario.
After(async function () {
  const made = this.bugzilla && this.bugzilla.made;
  if (!made || !made.size) return;
  for (const id of made) {
    try { await closeBug(this, id); } catch (err) { console.warn(`The bug ${id} a scenario made could not be closed: ${err.message}`); }
  }
  made.clear();
});

AfterAll(async function () {
  await managerContexts.dispose();
});
