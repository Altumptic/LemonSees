#!/bin/bash
# Prepares sshd and two accounts on a THROW-AWAY Linux or macOS CI machine for scripts/validate-ssh.mjs.
set -euo pipefail
[ "${CI:-}" = "true" ] || { echo "only for a throw-away CI machine"; exit 2; }
PASS="Ls-$(openssl rand -hex 12)"
echo "::add-mask::$PASS"
mkdir -p ~/.ssh && chmod 700 ~/.ssh && chmod go-w ~
ssh-keygen -q -t ed25519 -N "" -f "$RUNNER_TEMP/ls_key"
cat "$RUNNER_TEMP/ls_key.pub" >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys

CONF=/etc/ssh/sshd_config.d/000-ls-test.conf
sudo mkdir -p /etc/ssh/sshd_config.d /run/sshd 2>/dev/null || sudo mkdir -p /etc/ssh/sshd_config.d
printf 'PasswordAuthentication yes\nMaxStartups 50:30:100\n' | sudo tee "$CONF" >/dev/null
# OpenSSH 9.8+ blocks an address after failures; the test needs the same address to get in afterwards
[ -f /etc/ssh/ssh_host_ed25519_key ] || sudo ssh-keygen -A
if sudo "$(command -v sshd || echo /usr/sbin/sshd)" -T 2>/dev/null | grep -qi '^persourcepenalties'; then echo 'PerSourcePenalties no' | sudo tee -a "$CONF" >/dev/null; fi

if [ "$(uname)" = Darwin ]; then
  sudo sysadminctl -addUser lstest -password "$PASS" -home /Users/lstest
  sudo createhomedir -c -u lstest >/dev/null 2>&1 || true
  sudo dseditgroup -o edit -a lstest -t user com.apple.access_ssh 2>/dev/null || true
  sudo dseditgroup -o edit -a "$USER" -t user com.apple.access_ssh 2>/dev/null || true
  sudo launchctl load -w /System/Library/LaunchDaemons/ssh.plist 2>/dev/null || true
  sudo launchctl kickstart -k system/com.openssh.sshd 2>/dev/null || true
else
  sudo useradd -m -s /bin/bash lstest
  echo "lstest:$PASS" | sudo chpasswd
  # Other login shells: scripts must behave the same under all of them
  sudo apt-get update -qq && sudo apt-get install -y -qq zsh fish tcsh >/dev/null
  for s in zsh fish tcsh; do sudo useradd -m -s "$(command -v $s)" "ls$s"; echo "ls$s:$PASS" | sudo chpasswd; done
  echo "LS_SHELL_USERS=lszsh lsfish lstcsh" >> "$GITHUB_ENV"
  sudo systemctl restart ssh
fi
for _ in $(seq 1 40); do ssh-keyscan -T 2 127.0.0.1 2>/dev/null | grep -q . && break; sleep 0.5; done
ssh -i "$RUNNER_TEMP/ls_key" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o BatchMode=yes "$USER@127.0.0.1" 'uname -a; ssh -V'
{ echo "LS_SSH_USER=$USER"; echo "LS_SSH_KEY=$RUNNER_TEMP/ls_key"; echo "LS_TEST_USER=lstest"; echo "LS_TEST_PASS=$PASS"; } >> "$GITHUB_ENV"
