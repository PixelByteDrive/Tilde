#!/bin/sh
# Installs Tilde with a few questions. Run it again to upgrade or to finish a setup.
#   curl -fsSL https://github.com/PixelByteDrive/Tilde/releases/latest/download/install.sh | sh
# TILDE_DIR picks the folder (default ./tilde).
set -eu

BUNDLE="${TILDE_BUNDLE_URL:-https://github.com/PixelByteDrive/Tilde/releases/latest/download/tilde-deploy.tar.gz}"

say() { printf '%s\n' "$*"; }
die() {
  printf '%s\n' "$*" >&2
  exit 1
}

# Questions are read from the terminal, because stdin is this script when piped from curl.
ask() { # question [default]
  if [ -n "${2:-}" ]; then printf '%s [%s]: ' "$1" "$2"; else printf '%s: ' "$1"; fi
  IFS= read -r answer <&3 || die 'No answer.'
  [ -n "$answer" ] || answer="${2:-}"
}
yes_to() { # question default(y|n)
  ask "$1 (y/n)" "$2"
  case "$answer" in [Yy]*) return 0 ;; *) return 1 ;; esac
}

export DOCKER_CLI_HINTS=false
compose() { docker compose -f deploy/docker-compose.yml "$@"; }
setting() { sed -n "s/^$1=//p" "$2"; }
secret() { head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'; }
count() { compose exec -T postgres psql -U tilde -d tilde -Atc "select count(*) from $1"; }

configure() {
  say ''
  say 'The domain name people will visit. It must point at this server, with ports 80 and 443'
  say 'open. Use localhost to only try Tilde out on this machine.'
  while :; do
    ask 'Domain' localhost
    domain="${answer#*://}"
    domain="${domain%/}"
    case "$domain" in
      '' | *[!A-Za-z0-9.-]*) say 'Just the name, like help.example.org.' ;;
      *) break ;;
    esac
  done
  say ''
  say 'Other names that should open Tilde too, separated by spaces. Each must point here.'
  while :; do
    ask 'Other hostnames, or Enter for none'
    others="$(printf '%s' "$answer" | tr ',' ' ' | xargs)"
    case "$others" in
      *[!A-Za-z0-9.\ -]*) say 'Just the names, like mail.example.org help.example.org.' ;;
      *) break ;;
    esac
  done
  (
    umask 077
    sed -e "s|^TILDE_DOMAIN=.*|TILDE_DOMAIN=$domain|" \
      -e "s|^TILDE_OTHER_HOSTNAMES=.*|TILDE_OTHER_HOSTNAMES=$others|" \
      -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(secret 24)|" \
      -e "s|^TILDE_SECRET_KEY=.*|TILDE_SECRET_KEY=$(secret 32)|" \
      deploy/.env.example >deploy/.env
  )
}

put() { # key value: sets it in deploy/.env
  {
    grep -v "^$1=" deploy/.env || true
    printf '%s=%s\n' "$1" "$2"
  } >"$tmp/env"
  cat "$tmp/env" >deploy/.env
}

# Where people open Tilde. The port is named only when it is not the usual one.
address_of() { # domain https-port
  if [ "$2" = 443 ]; then printf 'https://%s' "$1"; else printf 'https://%s:%s' "$1" "$2"; fi
}

# The port Docker could not take because something else has it, if that is why it failed.
taken_port() { # log
  sed -nE 's/.*(0\.0\.0\.0|::\]?):([0-9]+).*(address already in use|port is already allocated).*/\2/p' \
    "$1" | head -n 1
}

# Moves Tilde off a port that is in use. Fails if the port is not one of its own.
move_port() { # port
  http="$(setting HTTP_PORT deploy/.env)"
  https="$(setting HTTPS_PORT deploy/.env)"
  domain="$(setting TILDE_DOMAIN deploy/.env)"
  if [ "$1" = "${http:-80}" ]; then
    if [ "$1" -lt 8080 ]; then next=8080; else next=$(($1 + 1)); fi
    put HTTP_PORT "$next"
  elif [ "$1" = "${https:-443}" ]; then
    if [ "$1" -lt 8443 ]; then next=8443; else next=$(($1 + 1)); fi
    put HTTPS_PORT "$next"
    # Password links follow, unless someone chose their own address for them.
    url="$(setting PUBLIC_URL deploy/.env)"
    if [ -z "$url" ] || [ "$url" = "$(address_of "$domain" "${https:-443}")" ]; then
      put PUBLIC_URL "$(address_of "$domain" "$next")"
    fi
  else
    return 1
  fi
  say ''
  say "Port $1 is already in use, so Tilde will use $next instead."
}

start() {
  tries=0
  while :; do
    {
      status=0
      compose up -d --wait --wait-timeout 300 api worker web 2>&1 || status=$?
      echo "$status" >"$tmp/status"
    } | tee "$tmp/up.log"
    [ "$(cat "$tmp/status")" != 0 ] || return 0
    port="$(taken_port "$tmp/up.log")"
    tries=$((tries + 1))
    [ -n "$port" ] && [ "$tries" -le 20 ] && move_port "$port" || return 1
  done
}

add_admin() {
  say ''
  say 'Your admin account. The password is asked for last.'
  while :; do
    ask 'Your email'
    email="$answer"
    ask 'Your name'
    compose exec api bun apps/worker/src/admin.ts create-agent "$email" "$answer" --admin <&3 &&
      return
    yes_to 'Try again?' y || return 0
  done
}

# Puts the `tilde` command on PATH, without taking over something else of that name.
link_command() {
  [ -f deploy/tilde ] || return 0
  for bin in /usr/local/bin "$HOME/.local/bin"; do
    if [ -e "$bin/tilde" ] || [ -L "$bin/tilde" ]; then
      case "$(readlink "$bin/tilde" || true)" in */deploy/tilde) ;; *) continue ;; esac
    fi
    { mkdir -p "$bin" && ln -sfn "$(pwd)/deploy/tilde" "$bin/tilde"; } 2>/dev/null || continue
    case ":$PATH:" in *":$bin:"*) command_name=tilde ;; *) command_name="$bin/tilde" ;; esac
    return 0
  done
  command_name="$(pwd)/deploy/tilde"
}

connect() { # how to reach the mail provider
  compose exec worker bun apps/worker/src/admin.ts add-mailbox "$address" "$history" "$@" <&3
}

ask_history() {
  if yes_to 'Bring in its existing mail, closed and read?' n; then history=import; else history=fresh; fi
}

imap_mailbox() {
  ask 'IMAP server' "imap.${address#*@}"
  imap="$answer"
  ask 'SMTP server' "smtp.${address#*@}"
  smtp="$answer"
  ask 'Security, tls or starttls' tls
  security="$answer"
  if [ "$security" = starttls ]; then ports='143 587'; else ports='993 465'; fi
  ask 'IMAP port' "${ports% *}"
  imap="$imap:$answer"
  ask 'SMTP port' "${ports#* }"
  smtp="$smtp:$answer"
  ask 'User name' "$address"
  user="$answer"
  ask_history
  say 'Now its password, or an app password.'
  connect --imap "$imap" --smtp "$smtp" --security "$security" --user "$user"
}

resend_mailbox() {
  ask_history
  say 'Now the API key.'
  connect --resend
}

add_mailbox() {
  say ''
  say 'The support mailbox. How does its mail reach you?'
  say '  1) IMAP and SMTP, with a password or app password. Gmail and Microsoft 365 accounts'
  say '     that only allow OAuth sign-in cannot be connected yet.'
  say '  2) Resend, with a full-access API key. Turn on receiving for your domain in Resend'
  say '     first, and add the MX record it shows.'
  say '  3) Connect it later, by running this again.'
  while :; do
    ask 'Choose 1, 2 or 3' "${choice:-1}"
    case "$answer" in
      1) connector=imap_mailbox ;;
      2) connector=resend_mailbox ;;
      3) return 0 ;;
      *) continue ;;
    esac
    choice="$answer"
    ask 'Support address' "${address:-}"
    address="$answer"
    "$connector" && return
    yes_to 'Try again?' y || return 0
  done
}

main() {
  command -v curl >/dev/null || die 'Install curl first.'
  command -v docker >/dev/null || die 'Install Docker first: https://docs.docker.com/engine/install/'
  docker compose version >/dev/null 2>&1 || die 'Install the Docker Compose plugin first.'
  docker info >/dev/null 2>&1 ||
    die 'Cannot reach Docker. Start it, or run this as a user who may use it (for example with sudo).'
  (: </dev/tty) 2>/dev/null || die 'Run this from a terminal: it asks questions.'
  exec 3</dev/tty

  # Already inside an install, or the folder to make or find one in.
  if [ -z "${TILDE_DIR:-}" ] && [ -f deploy/.env ]; then TILDE_DIR=.; fi
  mkdir -p "${TILDE_DIR:-tilde}"
  cd "${TILDE_DIR:-tilde}"
  say "Tilde in $(pwd)"

  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  curl -fsSL "$BUNDLE" -o "$tmp/bundle.tar.gz" || die "Could not download $BUNDLE"
  mkdir "$tmp/new"
  tar -xzf "$tmp/bundle.tar.gz" -C "$tmp/new"
  latest="$(setting TILDE_VERSION "$tmp/new/deploy/.env.example")"

  if [ -f deploy/.env ]; then
    current="$(setting TILDE_VERSION deploy/.env)"
    if [ "$current" != "$latest" ] && yes_to "Upgrade from $current to $latest?" y; then
      say 'Backing up first...'
      compose up -d --wait postgres
      sh deploy/backup.sh backups
      tar -xzf "$tmp/bundle.tar.gz"
      sed "s|^TILDE_VERSION=.*|TILDE_VERSION=$latest|" deploy/.env >"$tmp/env"
      cat "$tmp/env" >deploy/.env
    elif [ "$current" = "$latest" ]; then
      say "$current is the newest release."
    fi
  else
    tar -xzf "$tmp/bundle.tar.gz"
    configure
  fi

  say ''
  say 'Starting Tilde...'
  start ||
    die "Tilde did not start. See: cd $(pwd) && docker compose -f deploy/docker-compose.yml logs"

  [ "$(count agents)" != 0 ] || add_admin
  [ "$(count mailboxes)" != 0 ] || add_mailbox

  say ''
  domain="$(setting TILDE_DOMAIN deploy/.env)"
  http="$(setting HTTP_PORT deploy/.env)"
  https="$(setting HTTPS_PORT deploy/.env)"
  say "Tilde is running: $(address_of "$domain" "${https:-443}")"
  if [ "$domain" != localhost ] && [ "${http:-80} ${https:-443}" != '80 443' ]; then
    say "It listens on ports ${http:-80} and ${https:-443}. A certificate for $domain can only be made"
    say "if ports 80 and 443 reach those, for example through the web server that holds them."
  fi
  command_name=''
  link_command
  [ -z "$command_name" ] || say "For accounts, passwords and upgrades, run: $command_name"
  say "Keep a copy of $(pwd)/deploy/.env somewhere off this server: backups need it."
}

# Nothing runs until the whole script has arrived.
main
