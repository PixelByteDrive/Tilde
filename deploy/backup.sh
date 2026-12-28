#!/bin/sh
# Writes the database and the stored mail and attachments to a new dated folder.
# Usage: deploy/backup.sh [folder, default ./backups]
set -eu
umask 077
root="${1:-backups}"
dir="$root/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$root"
mkdir "$dir.part"
compose="docker compose -f $(dirname "$0")/docker-compose.yml"

# The database first: files are written before the rows that point at them,
# so a file copy taken afterwards has everything the database refers to.
$compose exec -T postgres pg_dump -U tilde -Fc tilde > "$dir.part/database.dump"
# Not files still being written. Tar answers 1 when one was removed under it, which is fine:
# only uploads nobody has used for a day are.
$compose run --rm --no-deps -T api \
  sh -c "tar -C /data --exclude='*.tmp' -czf - . || [ \$? -eq 1 ]" > "$dir.part/files.tar.gz"
mv "$dir.part" "$dir"
echo "$dir"
