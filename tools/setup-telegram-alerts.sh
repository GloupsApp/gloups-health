#!/usr/bin/env bash
set -euo pipefail

# Run interactively after creating the Gloups bot through @BotFather.
# Neither the bot token nor Telegram message bodies are printed or committed.
telegram_host=${GLOUPS_GRAFANA_SSH_HOST:-gloups@srv1.gloups.app}
if [[ ! "$telegram_host" =~ ^[a-zA-Z0-9][a-zA-Z0-9._@-]*$ ]]; then
  echo 'GLOUPS_GRAFANA_SSH_HOST must be an SSH hostname or user@hostname.' >&2
  exit 1
fi
telegram_ssh=(ssh -T -o 'ProxyCommand=cloudflared access ssh --hostname %h'
  -o BatchMode=yes -o ConnectTimeout=20 "$telegram_host")

if ! "${telegram_ssh[@]}" 'sudo -n test -s /etc/gloups/observability/telegram-bot-token'; then
  read -r -s -p 'BotFather token (hidden): ' telegram_token </dev/tty
  printf '\n'
  if [[ ! "$telegram_token" =~ ^[0-9]+:[a-zA-Z0-9_-]+$ ]]; then
    unset telegram_token
    echo 'The token format is invalid.' >&2
    exit 1
  fi
  printf '%s\n' "$telegram_token" | "${telegram_ssh[@]}" \
    "sudo -n /bin/sh -c 'umask 077; mkdir -p /etc/gloups/observability; cat > /etc/gloups/observability/telegram-bot-token; chmod 0600 /etc/gloups/observability/telegram-bot-token'"
  unset telegram_token
fi

telegram_nonce=$(openssl rand -hex 16)
"${telegram_ssh[@]}" 'sudo -n python3 -' <<'PY'
import json
import pathlib
import urllib.request

token = pathlib.Path('/etc/gloups/observability/telegram-bot-token').read_text().strip()
try:
    with urllib.request.urlopen('https://api.telegram.org/bot' + token + '/getMe', timeout=15) as response:
        result = json.load(response)
    if not result.get('ok'):
        raise ValueError()
    print('In Telegram, open @' + result['result']['username'] + '.')
except Exception:
    raise SystemExit('Telegram could not validate the bot. Check its token on the server.') from None
PY

printf 'Send this one-time command to the bot: /start %s\n' "$telegram_nonce"
read -r -p 'Press Enter after sending the one-time command: ' telegram_ready </dev/tty

"${telegram_ssh[@]}" "sudo -n python3 - $telegram_nonce" <<'PY'
import json
import os
import pathlib
import sys
import urllib.parse
import urllib.request

directory = pathlib.Path('/etc/gloups/observability')
token = (directory / 'telegram-bot-token').read_text().strip()

def request(method, payload):
    data = urllib.parse.urlencode(payload).encode()
    try:
        with urllib.request.urlopen(
            urllib.request.Request('https://api.telegram.org/bot' + token + '/' + method, data=data),
            timeout=15,
        ) as response:
            result = json.load(response)
        if not result.get('ok'):
            raise ValueError()
        return result['result']
    except Exception:
        raise SystemExit('Telegram setup request failed; no credentials or message contents were logged.') from None

updates = request('getUpdates', {'timeout': 0, 'offset': -100, 'allowed_updates': json.dumps(['message'])})
chats = {
    str(update['message']['chat']['id'])
    for update in updates
    if update.get('message', {}).get('chat', {}).get('type') == 'private'
    and update.get('message', {}).get('text', '').strip() == '/start ' + sys.argv[1]
}
if len(chats) != 1:
    raise SystemExit('Expected one private recipient for this one-time command. Send it to the dedicated bot and rerun.')
chat = next(iter(chats))
path = directory / 'telegram-chat-id'
descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(descriptor, 'w') as output:
    output.write(chat + '\n')
os.chmod(path, 0o600)
request('sendMessage', {
    'chat_id': chat,
    'text': 'Gloups observability: Telegram alert channel verified. Alertmanager rollout will connect production alerts here.',
    'disable_notification': True,
})
print('Telegram recipient verified and stored on srv1. The bot token remains server-only.')
PY
