#!/usr/bin/env bash
# Opens DNS (53) and HTTPS (443) out on the NAT adapter, runs a command
# (default: git pull origin dev), then removes ONLY the rules it added.
# Usage: bash scripts/temp-net.sh            -> git pull
#        bash scripts/temp-net.sh npm install

NATIP=$(ip -4 -o addr show enp0s3 | awk '{print $4}' | cut -d/ -f1)
LOG="$HOME/temp-net.log"

RULES=(
  "out on enp0s3 from $NATIP to 10.0.2.3 port 53 proto udp"
  "out on enp0s3 from $NATIP to 10.0.2.3 port 53 proto tcp"
  "out on enp0s3 from $NATIP to any port 443 proto tcp"
)
ADDED=()

cleanup() {
  for r in "${ADDED[@]}"; do
    sudo ufw --force delete allow $r >/dev/null
  done
  echo "$(date -Is) TEMP_RULES_CLOSED removed=${#ADDED[@]}" | tee -a "$LOG"
}
trap cleanup EXIT INT TERM

sudo -v || exit 1

for r in "${RULES[@]}"; do
  out=$(sudo ufw allow $r 2>&1)
  case "$out" in
    *Skipping*) echo "already exists, leaving it alone: $r" ;;
    *)          ADDED+=("$r") ;;
  esac
done
echo "$(date -Is) TEMP_RULES_OPEN added=${#ADDED[@]}" | tee -a "$LOG"

if [ $# -eq 0 ]; then
  git pull origin dev
else
  "$@"
fi