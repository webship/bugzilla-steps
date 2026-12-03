'use strict';

// Shared helpers for the step files of this pack.
//
// Not a step file: it registers no step definitions and no hooks. It holds the plumbing the steps use and that
// another pack can require instead of copying: the wait budget, presence assertions with friendly errors, URL
// building, the users registry, signing in (the form, and a session put back), the site's JSON-RPC API as the
// managing account (the test content a scenario makes and closes), and the bugs a scenario made, which are closed
// after it.
//
// Everything here builds on webship-js's own helpers (`gotoUrl`, `smartSettle`, `waitForPageLoad`, `friendly`) so the
// steps behave like the core webship-js steps.

const { gotoUrl, smartSettle, waitForPageLoad, friendly } = require('webship-js/tests/step-definitions/webship');

let playwright;
try { playwright = require('playwright'); } catch { playwright = require(require.resolve('playwright', { paths: [require.resolve('webship-js/package.json')] })); }

/**
 * The per-assertion wait budget: `minWaitTime.page` from cucumber.js, at least 10 seconds, so a slow page does not fail
 * an assertion that would pass a moment later. Kept below webship-js's 45 second step timeout.
 *
 * @param {object} world
 * @returns {number}
 */
function budget(world) {
  return Math.max((world && world.minWaitTime && world.minWaitTime.page) || 0, 10000);
}

/**
 * Escape a literal string for use in a RegExp.
 *
 * @param {string} text
 * @returns {string}
 */
function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A RegExp that matches the whole text (ignoring surrounding space and case), for exact names and labels.
 *
 * @param {string} text
 * @returns {RegExp}
 */
function exactly(text) {
  return new RegExp('^\\s*' + escapeRegExp(text) + '\\s*$', 'i');
}

/**
 * Collapse runs of white space and trim.
 *
 * @param {string} text
 * @returns {string}
 */
function tidy(text) {
  return String(text === null || text === undefined ? '' : text).replace(/\s+/g, ' ').trim();
}

/**
 * Run an action and rethrow its failure as a friendly error (action, target, cause and a hint) instead of
 * Playwright's raw timeout stack.
 *
 * @param {string} label
 * @param {string} target
 * @param {Function} fn
 * @param {string} hint
 */
async function actOrExplain(label, target, fn, hint) {
  try {
    return await fn();
  } catch (err) {
    if (err && err.stack === err.message && /Hint:/.test(err.message)) throw err;
    throw friendly({ action: label, target, cause: err, hint });
  }
}

/**
 * Wait until a locator has (or, with `notCase`, no longer has) a visible match and fail with a friendly error
 * otherwise: the wait and the assertion are one call, so content that arrives a moment late still passes.
 *
 * @param {import('playwright').Locator} locator
 * @param {string|null|undefined} notCase
 * @param {{label: string, hint: string, timeout: number}} options
 */
async function assertPresence(locator, notCase, { label, hint, timeout }) {
  try {
    await locator.first().waitFor({ state: notCase ? 'hidden' : 'visible', timeout });
  } catch {
    throw friendly({
      message: notCase ? `Expected not to see ${label}, but it is still on the page.` : `Expected to see ${label}, but it did not appear within ${timeout} ms.`,
      hint,
    });
  }
}

/**
 * Poll a reader until its value satisfies a test, and return the last value read, so a value that changes a moment
 * after the action still passes.
 *
 * @param {Function} read - async () => value
 * @param {Function} test - (value) => boolean
 * @param {number} timeout
 * @returns {Promise<{ok: boolean, value: *}>}
 */
async function waitForValue(read, test, timeout) {
  const deadline = Date.now() + timeout;
  let value;
  for (;;) {
    try { value = await read(); } catch { value = undefined; }
    if (value !== undefined && test(value)) return { ok: true, value };
    if (Date.now() >= deadline) return { ok: false, value };
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/**
 * The site root without a trailing slash.
 *
 * @param {object} world
 * @returns {string}
 */
function siteRoot(world) {
  return String(world.launchUrl).replace(/\/+$/, '');
}

/**
 * Join the site root and a path with exactly one slash. Absolute URLs pass through.
 *
 * @param {object} world
 * @param {string} url
 * @returns {string}
 */
function siteUrl(world, url) {
  if (!url) return siteRoot(world);
  if (/^https?:\/\//i.test(url)) return url;
  return siteRoot(world) + '/' + String(url).replace(/^\/+/, '');
}

/**
 * Open a page of the site and wait for it to settle.
 *
 * @param {object} world
 * @param {string} url
 */
async function open(world, url) {
  await gotoUrl(world.page, siteUrl(world, url));
  await world.page.waitForSelector('body', { state: 'attached', timeout: budget(world) });
  await waitForPageLoad(world.page, (world.minWaitTime && world.minWaitTime.page) || 3000);
}

/**
 * The title of the page on screen, the way the site names its pages and its refusals ("Bug Access Denied").
 *
 * @param {object} world
 * @returns {Promise<string>}
 */
async function pageTitle(world) {
  return tidy(await world.page.title().catch(() => ''));
}

/**
 * A user of the `users` registry in cucumber.js (`worldParameters.users`): its login (an email address), its password
 * and the real name the site shows.
 *
 * @param {object} world
 * @param {string} handle
 * @returns {{username: string, password: string, name: string}}
 */
function resolveUser(world, handle) {
  const users = (world.parameters && world.parameters.users) || {};
  const entry = users[handle];
  if (!entry) {
    throw friendly({
      message: `The account "${handle}" is not in the users registry. Known accounts: ${Object.keys(users).join(', ') || '(none)'}.`,
      hint: `Add it to worldParameters.users in cucumber.js: users: { ${handle}: { username: '${handle}@example.com', password: process.env.BUGZILLA_${handle.toUpperCase()}_PASSWORD, name: '...' } }. The account itself is made once by the build of the site, never by a feature.`,
    });
  }
  const username = entry.username || handle;
  const password = typeof entry === 'string' ? entry : entry.password;
  if (!password) {
    throw friendly({
      message: `The account "${handle}" has no password in the users registry.`,
      hint: `Set worldParameters.users.${handle}.password in cucumber.js, from an environment variable.`,
    });
  }
  return { username, password, name: entry.name || '' };
}

/**
 * The login of the account the browser's session is of, read from the site's header ("Log out <login>"); an empty
 * string for a visitor.
 *
 * @param {object} world
 * @returns {Promise<string>}
 */
async function currentUser(world) {
  const r = await world.context.request.get(siteUrl(world, '/index.cgi'), { ignoreHTTPSErrors: true, failOnStatusCode: false, maxRedirects: 0 }).catch(() => null);
  if (!r || r.status() !== 200) return '';
  const html = await r.text().catch(() => '');
  const m = html.match(/href="index\.cgi\?logout=1"[^>]*>Log(?:&nbsp;|\s)+out<\/a>(?:&nbsp;|\s)*([^<\s]+)/i);
  return m ? decodeEntities(m[1].trim()) : '';
}

/**
 * The text of an HTML fragment's entities: the site writes "@" in a login as "&#64;", as it does every address.
 *
 * @param {string} text
 * @returns {string}
 */
function decodeEntities(text) {
  return String(text)
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}

/**
 * The real name the site shows for the account the browser's session is of (its name on its preferences page); an
 * empty string for a visitor.
 *
 * @param {object} world
 * @returns {Promise<string>}
 */
async function currentName(world) {
  const r = await world.context.request.get(siteUrl(world, '/userprefs.cgi?tab=account'), { ignoreHTTPSErrors: true, failOnStatusCode: false, maxRedirects: 0 }).catch(() => null);
  if (!r || r.status() !== 200) return '';
  const html = await r.text().catch(() => '');
  const tag = (html.match(/<input[^>]*\bname="realname"[^>]*>/) || [''])[0];
  return tidy(decodeEntities((tag.match(/\bvalue="([^"]*)"/) || ['', ''])[1]));
}

/**
 * Forget the browser's session: the page is emptied first, so no request of the site brings a new session back.
 *
 * @param {object} world
 */
async function dropSession(world) {
  if (world.page.url() !== 'about:blank') await world.page.goto('about:blank').catch(() => {});
  await world.context.clearCookies();
}

/**
 * Fill and submit the login form with a login and a password. It asserts nothing. The session is not tied to the
 * browser's address (the box the form checks by default), which a test runner behind a proxy may change.
 *
 * @param {object} world
 * @param {string} username
 * @param {string} password
 */
async function submitLogin(world, username, password) {
  const page = world.page;
  await open(world, '/index.cgi?GoAheadAndLogIn=1');
  await actOrExplain('fill in the login form for', username, async () => {
    const form = page.locator('form[name="login"]').last();
    await form.locator('#Bugzilla_login').waitFor({ state: 'visible', timeout: budget(world) });
    await form.locator('#Bugzilla_login').fill(username);
    await form.locator('#Bugzilla_password').fill(password);
    const restrict = form.locator('#Bugzilla_restrictlogin');
    if (await restrict.count() && await restrict.isChecked()) await restrict.uncheck();
    await form.locator('#log_in').click();
  }, 'The login form (#Bugzilla_login, #Bugzilla_password and its "Log in" button) did not show at index.cgi?GoAheadAndLogIn=1. A session that is already open is sent to the front page instead.');
  await smartSettle(page, 2000);
}

const sessions = new Map();

/**
 * Sign in with an account of the users registry and make sure the session is that account's. An account that is
 * already signed in is kept; an account that signed in earlier in the run gets its session back; otherwise the account
 * goes through the login form.
 *
 * @param {object} world
 * @param {string} handle
 */
async function signInAs(world, handle) {
  const user = resolveUser(world, handle);
  const key = siteRoot(world) + '|' + handle;
  if ((await currentUser(world)) === user.username) {
    if (world.page.url() === 'about:blank' || !world.page.url().startsWith(siteRoot(world))) await open(world, '/index.cgi');
    return;
  }
  await dropSession(world);
  const saved = sessions.get(key);
  if (saved) {
    await world.context.addCookies(saved);
    if ((await currentUser(world)) === user.username) {
      await open(world, '/index.cgi');
      return;
    }
    sessions.delete(key);
    await dropSession(world);
  }
  await submitLogin(world, user.username, user.password);
  const result = await waitForValue(() => currentUser(world), (login) => login === user.username, budget(world));
  if (!result.ok) {
    const error = tidy(await world.page.locator('#error_msg').first().innerText({ timeout: 1500 }).catch(() => ''));
    throw friendly({
      message: `Logging in as "${handle}" (login "${user.username}") did not work${error ? `: the site says "${error}"` : `; the page is ${world.page.url()} ("${await pageTitle(world)}")`}.`,
      hint: 'Check the login (its email address) and the password of this account in worldParameters.users of cucumber.js, and that the account exists on the site and is not disabled.',
    });
  }
  sessions.set(key, await world.context.cookies());
}

// ---------------------------------------------------------------------------
// The site's JSON-RPC API, as the managing account
// ---------------------------------------------------------------------------

const managers = new Map();

/** The managing accounts' request contexts of a run, all of them, and their end. */
const managerContexts = {
  async dispose() {
    for (const manager of managers.values()) await manager.ctx.dispose().catch(() => {});
    managers.clear();
  },
};

/**
 * A request context of its own for the managing account (`worldParameters.manager`, a handle of the users registry),
 * for the test content a scenario makes and closes. It never touches the browser's session.
 *
 * @param {object} world
 * @returns {Promise<{ctx: import('playwright').APIRequestContext, user: object}>}
 */
async function managerContext(world) {
  const handle = (world.parameters && world.parameters.manager) || 'owner';
  const key = siteRoot(world) + '|' + handle;
  if (managers.has(key)) return managers.get(key);
  const user = resolveUser(world, handle);
  const ctx = await playwright.request.newContext({ baseURL: siteRoot(world), ignoreHTTPSErrors: true });
  const manager = { ctx, user, handle };
  managers.set(key, manager);
  const check = await rpcRaw(manager, 'User.valid_login', { login: user.username });
  if (check.error || check.result !== true) {
    managers.delete(key);
    await ctx.dispose();
    throw friendly({
      message: `The managing account "${handle}" could not use the JSON-RPC API of ${siteRoot(world)} for the test content${check.error ? ` (${check.error.message})` : ''}.`,
      hint: 'Check worldParameters.manager and its account in worldParameters.users of cucumber.js: its login and password, and that it is not disabled.',
    });
  }
  return manager;
}

/**
 * One JSON-RPC 1.0 call as the managing account: its login and password in the request's body (a POST), never in the
 * URL. The answer as it comes: { result, error }.
 *
 * @param {{ctx: import('playwright').APIRequestContext, user: object}} manager
 * @param {string} method
 * @param {object} params
 */
async function rpcRaw(manager, method, params) {
  const r = await manager.ctx.post('/jsonrpc.cgi', {
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    data: JSON.stringify({ method, params: [{ ...params, Bugzilla_login: manager.user.username, Bugzilla_password: manager.user.password }], id: 1 }),
    failOnStatusCode: false,
  });
  let body = null;
  try { body = await r.json(); } catch { body = null; }
  if (!body) return { result: null, error: { code: r.status(), message: `the site answered ${r.status()} with no JSON` } };
  return { result: body.result, error: body.error || null };
}

/**
 * One JSON-RPC call as the managing account; its result, or a friendly error that says what could not be done.
 *
 * @param {object} world
 * @param {string} method
 * @param {object} params
 * @param {string} what
 * @param {string} hint
 */
async function rpc(world, method, params, what, hint) {
  const manager = await managerContext(world);
  const r = await rpcRaw(manager, method, params);
  if (r.error) throw friendly({ message: `Could not ${what}: the site says "${r.error.message}".`, hint });
  return r.result;
}

/** The product a step names, else the one of cucumber.js. */
function productName(world, which) {
  return String(which || (world.bugzilla && world.bugzilla.product) || (world.parameters && world.parameters.product) || 'Webship site');
}

/**
 * The bugs of a product whose summary is the text, open or closed.
 *
 * @param {object} world
 * @param {string} product
 * @param {string} summary
 * @param {boolean} [openOnly]
 * @returns {Promise<object[]>}
 */
async function findBugs(world, product, summary, openOnly) {
  const result = await rpc(world, 'Bug.search', { product, summary, ...(openOnly ? { resolution: '---' } : {}), include_fields: ['id', 'summary', 'status', 'resolution', 'component'] },
    `look for the bug "${summary}"`, 'The managing account must see the product\'s bugs.');
  return ((result && result.bugs) || []).filter((b) => exactly(summary).test(b.summary));
}

/**
 * The one bug of a summary in a product (the step's, else the last one a scenario used): the open one first.
 *
 * @param {object} world
 * @param {string} summary
 * @param {string} [product]
 * @returns {Promise<object>}
 */
async function bugNamed(world, summary, product) {
  const name = productName(world, product);
  const found = await findBugs(world, name, summary);
  if (!found.length) throw friendly({ message: `There is no bug "${summary}" in the product ${name}.`, hint: 'Make it first with Given there is a bug "…" in the product "…".' });
  return found.find((b) => !b.resolution) || found[found.length - 1];
}

/**
 * Remember a bug a scenario made, so it is closed after the scenario.
 *
 * @param {object} world
 * @param {number|string} id
 */
function remember(world, id) {
  world.bugzilla = world.bugzilla || {};
  world.bugzilla.made = world.bugzilla.made || new Set();
  world.bugzilla.made.add(String(id));
}

/**
 * Close a bug, as the managing account: Bugzilla's API removes no bug, so a bug of a test is resolved as INVALID (a
 * closed bug leaves the lists of open bugs). One already closed is left as it is.
 *
 * @param {object} world
 * @param {number|string} id
 */
async function closeBug(world, id) {
  const got = await rpc(world, 'Bug.get', { ids: [Number(id)], include_fields: ['id', 'status', 'resolution'] }, `read the bug ${id}`, 'The managing account must see the bug.');
  const bug = ((got && got.bugs) || [])[0];
  if (!bug || bug.resolution) return;
  await rpc(world, 'Bug.update', { ids: [Number(id)], status: 'RESOLVED', resolution: 'INVALID' }, `close the bug ${id}`,
    'The managing account must work the product\'s bugs (editbugs, as the owner of the Workspace\'s site has).');
}

/**
 * File a bug as the managing account: the product's first component and its version, confirmed.
 *
 * @param {object} world
 * @param {string} product
 * @param {string} summary
 * @param {{component?: string, description?: string}} [options]
 * @returns {Promise<number>}
 */
async function makeBug(world, product, summary, options = {}) {
  const got = await rpc(world, 'Product.get', { names: [product], include_fields: ['components.name', 'components.is_active', 'versions.name', 'versions.is_active'] },
    `read the product ${product}`, 'The product must exist and the managing account must file bugs in it.');
  const p = ((got && got.products) || [])[0];
  if (!p) throw friendly({ message: `There is no product "${product}" the managing account may file bugs in.`, hint: 'Name the product as the site names it (Webship site).' });
  const components = (p.components || []).filter((c) => c.is_active !== false).map((c) => c.name);
  const versions = (p.versions || []).filter((v) => v.is_active !== false).map((v) => v.name);
  const component = options.component || components[0];
  const made = await rpc(world, 'Bug.create', {
    product, component, version: versions.includes('unspecified') ? 'unspecified' : versions[0], summary,
    description: options.description || 'Made by a test scenario; it is closed after the scenario.', op_sys: 'All', platform: 'All', status: 'CONFIRMED',
  }, `file the bug "${summary}"`, 'The managing account must be allowed to file bugs in the product.');
  remember(world, made.id);
  return made.id;
}

module.exports = {
  budget,
  escapeRegExp,
  exactly,
  tidy,
  actOrExplain,
  assertPresence,
  waitForValue,
  siteRoot,
  siteUrl,
  open,
  pageTitle,
  resolveUser,
  currentUser,
  currentName,
  dropSession,
  submitLogin,
  signInAs,
  managerContext,
  managerContexts,
  rpc,
  productName,
  findBugs,
  bugNamed,
  remember,
  closeBug,
  makeBug,
};
