@bugs
Feature: Bugs
  A reporter files a bug, which starts unconfirmed; a developer takes a bug through the workflow, comments on it,
  assigns it, adds to its CC, sets its keywords and a dependency, and attaches a file. What a scenario makes is closed
  after it.

  Scenario: A reporter files a bug, which starts unconfirmed
    Given there is no bug "Webship test filed"
    And I am a logged in user with the "reporter" user
    When I file a bug "Webship test filed" in the component "Interface" with the description "The page title shows the old name."
    Then the status of the bug should be "UNCONFIRMED"
    And the bug should show the comment "The page title shows the old name." by "Reporter Test"

  Scenario: A developer works a bug through the workflow
    Given there is a bug "Webship test workflow"
    And I am a logged in user with the "developer" user
    When I open the bug "Webship test workflow"
    And I set the status of the bug to "IN_PROGRESS"
    Then the status of the bug should be "IN_PROGRESS"
    When I add the comment "Checked on the test site" to the bug
    Then the bug should show the comment "Checked on the test site" by "Developer Test"
    When I set the status of the bug to "RESOLVED" with the resolution "FIXED"
    Then the status of the bug should be "RESOLVED FIXED"

  Scenario: The assignee, the CC list, keywords and a dependency of a bug
    Given there is a bug "Webship test details"
    And I am a logged in user with the "developer" user
    When I open the bug "Webship test details"
    And I assign the bug to "owner@example.com"
    Then the bug should be assigned to "Owner Test"
    When I add "reporter@example.com" to the CC of the bug
    Then the CC list of the bug should include "reporter@example.com"
    When I set the keywords of the bug to "export"
    Then the keywords of the bug should include "export"
    When I make the bug depend on "Attachments larger than 2 MB fail"
    Then the bug should depend on "Attachments larger than 2 MB fail"

  Scenario: A file attached to a bug
    Given there is a bug "Webship test attachment"
    And I am a logged in user with the "developer" user
    When I open the bug "Webship test attachment"
    And I attach the file "notes.txt" with the description "What I saw" to the bug
    Then the bug should have the attachment "What I saw"
