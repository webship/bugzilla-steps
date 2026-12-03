#!/usr/bin/env bash

# Bugzilla's web server in its container, as the project's user, on every runtime: the DDEV service's command, and on
# Docker Compose, Podman and Kubernetes the stack's (rt_serve). It waits for the project's MariaDB and for the end of the
# site's setup (checksetup.pl, which the builder runs in this container, then marks done: workspace-bugzilla/setup.done),
# then runs Apache with mod_perl on the plugin's configuration: a server that started half-way through the setup could
# end the container, and the setup with it. Written by the Bugzilla builder of the workspace; build again rather than
# editing by hand.

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)" ;
root="$(dirname "${here}")/bugzilla" ;
said='' ;
while true ; do
  if [ -f "${here}/setup.done" ] && [ -f "${root}/localconfig" ] && [ -f "${root}/data/params.json" ] && (exec 3<> /dev/tcp/db/3306) 2> /dev/null ; then
    break ;
  fi
  [ -z "${said}" ] && { echo "Bugzilla waits for its database and its setup (checksetup.pl) before its web server starts." ; said=1 ; } ;
  sleep 2 ;
done
exec apache2 -f "${here}/bugzilla-httpd.conf" -DFOREGROUND
