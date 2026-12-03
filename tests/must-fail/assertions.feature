@must-fail
Feature: Assertions that must fail
  Each scenario asserts something that is not true on the test site: its last step must fail with the message its
  description announces, and a hint. The scenarios only read; tests/check-must-fail.js runs them.

  Scenario: A session that is not the account named
    Fails with: Expected the session to be "Owner Test", but it is Developer Test (login "developer@example.com").
    Given I am a logged in user with the "developer" user
    Then I should be logged in as "Owner Test"

  Scenario: A session when nobody is logged in
    Fails with: Expected the session to be "Developer Test", but nobody is logged in.
    Given I am not logged in
    Then I should be logged in as "Developer Test"

  Scenario: A logged in session is not a visitor's
    Fails with: Expected nobody to be logged in, but the session is "developer@example.com"'s.
    Given I am a logged in user with the "developer" user
    Then I should not be logged in

  Scenario: A login that worked is not refused
    Fails with: Expected the login to be refused with "is not valid", but the page ("Bugzilla Main Page") shows no error
    Given I am not logged in
    When I log in with the "developer" user
    Then the login should be refused with "is not valid"

  Scenario: A page that is no refusal
    Fails with: Expected the site to refuse with "Bug Access Denied", but the page is "Bugzilla Main Page"
    Given I am a logged in user with the "developer" user
    When I go to "/index.cgi"
    Then I should be refused with "Bug Access Denied"

  Scenario: A status the bug is not in
    Fails with: Expected the bug to be "RESOLVED FIXED", but it is "IN_PROGRESS".
    Given I am a logged in user with the "developer" user
    When I open the bug "The login page does not keep the email address"
    Then the status of the bug should be "RESOLVED FIXED"

  Scenario: A comment the bug does not have
    Fails with: Expected to see the comment "Webship test nothing" by Developer Test
    Given I am a logged in user with the "developer" user
    When I open the bug "The login page does not keep the email address"
    Then the bug should show the comment "Webship test nothing" by "Developer Test"

  Scenario: An assignee the bug does not have
    Fails with: Expected the bug to be assigned to Owner Test, but its Assignee is
    Given I am a logged in user with the "developer" user
    When I open the bug "The login page does not keep the email address"
    Then the bug should be assigned to "Owner Test"

  Scenario: Someone the CC list does not hold
    Fails with: Expected viewer@example.com in the CC list of the bug, but it holds "owner@example.com".
    Given I am a logged in user with the "developer" user
    When I open the bug "The login page does not keep the email address"
    Then the CC list of the bug should include "viewer@example.com"

  Scenario: A keyword the bug does not have
    Fails with: Expected the keywords of the bug to include "export", but they are "login".
    Given I am a logged in user with the "developer" user
    When I open the bug "The login page does not keep the email address"
    Then the keywords of the bug should include "export"

  Scenario: A dependency the bug does not have
    Fails with: Expected the bug to depend on bug 1 ("The login page does not keep the email address"), but it depends on
    Given I am a logged in user with the "developer" user
    When I open the bug "Exported reports have no date"
    Then the bug should depend on "The login page does not keep the email address"

  Scenario: An attachment the bug does not have
    Fails with: Expected to see the attachment "Webship test nothing"
    Given I am a logged in user with the "developer" user
    When I open the bug "Attachments larger than 2 MB fail"
    Then the bug should have the attachment "Webship test nothing"

  Scenario: A bug that is not kept to a group
    Fails with: Expected the bug to be kept to the group "Webship insiders", but it is not.
    Given I am a logged in user with the "developer" user
    When I open the bug "The login page does not keep the email address"
    Then the bug should be kept to the group "Webship insiders"

  Scenario: A developer may change the status
    Fails with: Expected no status list on the bug's page, but the page offers one.
    Given I am a logged in user with the "developer" user
    When I open the bug "The login page does not keep the email address"
    Then I should not be able to change the status of the bug

  Scenario: An insider is not refused the kept bug
    Fails with: Expected the bug 5 ("The release checklist of the site") to be refused, but the page is "5 – The release checklist of the site".
    Given I am a logged in user with the "developer" user
    Then I should be refused the bug "The release checklist of the site"

  Scenario: A bug the list does not show
    Fails with: Expected the bug list to show "Webship test nothing", but it shows
    Given I am a logged in user with the "developer" user
    When I open the bugs of the product "Webship site"
    Then the bug list should show "Webship test nothing"

  Scenario: A bug the list shows
    Fails with: Expected the bug list not to show "Exported reports have no date", but it does.
    Given I am a logged in user with the "developer" user
    When I open the bugs of the product "Webship site"
    Then the bug list should not show "Exported reports have no date"

  Scenario: A list that is not empty
    Fails with: Expected the bug list to be empty, but it says
    Given I am a logged in user with the "developer" user
    When I search for "email address"
    Then the bug list should be empty

  Scenario: A bug that does not exist
    Fails with: There is no bug "Webship test nothing" in the product Webship site.
    Given I am a logged in user with the "developer" user
    When I open the bug "Webship test nothing"
