<p align="center"><img src="https://raw.githubusercontent.com/webship/bugzilla-steps/2.0.x/assets/logo.png" alt="Bugzilla logo" width="64"></p>

# bugzilla-steps

[![Test](https://github.com/webship/bugzilla-steps/actions/workflows/test.yml/badge.svg)](https://github.com/webship/bugzilla-steps/actions/workflows/test.yml)

<!-- links:start -->
**Links:** [npm](https://www.npmjs.com/package/@webship-js/bugzilla-steps) · [GitHub](https://github.com/webship/bugzilla-steps) · [Issues](https://github.com/webship/bugzilla-steps/issues) · [Releases](https://github.com/webship/bugzilla-steps/releases) · [Docs](https://webship.co/docs/webship-js/2.0.x/bugzilla-step-definitions) · [Webship-js](https://webship.co/docs/webship-js/2.0.x)
<!-- links:end -->

Cucumber step definitions for testing Bugzilla, the open-source bug tracker, with
[webship-js](https://webship.co/docs/webship-js/2.0.x), a BDD browser automation harness built on Playwright and
Cucumber-js. The pack covers what a bug goes through:

- **logging in and out**: an account of the users registry by its handle (Bugzilla logs in with the email address),
  the login form, a refused login, who the session is, logging out;
- **filing a bug** through the form, which starts unconfirmed for a reporter;
- **one bug**: its status and resolution through the workflow, a comment, its assignee, its CC list, its keywords, a
  dependency, a group it is kept to, an attachment, each through its page;
- **the lists**: the open bugs of a product, the quick search, My Bugs;
- **what an account may not do**: the site's own refusals, each a page of its own title ("Bug Access Denied", "No
  Products", "Product Edit Access Denied", "Authorization Required", "Invalid Login Or Password"), and a status a
  reporter may not change.

The steps make and close their test content through the site's own JSON-RPC API, as a managing account, with its login
and password in the request's body (a POST, never in a URL). Bugzilla's API removes no bug: a bug a scenario made is
closed after it (RESOLVED INVALID), which takes it out of every list of open bugs; the Webship Workspace's
`cmd-tools-bugzilla-cli.sh <site> --tidy`, or the build script's `TIDY_ONLY=1`, removes them with Bugzilla's own
removal.

No step phrase names the platform: a scenario reads `When I set the status of the bug to "IN_PROGRESS"` and
`Then I should be refused with "Bug Access Denied"`.

CI builds a real Bugzilla site with [DDEV](https://ddev.com) on the runner (Bugzilla 5.2 at a pinned commit, served by
its own image built from its Dockerfile, on the project's own MariaDB, set up by its own checksetup.pl, with the accounts
of the suite and the sample bugs), runs the whole suite against it twice on every push and pull request, removes what
each run closed and checks the site then holds what it held before, then runs the assertions that must fail; see
[The test site](#the-test-site) and [`.github/workflows/test.yml`](.github/workflows/test.yml).

## Logging in first

Every scenario starts by logging in, so these are the steps to know first:

| Step | What it does |
| --- | --- |
| `Given I am a logged in user with the "developer" user` | Logs in as an account of the users registry, by its handle. The first time in a run through the login form, then its session is put back |
| `When I log in with the "developer" user` | Fills and submits the login form with the account's login and password, and asserts nothing: for scenarios about the login itself |
| `When I log in as "developer@example.com" with the password "wrong"` | The same with a login and a password as typed |
| `Given I am not logged in` | The browser forgets its session |
| `When I log out` | Logs out through the site's header link, and waits until the session is a visitor's |
| `Then I should be logged in as "Developer Test"` | The session is the account's: its real name as the site shows it, or its login (`"developer@example.com"`) |
| `Then I should not be logged in` | The session is a visitor's |
| `Then the login should be refused with "is not valid"` | The login was refused with that message ("The login or password you entered is not valid.") |
| `Then I should be refused with "Invalid Login Or Password"` | The site answered with its refusal of that title (any of its refusals) |

```gherkin
Scenario: An account logs in through the form and out again
  Given I am not logged in
  When I log in with the "developer" user
  Then I should be logged in as "Developer Test"
  When I log out
  Then I should not be logged in
```

## From nothing to a green run

What the machine needs: Docker, [DDEV](https://ddev.com), git, python3, and Node.js 24 or later with npm. Bugzilla and
its database run in DDEV's containers.

**1. The site.** The pack's own build script (the one CI runs) makes the site in a DDEV project: Bugzilla 5.2 at the
commit it pins, its own image (`webship-bugzilla:5.2-35b7162b64c2`, built from Bugzilla's Dockerfile when the tag is
missing: about 20 minutes the first time, mostly Ubuntu's packages; a minute or two after), MariaDB 11.4, its
checksetup.pl, the four accounts of [Test users](#test-users), the product Webship site and its sample bugs (see
[The test site](#the-test-site)).

```bash
git clone https://github.com/webship/bugzilla-steps.git
SITE_DIR="$PWD/bugzilla-site" bugzilla-steps/.github/scripts/build-ddev-site.sh
```

The site answers at `https://bugzillasteps.ddev.site`. In the [Webship Workspace](https://github.com/webship/workspace)
(container-based, DDEV by default), its Bugzilla plugin builds the same site in a sites folder, on DDEV, Docker Compose,
Podman or Kubernetes, and wires this pack into the testing setup of the site:

```bash
bash core/scripts/plugins.sh --require bugzilla --with-needs
bash core/scripts/plugins.sh --activate bugzilla --with-needs
bash core/scripts/plugins.sh --install bugzilla
bash dev/cmd-bugzilla-project.sh bzsite --install --add-users --sample-content
bash dev/cmd-tools-testing.sh bzsite --run
```

**2. A test project.**

```bash
mkdir bugzilla-tests && cd bugzilla-tests
npm init -y
npm install --save-dev webship-js @webship-js/bugzilla-steps
npx init-webship-js
```

**3. `cucumber.js`.** Add the pack's step definitions after webship-js's own, and give the world its parameters:

```javascript
require: [
  'node_modules/webship-js/tests/step-definitions/**/*.js',
  'node_modules/@webship-js/bugzilla-steps/tests/step-definitions/**/*.js',
],
tags: process.env.CUCUMBER_TAGS || 'not @wip and not @must-fail',
worldParameters: {
  launchUrl: process.env.LAUNCH_URL || 'https://bugzillasteps.ddev.site',
  // The account that makes and closes test content through the site's JSON-RPC API: one that works the product's bugs.
  manager: process.env.MANAGER || 'owner',
  // The product a step works in when it names none.
  product: process.env.PRODUCT || 'Webship site',
  users: {
    owner: { username: process.env.BUGZILLA_OWNER_USER || 'owner@example.com', password: process.env.BUGZILLA_OWNER_PASSWORD, name: 'Owner Test' },
    developer: { username: process.env.BUGZILLA_DEVELOPER_USER || 'developer@example.com', password: process.env.BUGZILLA_DEVELOPER_PASSWORD, name: 'Developer Test' },
    reporter: { username: process.env.BUGZILLA_REPORTER_USER || 'reporter@example.com', password: process.env.BUGZILLA_REPORTER_PASSWORD, name: 'Reporter Test' },
    viewer: { username: process.env.BUGZILLA_VIEWER_USER || 'viewer@example.com', password: process.env.BUGZILLA_VIEWER_PASSWORD, name: 'Viewer Test' },
  },
  // … webship-js's own parameters (minWaitTime, screenshot, javascript …)
},
```

This repository's own [`cucumber.js`](cucumber.js) is a whole example.

**4. Run.**

```bash
npx cucumber-js                                      # every feature
npx cucumber-js tests/features/bugs.feature          # one feature
CUCUMBER_TAGS=@permissions npx cucumber-js           # one tag
```

## Install

```bash
npm install --save-dev webship-js @webship-js/bugzilla-steps
```

Then add its steps to `cucumber.js`, after those of webship-js, as in [From nothing to a green run](#from-nothing-to-a-green-run).

In the [Webship Workspace](https://webship.co/docs/webship-workspace/1.0.x) (container-based, DDEV by default), the [`@webship.co/workspace-bugzilla`](https://webship.co/docs/webship-workspace/1.0.x/plugins/bugzilla) plugin builds a site and wires this pack into its tests: see [its Install section](https://github.com/webship/workspace-bugzilla#install).

## Steps

### Test content

| Step | What it does |
| --- | --- |
| `Given there is a bug "Webship test status"` | Files a bug through the API as the managing account, confirmed, in the product's first component (`in the component "Interface"` names one, `in the product "Webship site"` another product); an open one of the summary left by a stopped run is closed first. It is closed after the scenario |
| `Given there is no bug "Webship test new"` | Closes any open bug of that summary |

### Filing a bug

| Step | What it does |
| --- | --- |
| `When I file a bug "Webship test new" in the component "Interface"` | Files a bug through the form ("New"), with a description of its own or `with the description "…"`; it is closed after the scenario |

### One bug

| Step | What it does |
| --- | --- |
| `When I open the bug "Exported reports have no date"` | Opens a bug by its summary (the open one first) |
| `When I set the status of the bug to "IN_PROGRESS"` | A status the workflow allows; a closed one `with the resolution "FIXED"` |
| `When I add the comment "Checked on the test site" to the bug` | A comment, saved |
| `When I assign the bug to "owner@example.com"` | The assignee, by login, through the Assignee's "(edit)" |
| `When I add "reporter@example.com" to the CC of the bug` | Someone in the CC list |
| `When I set the keywords of the bug to "export"` | Its keywords (the site's own) |
| `When I make the bug depend on "Attachments larger than 2 MB fail"` | A dependency, by the other bug's summary |
| `When I keep the bug to the group "Webship insiders"` | Only the group's members see it (`When I open the bug to everyone from the group "…"` undoes it) |
| `When I attach the file "notes.txt" with the description "What I saw" to the bug` | A small text file, through "Add an attachment" |
| `Then the status of the bug should be "RESOLVED FIXED"` | Its status, with its resolution once it is closed |
| `Then the bug should show the comment "…" by "Developer Test"` | A comment, by its author's real name |
| `Then the bug should be assigned to "Owner Test"` | Its assignee |
| `Then the CC list of the bug should include "reporter@example.com"` | Someone in its CC list |
| `Then the keywords of the bug should include "export"` | A keyword |
| `Then the bug should depend on "…"` | A dependency |
| `Then the bug should have the attachment "What I saw"` | An attachment, by its description |
| `Then the bug should be kept to the group "Webship insiders"` | The group's box is checked (`should not be kept` for the opposite) |

### The lists

| Step | What it does |
| --- | --- |
| `When I open the bugs of the product "Webship site"` | The open bugs of the product |
| `When I search for "email address"` | The quick search of the front page (open bugs) |
| `When I open my bugs` | The open bugs the account reported or is assigned |
| `Then the bug list should show "…"` | A bug of the list on screen, by its summary (`should not show` for the opposite) |
| `Then the bug list should be empty` | "Zarro Boogs found." |

### What an account may not do

| Step | What it does |
| --- | --- |
| `Then I should not be able to change the status of the bug` | The bug's page offers no status list: a reporter on someone else's bug, a viewer |
| `Then I should be refused the bug "The release checklist of the site"` | The site refuses the bug ("Bug Access Denied"): one kept to a group the account is not in, or to a visitor |
| `Then I should be refused with "No Products"` | The site answered with its refusal of that title |

```gherkin
Scenario: A viewer files nothing and changes nothing
  Given I am a logged in user with the "viewer" user
  When I go to "/enter_bug.cgi"
  Then I should be refused with "No Products"
  When I open the bug "The login page does not keep the email address"
  And I fill in "Additional Comments" with "Webship test comment of a viewer"
  And I press "Save Changes"
  Then I should be refused with "Product Edit Access Denied"
```

## Rules of a suite

- Log in by a handle of the users registry; never write a password into a feature.
- Never create or delete an account in a suite: accounts are configuration, made by the build of the site.
- Change only what the scenario made: a status, a comment, the assignee, CC, keywords, a dependency and an attachment go
  on a bug of `Given there is a bug "…"` or one the scenario filed, which is closed after it. A comment stays in the
  bug's history.
- Name test content "Webship test …": the Workspace's `cmd-tools-bugzilla-cli.sh <site> --tidy` (or the build script's
  `TIDY_ONLY=1`) removes it, since Bugzilla's API removes no bug.
- The site answers a refusal with a page of its own title and status 200: no scenario needs `@js-off`.

## Users and roles

The accounts this suite signs in as, each with a real role of Bugzilla (the build makes them with its own tools).

| User | Role in Bugzilla | What they can do |
| --- | --- | --- |
| `owner` | groups editcomponents, editbugs, canconfirm | Manages components, works bugs |
| `developer` | groups editbugs, canconfirm | Works bugs |
| `reporter` | (no group) | Files and edits own bugs |
| `viewer` | (no group) | Reads and comments; edits only bugs they reported or are assigned |

Roles as Bugzilla documents them: https://bugzilla.readthedocs.io/en/latest/administering/users.html

## Test users

The accounts the features log in as, each with the password `dD.123123ddd`:

| Handle | Login | Name | In the product Webship site |
| --- | --- | --- | --- |
| `owner` | `owner@example.com` | Owner Test | Manages its components, works its bugs (editcomponents, editbugs, canconfirm; a reporter and insider): the managing account |
| `developer` | `developer@example.com` | Developer Test | Works its bugs (editbugs, canconfirm; a reporter and insider); the components' default assignee |
| `reporter` | `reporter@example.com` | Reporter Test | Files bugs and changes its own (a reporter) |
| `viewer` | `viewer@example.com` | Viewer Test | Reads the bugs everyone sees (in no group) |

editbugs comes with a role only: Bugzilla's installer gives it to every account (its pattern `.*`), which the build
clears.

## The test site

`.github/scripts/build-ddev-site.sh` builds it; `COUNTS_ONLY=1` makes it print what the site holds (bugs, open bugs,
comments, attachments, accounts, products, components), which CI compares before and after each run, and
`TIDY_ONLY=1` removes the bugs a run left. The product Webship site has two components, Interface and Back end, and
two groups: its reporters (only they file and change its bugs) and its insiders (a bug may be kept to them). Its
sample bugs:

- "The login page does not keep the email address": by the reporter, IN_PROGRESS, assigned to the developer, the
  owner in CC, the keyword login, with a comment;
- "Exported reports have no date": by the reporter, CONFIRMED, the keyword export;
- "Attachments larger than 2 MB fail": by the reporter, RESOLVED FIXED, with an attachment and two comments;
- "The upload error page has no way back": by the owner, VERIFIED FIXED, depending on the one above;
- "The release checklist of the site": by the owner, CONFIRMED, kept to the insiders;
- "The search does not find words with an apostrophe": by the reporter, UNCONFIRMED.

The features read them and never change them.

## The assertions that must fail

`tests/must-fail/` holds scenarios that assert something that is not true on the test site; `npm run test:must-fail`
runs them and checks that each fails at its last step with the message its description announces, and a hint. A step
that cannot fail proves nothing.

## Logo

The logo is Bugzilla's own, its 64-pixel icon as Bugzilla's source ships it (`images/favicon.ico`), under Bugzilla's
licence, the Mozilla Public License 2.0. It names the platform the pack tests.

## Sponsor

Webship-js, its step packs, Webship Workspace and its plugins are free and open source. If they help your team, please [sponsor Webship](https://webship.co/sponsor). Sponsorship keeps them working with every new release of the platforms they test.

## License

MIT (see `LICENSE`).
