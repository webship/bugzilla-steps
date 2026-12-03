#!/usr/bin/env perl
# Written by the Webship Workspace's Bugzilla plugin (webship/workspace-bugzilla): the site's administrator, its
# accounts, their API keys, its sample product with its groups and its sample bugs, through Bugzilla's own objects, in
# the web container on Perl's command line:
#   perl bugzilla-site.pl <verb> < <JSON on its input>
#
# The builder runs them in this order: admin, accounts, product, sample (the product's components need their owners,
# and the accounts the product's groups, which either verb makes when they are not there).
#
#   admin     {"login", "password", "realname"}: the Workspace's account, an administrator of the site (Bugzilla's own
#             make_admin), made or brought back to these values
#   accounts  {"product", "reporters", "insiders", "accounts": [{"login", "password", "realname", "role"}]}: each
#             account made, or brought back to these values and enabled, in the groups of its role and in no other:
#             an owner manages the components and works the bugs (editcomponents, editbugs, canconfirm), a developer
#             works them (editbugs, canconfirm), both are reporters and insiders of the product; a reporter files and
#             changes its bugs; a viewer reads the bugs everyone sees and changes none. editbugs comes with a role
#             only: the pattern .* that Bugzilla's installer gives it (every account) is cleared
#   product   {"product", "description", "components": [{"name", "description", "owner"}], "reporters", "insiders"}:
#             the product and its components, made when they are not there, and its two groups: only its reporters
#             file and change its bugs, and a bug may be kept to its insiders. Bugzilla's placeholder product (the
#             TestProduct its installer makes, "This ought to be blown away and replaced with real stuff") goes once
#             the product is there, when it has no bugs
#   params    {"<name>": "<value>", ...}: the site's parameters set, each through Bugzilla's own check of it (the
#             answers of checksetup.pl set them on a new site only: a site whose address or mail changed needs this)
#   token     {"login", "name"}: a new API key of the account under that name (one of the same name is revoked
#             first), printed
#   sample    {"product", "keywords": [...], "bugs": [...]}: the sample bugs, once (see sample() below)
#   cancel    {"accounts": [...]}: the accounts disabled; nothing else changes
#   counts    {}: the site's bugs, open bugs, comments, attachments, accounts, products and components, as JSON
#   list      {}: the accounts (administrator, groups, disabled) and the products with their bugs
#   tidy      {}: what a test run left: its bugs ("Webship test …"), removed with Bugzilla's own removal
#
# What it reads, accounts and their passwords, comes on its input, never on a command line. Bugzilla's own checks
# apply: an error of Bugzilla's ends the verb with its message and the exit code 1.
use 5.14.0;
use strict;
use warnings;

my $ROOT;
BEGIN {
  $ROOT = $ENV{BUGZILLA_ROOT} || '/var/www/html/bugzilla';
  chdir $ROOT or die "no Bugzilla in $ROOT\n";
}
use lib ($ROOT, "$ROOT/lib");

use Bugzilla;
use Bugzilla::Config qw(:admin);
use Bugzilla::Constants;
use Bugzilla::Error;
use Bugzilla::Install ();
use Bugzilla::User;
use Bugzilla::User::APIKey;
use Bugzilla::Util qw(bz_crypt);
use Bugzilla::Group;
use Bugzilla::Product;
use Bugzilla::Component;
use Bugzilla::Bug;
use Bugzilla::Keyword;
use Bugzilla::Attachment;
use JSON::PP;

Bugzilla->usage_mode(USAGE_MODE_CMDLINE);
Bugzilla->error_mode(ERROR_MODE_DIE);

sub site_fail { print STDERR 'bugzilla-site.pl: ', $_[0], "\n"; exit 1; }

sub site_user {
  my ($login) = @_;
  my $id = login_to_id($login // '');
  return $id ? Bugzilla::User->new($id) : undef;
}

sub site_admin {
  my $admins = Bugzilla::Group->new({name => 'admin'})->members_non_inherited;
  my @enabled = sort { $a->id <=> $b->id } grep { $_->is_enabled } @$admins;
  site_fail('no administrator account') unless @enabled;
  return $enabled[0];
}

sub as_user { Bugzilla->set_user($_[0]); }

# The groups an account is in by a grant of its own (not through another group or a pattern), by name.
sub site_direct_groups {
  my ($user) = @_;
  my $ids = Bugzilla->dbh->selectcol_arrayref(
    'SELECT DISTINCT group_id FROM user_group_map WHERE user_id = ? AND isbless = 0 AND grant_type = ?',
    undef, $user->id, GRANT_DIRECT);
  return sort map { $_->name } @{Bugzilla::Group->new_from_list($ids)};
}

sub site_group {
  my ($name, $description) = @_;
  my $group = Bugzilla::Group->new({name => $name});
  return $group if $group;
  return Bugzilla::Group->create({name => $name, description => $description, isbuggroup => 1, isactive => 1});
}

# The product's two groups, made when they are not there (Bugzilla makes its administrators members of a new group).
sub product_groups {
  my ($in) = @_;
  my $name = $in->{product} or site_fail('no product named');
  for my $key (qw(reporters insiders)) {
    site_fail("no $key group named") unless $in->{$key};
  }
  return (
    site_group($in->{reporters}, "The accounts that file and change the bugs of $name."),
    site_group($in->{insiders}, "The accounts that see the bugs of $name kept to its insiders."),
  );
}

# An account made as Bugzilla's own forms make one, or brought back to these values and enabled.
sub site_account {
  my ($in) = @_;
  for my $key (qw(login password realname)) {
    site_fail("an account needs its $key") unless defined $in->{$key} && length $in->{$key};
  }
  my $user = site_user($in->{login});
  if (!$user) {
    $user = Bugzilla::User->create({login_name => $in->{login}, realname => $in->{realname}, cryptpassword => $in->{password}});
  }
  else {
    # A new password, or the end of a cancellation, logs the account out everywhere: only when it changes.
    $user->set_name($in->{realname});
    my $stored = $user->cryptpassword // '';
    $user->set_password($in->{password}) unless length $stored && bz_crypt($in->{password}, $stored) eq $stored;
    $user->set_disabledtext('');
    $user->set_disable_mail(0);
    $user->update();
  }
  return Bugzilla::User->new($user->id);
}

sub admin {
  my ($in) = @_;
  my $user = site_account($in);
  Bugzilla::Install::make_admin($user);
  $user = Bugzilla::User->new($user->id);
  site_fail($user->login . ' is not an enabled administrator after the change') unless $user->in_group('admin') && $user->is_enabled;
  say 'The administrator is ', $user->login, '.';
}

my %ROLES = (
  owner     => {groups => [qw(editbugs canconfirm editcomponents)], reporters => 1, insiders => 1},
  developer => {groups => [qw(editbugs canconfirm)], reporters => 1, insiders => 1},
  reporter  => {groups => [], reporters => 1, insiders => 0},
  viewer    => {groups => [], reporters => 0, insiders => 0},
);

sub accounts {
  my ($in) = @_;
  as_user(site_admin());
  my ($reporters, $insiders) = product_groups($in);
  # Bugzilla's installer gives editbugs to every account (the group's pattern .*): here a role gives it.
  my $editbugs = Bugzilla::Group->new({name => 'editbugs'});
  if ($editbugs && length($editbugs->user_regexp // '')) {
    $editbugs->set_user_regexp('');
    $editbugs->update();
    say 'editbugs comes with a role now, no longer to every account (the pattern .* of Bugzilla\'s installer).';
  }
  for my $row (@{$in->{accounts} || []}) {
    my $role = $row->{role} // '';
    my $is = $ROLES{$role} or site_fail("no role '$role' (" . join(', ', sort keys %ROLES) . ')');
    my $user = site_account($row);
    site_fail($user->login . ' is an administrator of the site, not an account of a role') if $user->in_group('admin');
    my @groups = @{$is->{groups}};
    push @groups, $reporters->name if $is->{reporters};
    push @groups, $insiders->name if $is->{insiders};
    $user->set_groups({set => \@groups});
    $user->update();
    $user = Bugzilla::User->new($user->id);
    say 'The account ', $user->login, " ($role): ", join(', ', site_direct_groups($user)) || 'in no group';
  }
}

sub product {
  my ($in) = @_;
  my $admin = site_admin();
  as_user($admin);
  my @components = @{$in->{components} || []};
  site_fail('a product needs a component') unless @components;
  for my $c (@components) {
    site_fail("the owner of the component '$c->{name}', $c->{owner}, is not an account of the site (the accounts come first)")
      if $c->{owner} && !site_user($c->{owner});
  }
  my ($reporters, $insiders) = product_groups($in);
  my $product = Bugzilla::Product->new({name => $in->{product}});
  $product ||= Bugzilla::Product->create({
    name => $in->{product}, description => $in->{description} || $in->{product}, version => 'unspecified',
    isactive => 1, allows_unconfirmed => 1, create_series => 0,
  });
  my %have = map { $_->name => 1 } @{$product->components};
  for my $c (@components) {
    next if $have{$c->{name}};
    Bugzilla::Component->create({
      name => $c->{name}, product => $product, description => $c->{description} || $c->{name},
      initialowner => $c->{owner} || $admin->login,
    });
  }
  $product = Bugzilla::Product->new($product->id);
  # Only the reporters file bugs in the product and change them (a comment is a change); a bug may be kept to the
  # insiders (they may set it, nobody else).
  $product->set_group_controls($reporters, {entry => 1, canedit => 1, membercontrol => CONTROLMAPNA, othercontrol => CONTROLMAPNA});
  $product->set_group_controls($insiders, {entry => 0, canedit => 0, membercontrol => CONTROLMAPSHOWN, othercontrol => CONTROLMAPNA});
  $product->update();
  $product = Bugzilla::Product->new($product->id);
  say 'The product ', $product->name, ': ', join(', ', map { $_->name } @{$product->components}), '; ', $reporters->name,
    ' file and change its bugs, and a bug may be kept to ', $insiders->name, '.';
  my $placeholder = Bugzilla::Product->new({name => Bugzilla::Install::DEFAULT_PRODUCT()->{name}});
  if ($placeholder && $placeholder->id != $product->id && !$placeholder->bug_count
    && $placeholder->description eq Bugzilla::Install::DEFAULT_PRODUCT()->{description}) {
    $placeholder->remove_from_db();
    say "Bugzilla's placeholder product ", $placeholder->name, ' is removed.';
  }
}

sub params {
  my ($in) = @_;
  site_fail('no parameter to set') unless %$in;
  for my $name (sort keys %$in) {
    site_fail("the parameter $name takes a string") if ref $in->{$name};
    SetParam($name, $in->{$name} // '');
  }
  write_params();
  say 'Set: ', join(', ', sort keys %$in), '.';
}

sub token {
  my ($in) = @_;
  my $user = site_user($in->{login} || '');
  site_fail("no active account '" . ($in->{login} || '') . "'") unless $user && $user->is_enabled;
  my $name = $in->{name} || 'Webship Workspace';
  for my $old (@{Bugzilla::User::APIKey->match({user_id => $user->id})}) {
    if (!$old->revoked && ($old->description || '') eq $name) {
      $old->set_revoked(1);
      $old->update();
    }
  }
  my $key = Bugzilla::User::APIKey->create({user_id => $user->id, description => $name});
  say $key->api_key;
}

# The steps of Bugzilla's default workflow from a new bug to a status (each one a change of its own, as a person
# makes it on the bug's page).
my %STATUS_PATH = (
  UNCONFIRMED => [],
  CONFIRMED   => [qw(CONFIRMED)],
  IN_PROGRESS => [qw(CONFIRMED IN_PROGRESS)],
  RESOLVED    => [qw(CONFIRMED IN_PROGRESS RESOLVED)],
  VERIFIED    => [qw(CONFIRMED IN_PROGRESS RESOLVED VERIFIED)],
);

# The sample bugs, once: each {"summary", "description", "component", "reporter", "severity", "priority", "status",
# "resolution", "assignee", "cc": [...], "keywords": [...], "kept", "depends_on": [<positions in the list, from 1>],
# "attachment": {"name", "content", "type"}, "comments": [{"author", "text"}]} in the product, filed by its reporter
# (UNCONFIRMED, as a reporter files one); its attachment added by the reporter; then taken through the workflow by its
# assignee (else the component's owner), and commented on by the comments' authors.
sub sample {
  my ($in) = @_;
  my $product = Bugzilla::Product->new({name => $in->{product} // ''}) or site_fail("no product named '" . ($in->{product} // '') . "'");
  my ($have) = Bugzilla->dbh->selectrow_array('SELECT COUNT(*) FROM bugs WHERE product_id = ?', undef, $product->id);
  if ($have) {
    say 'The sample bugs are there already.';
    return;
  }
  for my $row (@{$in->{bugs} || []}) {
    my $status = $row->{status} || 'UNCONFIRMED';
    site_fail("no status '$status' (" . join(', ', sort keys %STATUS_PATH) . ')') unless $STATUS_PATH{$status};
    for my $login ($row->{reporter}, $row->{assignee} || (), @{$row->{cc} || []}, map { $_->{author} } @{$row->{comments} || []}) {
      site_fail("no account '" . ($login // '') . "'") unless site_user($login);
    }
  }
  as_user(site_admin());
  for my $word (@{$in->{keywords} || []}) {
    Bugzilla::Keyword->create({name => $word->{name}, description => $word->{description}}) unless Bugzilla::Keyword->new({name => $word->{name}});
  }
  my ($insiders) = map { $_->{group} } grep { $_->{membercontrol} == CONTROLMAPSHOWN && !$_->{entry} } values %{$product->group_controls};
  my @made;
  for my $row (@{$in->{bugs} || []}) {
    my $reporter = site_user($row->{reporter});
    as_user($reporter);
    my $bug = Bugzilla::Bug->create({
      product => $product->name, component => $row->{component}, version => 'unspecified',
      short_desc => $row->{summary}, comment => $row->{description} || '', bug_severity => $row->{severity} || 'normal',
      priority => $row->{priority} || '---', op_sys => 'All', rep_platform => 'All', bug_status => 'UNCONFIRMED',
      groups => ($row->{kept} && $insiders ? [$insiders->name] : []), cc => $row->{cc} || [],
      keywords => join(', ', @{$row->{keywords} || []}),
    });
    push @made, $bug;
    if (my $file = $row->{attachment}) {
      my ($now) = Bugzilla->dbh->selectrow_array('SELECT NOW()');
      $bug = Bugzilla::Bug->new($bug->id);
      my $attachment = Bugzilla::Attachment->create({
        bug => $bug, creation_ts => $now, data => $file->{content}, description => $file->{description} || $file->{name},
        filename => $file->{name}, ispatch => 0, isprivate => 0, mimetype => $file->{type} || 'text/plain',
      });
      $bug->add_comment('', {isprivate => 0, type => CMT_ATTACHMENT_CREATED, extra_data => $attachment->id});
      $bug->update($now);
    }
    # The work, as the person who did it.
    $bug = Bugzilla::Bug->new($bug->id);
    my $worker = site_user($row->{assignee}) || $bug->assigned_to;
    as_user($worker);
    my @steps = @{$STATUS_PATH{$row->{status} || 'UNCONFIRMED'}};
    my $first = 1;
    for my $step (@steps, @steps ? () : (undef)) {
      $bug = Bugzilla::Bug->new($bug->id);
      if ($first) {
        $bug->set_assigned_to($worker) if $row->{assignee} && $bug->assigned_to->id != $worker->id;
        $bug->set_dependencies([map { $made[$_ - 1]->id } @{$row->{depends_on}}], []) if $row->{depends_on};
        $first = 0;
      }
      $bug->set_bug_status($step, $step eq 'RESOLVED' ? {resolution => $row->{resolution} || 'FIXED'} : {}) if defined $step;
      $bug->update();
    }
    for my $c (@{$row->{comments} || []}) {
      as_user(site_user($c->{author}));
      $bug = Bugzilla::Bug->new($bug->id);
      $bug->add_comment($c->{text});
      $bug->update();
    }
    $bug = Bugzilla::Bug->new($bug->id);
    say 'Bug ', $bug->id, ' (', $bug->bug_status, ($bug->resolution ? ' ' . $bug->resolution : ''), '): ', $bug->short_desc;
  }
}

sub cancel {
  my ($in) = @_;
  as_user(site_admin());
  for my $login (@{$in->{accounts} || []}) {
    my $user = site_user($login) or next;
    next if !$user->is_enabled || $user->in_group('admin');
    $user->set_disabledtext('This test account is cancelled.');
    $user->set_disable_mail(1);
    $user->update();
    say "$login can no longer log in.";
  }
}

sub counts {
  my $dbh = Bugzilla->dbh;
  my $count = sub { my ($n) = $dbh->selectrow_array($_[0]); return $n + 0; };
  print JSON::PP->new->canonical->encode({
    bugs        => $count->('SELECT COUNT(*) FROM bugs'),
    open_bugs   => $count->('SELECT COUNT(*) FROM bugs INNER JOIN bug_status ON bug_status.value = bugs.bug_status WHERE bug_status.is_open = 1'),
    comments    => $count->('SELECT COUNT(*) FROM longdescs'),
    attachments => $count->('SELECT COUNT(*) FROM attachments'),
    accounts    => $count->('SELECT COUNT(*) FROM profiles'),
    products    => $count->('SELECT COUNT(*) FROM products'),
    components  => $count->('SELECT COUNT(*) FROM components'),
  }), "\n";
}

sub site_list {
  my $users = Bugzilla->dbh->selectcol_arrayref('SELECT userid FROM profiles ORDER BY userid');
  for my $id (@$users) {
    my $user = Bugzilla::User->new($id);
    my $what = $user->in_group('admin') ? 'administrator' : join(', ', site_direct_groups($user)) || 'in no group';
    $what .= ', disabled' unless $user->is_enabled;
    printf "  %-24s %-20s %s\n", $user->login, $user->name, $what;
  }
  for my $product (sort { $a->name cmp $b->name } Bugzilla::Product->get_all) {
    my ($bugs, $open) = Bugzilla->dbh->selectrow_array(
      'SELECT COUNT(*), SUM(bug_status.is_open) FROM bugs INNER JOIN bug_status ON bug_status.value = bugs.bug_status WHERE product_id = ?',
      undef, $product->id);
    printf "  product %s (%s): %d bugs (%d open)\n", $product->name, join(', ', map { $_->name } @{$product->components}) || 'no component', $bugs, $open || 0;
  }
}

sub tidy {
  my $count = 0;
  as_user(site_admin());
  my $ids = Bugzilla->dbh->selectcol_arrayref(q{SELECT bug_id FROM bugs WHERE short_desc LIKE 'Webship test%' ORDER BY bug_id});
  for my $id (@$ids) {
    my $bug = Bugzilla::Bug->new($id);
    my $summary = $bug->short_desc;
    $bug->remove_from_db();
    say "Removed bug $id: $summary";
    $count++;
  }
  say 'Nothing a test run left.' unless $count;
}

my $verb = $ARGV[0] || '';
my $input = do { local $/; <STDIN> } // '';
my $in = length $input ? eval { decode_json($input) } : {};
site_fail('its input is not JSON') unless ref $in eq 'HASH';
my %verbs = (admin => \&admin, product => \&product, accounts => \&accounts, params => \&params, token => \&token,
  sample => \&sample, cancel => \&cancel, counts => \&counts, list => \&site_list, tidy => \&tidy);
site_fail("no verb '$verb' (" . join(', ', sort keys %verbs) . ')') unless $verbs{$verb};
eval { $verbs{$verb}->($in); 1 } or do {
  my $error = ref $@ && $@->can('message') ? $@->message : "$@";
  $error =~ s/ at \S+ line \d+\.?\s*\z//;
  $error =~ s/\s+\z//;
  site_fail($error);
};
exit 0;
