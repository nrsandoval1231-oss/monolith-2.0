#!/usr/bin/env bash
# Nightly dump of the live Neon database (D015). Runs inside the "backup" service (infra/vps/compose.yaml).
#
#   backup.sh --daemon   once a day after BACKUP_HOUR_UTC (also catches up after a restart)  [service default]
#   backup.sh --once     take one dump now, then prune
#   backup.sh --check    exit 1 unless the newest dump is under 36 hours old (container healthcheck)
#   backup.sh --status   list dumps
#
# Dumps hold private capture text. Files are mode 600 in a mode 700 directory and are encrypted with
# `age` to a PUBLIC key (BACKUP_AGE_RECIPIENT), so this machine cannot decrypt its own backups. Logs are
# JSON lines with counts and file names only: never connection details or content.
set -euo pipefail
umask 077

DIR="${BACKUP_DIR:-/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
HOUR_UTC="${BACKUP_HOUR_UTC:-2}"
RECIPIENT="${BACKUP_AGE_RECIPIENT:-}"
MIN_KEEP=3                     # never prune below this many dumps, whatever their age
RETRY_AFTER_FAILURE=1800       # seconds before the daemon retries a failed dump
MAX_AGE_MINUTES=$((36 * 60))

log() { # event, optional extra JSON fields (no user data, no secrets)
  printf '{"event":"%s"%s}\n' "$1" "${2:+,$2}"
}
die() { log "$1" "${2:-}"; exit 1; }

validate() {
  [[ "$RETENTION_DAYS" =~ ^[0-9]{1,3}$ ]] && RETENTION_DAYS=$((10#$RETENTION_DAYS)) \
    && ((RETENTION_DAYS >= 1 && RETENTION_DAYS <= 365)) \
    || die backup_invalid_configuration '"setting":"BACKUP_RETENTION_DAYS"'
  [[ "$HOUR_UTC" =~ ^[0-9]{1,2}$ ]] && ((10#$HOUR_UTC <= 23)) \
    || die backup_invalid_configuration '"setting":"BACKUP_HOUR_UTC"'
  HOUR_UTC=$((10#$HOUR_UTC))
  [[ -d "$DIR" ]] || die backup_invalid_configuration '"setting":"BACKUP_DIR"'
  chmod 700 "$DIR" 2>/dev/null || true
  if [[ -n "$RECIPIENT" ]]; then
    [[ "$RECIPIENT" =~ ^age1[a-z0-9]{50,}$ ]] || die backup_invalid_configuration '"setting":"BACKUP_AGE_RECIPIENT"'
  elif [[ "${BACKUP_ALLOW_UNENCRYPTED:-}" != "true" ]]; then
    die backup_invalid_configuration '"setting":"BACKUP_AGE_RECIPIENT","reason":"encryption is required unless BACKUP_ALLOW_UNENCRYPTED=true"'
  fi
}

connection() {
  for v in BACKUP_PGHOST BACKUP_PGUSER BACKUP_PGPASSWORD BACKUP_PGDATABASE; do
    [[ -n "${!v:-}" ]] || die backup_invalid_configuration "\"setting\":\"$v\""
  done
  # Private text travels over this connection: anything but verified TLS is refused for a remote host.
  case "$BACKUP_PGHOST" in
    localhost | 127.0.0.1 | ::1) ;;
    *) [[ "${BACKUP_PGSSLMODE:-verify-full}" == "verify-full" ]] \
         || die backup_invalid_configuration '"setting":"BACKUP_PGSSLMODE","reason":"a remote host requires verify-full"' ;;
  esac
  export PGHOST="$BACKUP_PGHOST" PGPORT="${BACKUP_PGPORT:-5432}" PGUSER="$BACKUP_PGUSER" \
    PGPASSWORD="$BACKUP_PGPASSWORD" PGDATABASE="$BACKUP_PGDATABASE" \
    PGSSLMODE="${BACKUP_PGSSLMODE:-verify-full}" PGSSLROOTCERT="${PGSSLROOTCERT:-/etc/ssl/certs/ca-certificates.crt}" \
    PGCONNECT_TIMEOUT=30
}

newest_dump() { ls -1 "$DIR"/monolith-*.dump "$DIR"/monolith-*.dump.age 2>/dev/null | sort | tail -n 1 || true; }

run_backup() {
  connection
  local server_num server client
  server_num="$(psql -Atq -c 'SHOW server_version_num' 2>/dev/null)" || { log backup_failed '"reason":"cannot_connect"'; return 1; }
  server=$((server_num / 10000))
  client="$(pg_dump --version | sed -E 's/[^0-9]*([0-9]+).*/\1/')"
  if [[ "$server" != "$client" ]]; then
    # pg_dump refuses a newer server; an older server would restore with a mismatched tool.
    log backup_failed "\"reason\":\"pg_dump_version_mismatch\",\"server\":$server,\"client\":$client"
    return 1
  fi
  # A mistyped database name must not produce a "good" backup of the wrong (or an empty) database.
  [[ "$(psql -Atq -c "SELECT to_regclass('public.captures') IS NOT NULL AND to_regclass('public.capture_tombstones') IS NOT NULL" 2>/dev/null)" == "t" ]] \
    || { log backup_failed '"reason":"not_a_monolith_database"'; return 1; }
  local stamp ext final part
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  ext="dump"; [[ -n "$RECIPIENT" ]] && ext="dump.age"
  final="$DIR/monolith-$stamp.$ext"; part="$final.part"
  rm -f "$part"
  # One consistent snapshot (pg_dump uses a single repeatable-read transaction). Custom format is
  # compressed; encryption happens after compression and is streamed, so no plaintext is written to disk.
  local dump=(pg_dump --format=custom --compress=6 --no-owner --no-acl --lock-wait-timeout=60000)
  if [[ -n "$RECIPIENT" ]]; then
    "${dump[@]}" | age -r "$RECIPIENT" -o "$part" || { rm -f "$part"; log backup_failed '"reason":"dump_or_encrypt_failed"'; return 1; }
    [[ "$(head -c 21 "$part")" == "age-encryption.org/v1" ]] || { rm -f "$part"; log backup_failed '"reason":"not_an_age_file"'; return 1; }
  else
    "${dump[@]}" -f "$part" || { rm -f "$part"; log backup_failed '"reason":"dump_failed"'; return 1; }
    pg_restore --list "$part" >/dev/null 2>&1 || { rm -f "$part"; log backup_failed '"reason":"archive_unreadable"'; return 1; }
  fi
  local bytes; bytes="$(stat -c %s "$part")"
  ((bytes > 1024)) || { rm -f "$part"; log backup_failed '"reason":"dump_too_small"'; return 1; }
  # run_backup runs under `||` in the daemon, where errexit is off: every step here is checked by hand.
  mv "$part" "$final" || { rm -f "$part" "$final"; log backup_failed '"reason":"cannot_promote"'; return 1; }
  chmod 600 "$final" || { rm -f "$final"; log backup_failed '"reason":"cannot_chmod"'; return 1; }
  (cd "$DIR" && sha256sum "$(basename "$final")" > "$(basename "$final").sha256") \
    || { rm -f "$final" "$final.sha256"; log backup_failed '"reason":"checksum_failed"'; return 1; }
  chmod 600 "$final.sha256" || true
  [[ -s "$final" && -s "$final.sha256" ]] || { rm -f "$final" "$final.sha256"; log backup_failed '"reason":"promoted_file_missing"'; return 1; }
  log backup_ok "\"file\":\"$(basename "$final")\",\"bytes\":$bytes,\"encrypted\":$([[ -n "$RECIPIENT" ]] && echo true || echo false)"
  prune
}

# Delete dumps older than the retention period, but only after a new dump succeeded, and never leave
# fewer than MIN_KEEP dumps.
prune() {
  local removed=0 f n=0
  find "$DIR" -maxdepth 1 -name '*.part' -mmin +1440 -delete 2>/dev/null || true
  while IFS= read -r f; do
    n=$((n + 1))
    ((n > MIN_KEEP)) || continue
    if [[ -n "$(find "$f" -maxdepth 0 -mmin +$((RETENTION_DAYS * 1440)) 2>/dev/null)" ]]; then
      rm -f -- "$f" "$f.sha256"; removed=$((removed + 1))
    fi
  done < <(ls -1 "$DIR"/monolith-*.dump "$DIR"/monolith-*.dump.age 2>/dev/null | sort -r)
  log backup_pruned "\"removed\":$removed,\"retentionDays\":$RETENTION_DAYS"
}

check() {
  local f; f="$(newest_dump)"
  [[ -n "$f" ]] && [[ -z "$(find "$f" -maxdepth 0 -mmin +$MAX_AGE_MINUTES)" ]]
}

daemon() {
  trap 'log backup_stopping; exit 0' TERM INT
  log backup_started "\"hourUtc\":$HOUR_UTC,\"retentionDays\":$RETENTION_DAYS,\"encrypted\":$([[ -n "$RECIPIENT" ]] && echo true || echo false)"
  local next_try=0 today now
  while true; do
    today="$(date -u +%Y%m%d)"; now="$(date -u +%s)"
    # Due: it is past the hour, and no dump exists for today's date. Restarts therefore catch up.
    # Only COMPLETED dumps count (not .part or .sha256 files a killed run may leave behind).
    if (( 10#$(date -u +%H) >= HOUR_UTC )) && (( now >= next_try )) \
       && ! compgen -G "$DIR/monolith-${today}T??????Z.dump" >/dev/null \
       && ! compgen -G "$DIR/monolith-${today}T??????Z.dump.age" >/dev/null; then
      run_backup || next_try=$((now + RETRY_AFTER_FAILURE))
    fi
    sleep 300 & wait $!
  done
}

case "${1:-}" in
  --daemon) validate; daemon ;;
  --once) validate; run_backup ;;
  --check) check ;;
  --status) ls -l "$DIR" ;;
  *) echo "usage: backup.sh --daemon|--once|--check|--status" >&2; exit 2 ;;
esac
