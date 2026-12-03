# Written by the Bugzilla builder of the Webship Workspace (the plugin's bugzilla-sizelimit.pl), read by Apache after
# Bugzilla's own mod_perl.pl: the size past which Apache2::SizeLimit ends a process after its request. Bugzilla sets
# 45 MB unshared, which every process of its image passes at once (Perl 5.38 holds Bugzilla's code in about 100 MB), so
# each one ended after every request; 180 MB keeps the guard, for processes that grow, within the container's 1 GB.
use strict;
use warnings;
use Apache2::SizeLimit;
Apache2::SizeLimit->set_max_unshared_size(180_000);
1;
