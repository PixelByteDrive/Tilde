#!/bin/sh
# Replaces everything in this install with a backup made by backup.sh.
# Usage: deploy/restore.sh <backup folder> --yes
set -eu
dir="${1:-}"
if [ ! -f "$dir/database.dump" ] || [ ! -f "$dir/files.tar.gz" ] || [ "${2:-}" != --yes ]; then
  echo 'Usage: deploy/restore.sh <backup folder> --yes   (current data is deleted)' >&2
  exit 1
fi
compose="docker compose -f $(dirname "$0")/docker-compose.yml"

$compose stop web api worker
$compose up -d --wait postgres redis
# Queued jobs and rate limits belong to the data being replaced.
$compose exec -T redis redis-cli flushall
$compose exec -T postgres dropdb -U tilde --force tilde
$compose exec -T postgres createdb -U tilde tilde
$compose exec -T postgres pg_restore -U tilde -d tilde --exit-on-error < "$dir/database.dump"
# Mail waiting at backup time may have gone out since. A person decides whether to send it again.
$compose exec -T postgres psql -U tilde -d tilde -v ON_ERROR_STOP=1 -c \
  "update messages set sent_status = 'failed' where sent_status in ('queued', 'sending')"
$compose run --rm --no-deps -T api sh -c 'find /data -mindepth 1 -delete && tar -C /data -xzf -' \
  < "$dir/files.tar.gz"
$compose up -d
echo 'Restored.'
