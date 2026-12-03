@permissions
Feature: What each account may do in the product
  A reporter files bugs and comments, but neither changes the status of someone else's bug nor sees a bug kept to the
  insiders; a viewer files nothing and changes nothing; a visitor reads the bugs everyone sees and is refused the kept
  one. The site answers each refusal with a page of its own title.

  Scenario: A reporter neither changes the status of someone else's bug nor sees a kept one
    Given I am a logged in user with the "reporter" user
    When I open the bug "The upload error page has no way back"
    Then I should not be able to change the status of the bug
    And I should be refused the bug "The release checklist of the site"

  Scenario: An insider keeps a bug to the insiders, and the reporter no longer sees it
    Given there is a bug "Webship test kept"
    And I am a logged in user with the "developer" user
    When I open the bug "Webship test kept"
    And I keep the bug to the group "Webship insiders"
    Then the bug should be kept to the group "Webship insiders"
    Given I am a logged in user with the "reporter" user
    Then I should be refused the bug "Webship test kept"

  Scenario: A viewer files nothing and changes nothing
    Given I am a logged in user with the "viewer" user
    When I go to "/enter_bug.cgi"
    Then I should be refused with "No Products"
    When I open the bug "The login page does not keep the email address"
    And I fill in "Additional Comments" with "Webship test comment of a viewer"
    And I press "Save Changes"
    Then I should be refused with "Product Edit Access Denied"

  Scenario: A visitor reads the bugs everyone sees, and is refused the kept one
    Given I am not logged in
    When I open the bug "The login page does not keep the email address"
    Then the status of the bug should be "IN_PROGRESS"
    And I should be refused the bug "The release checklist of the site"

  Scenario: Only the owner manages the components
    Given I am a logged in user with the "developer" user
    When I go to "/editcomponents.cgi?product=Webship%20site"
    Then I should be refused with "Authorization Required"
