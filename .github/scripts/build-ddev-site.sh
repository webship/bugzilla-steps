#!/usr/bin/env bash
# Build the test site of this pack in a DDEV project, as the Webship Workspace's Bugzilla plugin builds one: Bugzilla
# 5.2 from its code at the commit pinned below, served by Bugzilla's own image (built from its Dockerfile at that
# commit when the tag is missing: about 20 minutes the first time) as a service of the project, on the project's own
# MariaDB; set up by its own checksetup.pl; the accounts of the suite in their groups, the product "Webship site" and
# the sample bugs the features read. It is what CI runs; on a machine with Docker and DDEV it makes the same site.
#
#   SITE_DIR=<folder>   where the project goes (default: ../bugzilla-site beside the pack)
#   COUNTS_ONLY=1       build nothing: print what the site holds, one count a line (a run must leave them as it found them)
#   TIDY_ONLY=1         build nothing: remove the bugs a run left ("Webship test …"), with Bugzilla's own removal (its API
#                       removes no bug: a run closes what it made, and this takes it away)
#
# The site answers at https://bugzillasteps.ddev.site, the address cucumber.js opens by default. Its first
# administrator's password is made for it, in $SITE_DIR/workspace-bugzilla/env, never printed; checksetup.pl's answers
# go in a file only the owner reads, removed after.
set -euo pipefail

PACK="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SITE_DIR="${SITE_DIR:-${PACK}/../bugzilla-site}"
NAME=bugzillasteps
COMMIT=35b7162b64c29171a6f8a9ae0955a6d8d96373fe
IMAGE="webship-bugzilla:5.2-${COMMIT:0:12}"
PASSWORD='dD.123123ddd'

# The site script, with Bugzilla's own objects in its container; what is piped in reaches it.
site() {
  ( cd "${SITE_DIR}" && ddev exec -s bugzilla "cd /var/www/html/bugzilla && BUGZILLA_ROOT=/var/www/html/bugzilla perl /var/www/html/workspace-bugzilla/bugzilla-site.pl $*" )
}

if [ "${COUNTS_ONLY:-}" = 1 ] ; then
  site counts < /dev/null | tr -d '\r' | grep '^{' | python3 -c 'import json, sys; [print("%s: %s" % kv) for kv in sorted(json.load(sys.stdin).items())]'
  exit 0
fi
if [ "${TIDY_ONLY:-}" = 1 ] ; then
  echo '{}' | site tidy
  exit 0
fi

mkdir -p "${SITE_DIR}/workspace-bugzilla" "${SITE_DIR}/.ddev"
SITE_DIR="$(cd "${SITE_DIR}" && pwd)"
cd "${SITE_DIR}"

echo "Fetching Bugzilla 5.2 (${COMMIT:0:12})."
mkdir -p bugzilla
( cd bugzilla && { [ -d .git ] || { git init -q && git remote add origin https://github.com/bugzilla/bugzilla.git ; } ; } \
  && for i in 1 2 3 4 5 ; do timeout 300 git -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=60 fetch -q --depth 1 origin "${COMMIT}" && break ; [ "${i}" = 5 ] && exit 1 ; sleep 5 ; done \
  && git checkout -q FETCH_HEAD && test "$(git rev-parse HEAD)" = "${COMMIT}" )

if docker image inspect "${IMAGE}" > /dev/null 2>&1 ; then
  echo "Bugzilla's image ${IMAGE} is there: no build."
else
  echo "Building Bugzilla's image ${IMAGE} from its own Dockerfile: about 20 minutes the first time."
  docker build -q -t "${IMAGE}" -f bugzilla/Dockerfile bugzilla > /dev/null
fi

ddev config --project-type=generic --project-name="${NAME}" --database=mariadb:11.4 < /dev/null
cp "${PACK}/site/bugzilla-site.pl" "${PACK}/site/bugzilla-serve.sh" "${PACK}/site/bugzilla-httpd.conf" "${PACK}/site/bugzilla-sizelimit.pl" workspace-bugzilla/
cp "${PACK}/site/docker-compose.bugzilla.yaml" .ddev/
printf 'BUGZILLA_IMAGE=%s\n' "${IMAGE}" > .ddev/.env
mkdir -p .ddev/mysql
printf '%s\n' '[mysqld]' 'max_allowed_packet=64M' 'ft_min_word_len=2' > .ddev/mysql/bugzilla.cnf
secret() { head -c 96 /dev/urandom | base64 -w0 | tr -dc 'A-Za-z0-9' | head -c "$1" ; }
ADMIN="Aa1.$(secret 24)"
( umask 077 && printf 'BUGZILLA_ADMIN_PASSWORD=%s\n' "${ADMIN}" > workspace-bugzilla/env )

echo "Starting the project."
ddev start -y < /dev/null

echo "Setting Bugzilla up with its own checksetup.pl."
( umask 077 && BZ_ADMIN="${ADMIN}" python3 -c '
import os
def q(v):
    return "'"'"'" + str(v).replace("\\", "\\\\").replace("'"'"'", "\\'"'"'") + "'"'"'"
answers = [("ADMIN_EMAIL", "admin@example.com"), ("ADMIN_OK", "Y"), ("ADMIN_PASSWORD", os.environ["BZ_ADMIN"]),
    ("ADMIN_REALNAME", "Bugzilla Administrator"), ("NO_PAUSE", "1"), ("webservergroup", ""), ("use_suexec", "0"),
    ("db_driver", "mariadb"), ("db_host", "db"), ("db_port", "3306"), ("db_sock", ""), ("db_name", "db"), ("db_user", "db"),
    ("db_pass", "db"), ("db_check", "1"), ("db_mysql_ssl_ca_file", ""), ("db_mysql_ssl_ca_path", ""),
    ("db_mysql_ssl_client_cert", ""), ("db_mysql_ssl_client_key", ""), ("create_htaccess", "1"), ("index_html", "0"),
    ("diffpath", "/usr/bin"), ("interdiffbin", "/usr/bin/interdiff"), ("webdotbase", "/usr/bin/dot"),
    ("urlbase", "https://bugzillasteps.ddev.site/"), ("upgrade_notification", "disabled")]
for key, value in answers:
    print("$answer{%s} = %s;" % (q(key), q(value)))' > workspace-bugzilla/answers )
status=0
( umask 077 && ddev exec -s bugzilla "cd /var/www/html/bugzilla && perl checksetup.pl /var/www/html/workspace-bugzilla/answers" < /dev/null > workspace-bugzilla/checksetup.log 2>&1 ) || status=$?
rm -f workspace-bugzilla/answers
if [ "${status}" -ne 0 ] || [ ! -f bugzilla/data/params.json ] ; then
  echo "checksetup.pl did not end well; the end of what it said:"
  grep -v -F -e "${ADMIN}" workspace-bugzilla/checksetup.log | tail -n 25
  exit 1
fi
# The web server starts once the setup is done (bugzilla-serve.sh waits for this mark).
date -u +%FT%TZ > workspace-bugzilla/setup.done

echo '{"urlbase": "https://bugzillasteps.ddev.site/", "createemailregexp": "", "mail_delivery_method": "SMTP", "smtpserver": "web:1025", "mailfrom": "bugzilla-daemon@example.com", "requirelogin": "0"}' | site params
for attempt in $(seq 1 100) ; do
  code="$(ddev exec "curl -s -o /dev/null -m 15 -w '%{http_code}' http://bugzilla:8080/index.cgi" < /dev/null 2>/dev/null | tr -d '\r' | tail -1 || true)"
  [ "${code}" = 200 ] && break
  [ "${attempt}" = 100 ] && { echo "Bugzilla did not answer (${code:-none})." ; ddev logs -s bugzilla --tail 60 < /dev/null || true ; exit 1 ; }
  sleep 3
done

# The accounts of the suite in their groups, then the product with its groups and components, then the sample bugs.
python3 - "${PASSWORD}" <<'PYEOF' | site accounts
import json, sys
password = sys.argv[1]
accounts = [{'login': f'{role}@example.com', 'password': password, 'realname': f'{role.capitalize()} Test', 'role': role}
            for role in ['owner', 'developer', 'reporter', 'viewer']]
print(json.dumps({'product': 'Webship site', 'reporters': 'Webship reporters', 'insiders': 'Webship insiders', 'accounts': accounts}))
PYEOF
python3 -c '
import json
print(json.dumps({"product": "Webship site", "description": "The product the scenarios work on.", "reporters": "Webship reporters",
      "insiders": "Webship insiders", "components": [{"name": "Interface", "description": "The pages people see.", "owner": "developer@example.com"},
      {"name": "Back end", "description": "What runs behind the pages.", "owner": "developer@example.com"}]}))' | site product
site sample < "${PACK}/site/sample.json"
echo '{}' | site list

echo "The site: https://${NAME}.ddev.site"
[ -n "${GITHUB_ENV:-}" ] && echo "LAUNCH_URL=https://${NAME}.ddev.site" >> "${GITHUB_ENV}"
exit 0
