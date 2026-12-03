@lists
Feature: The bug list, the search and My Bugs
  The open bugs of the product, a search, and the bugs of the account; a closed bug leaves the lists.

  Scenario: The list shows an open bug, and leaves it once it is closed
    Given there is a bug "Webship test list"
    And I am a logged in user with the "developer" user
    When I open the bugs of the product "Webship site"
    Then the bug list should show "Webship test list"
    And the bug list should show "The login page does not keep the email address"
    And the bug list should not show "Attachments larger than 2 MB fail"
    When I open the bug "Webship test list"
    And I set the status of the bug to "RESOLVED" with the resolution "WORKSFORME"
    And I open the bugs of the product "Webship site"
    Then the bug list should not show "Webship test list"

  Scenario: A search finds the open bugs that hold its words
    Given I am a logged in user with the "developer" user
    When I search for "email address"
    Then the bug list should show "The login page does not keep the email address"
    When I search for "Webship nothing matches this"
    Then the bug list should be empty

  Scenario: My Bugs lists the open bugs an account reported or is assigned
    Given I am a logged in user with the "reporter" user
    When I open my bugs
    Then the bug list should show "Exported reports have no date"
    And the bug list should not show "The upload error page has no way back"
