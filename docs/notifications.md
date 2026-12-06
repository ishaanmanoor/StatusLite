# Notifications

Alerts fire when a monitor **changes** status (up → down, down → up, up → degraded, and so on). Failures during maintenance windows are silent. A notification whose URL or token resolves to an empty value (for example, a secret that isn't set) is skipped quietly.

```json
"notifications": [
  { "type": "slack",    "url": "${SLACK_WEBHOOK_URL}" },
  { "type": "discord",  "url": "${DISCORD_WEBHOOK_URL}", "on": ["down", "up"] },
  { "type": "teams",    "url": "${TEAMS_WEBHOOK_URL}" },
  { "type": "telegram", "token": "${TELEGRAM_BOT_TOKEN}", "chatId": "${TELEGRAM_CHAT_ID}" },
  { "type": "ntfy",     "url": "https://ntfy.sh/acme-status-alerts" },
  { "type": "webhook",  "url": "https://hooks.acme.com/status", "headers": { "X-Token": "${HOOK_TOKEN}" },
    "monitors": ["api", "web"] }
]
```

## Filters

| Key | Description |
|---|---|
| `on` | Only for these new statuses: any of `down`, `up`, `degraded` |
| `monitors` | Only for these monitor ids |
| `enabled` | `false` turns the channel off without deleting it |

## Channel setup

- **Slack**: create an [incoming webhook](https://api.slack.com/messaging/webhooks) and store its URL as `SLACK_WEBHOOK_URL`.
- **Discord**: Channel settings → Integrations → Webhooks → New webhook → Copy URL. Messages are rich embeds coloured by status.
- **Microsoft Teams**: use a Workflows "Post to a channel when a webhook request is received" URL.
- **Telegram**: create a bot with @BotFather and store the bot token and your chat id.
- **ntfy**: any topic URL on ntfy.sh or your own server. The body is plain text.

## Generic webhook payload

```json
{
  "event": "status.changed",
  "monitor": { "id": "api", "name": "API", "group": "Core" },
  "from": "up",
  "to": "down",
  "error": "HTTP 503",
  "ms": 812,
  "at": "2026-12-06T14:05:12.000Z",
  "url": "https://status.acme.com/",
  "text": "🔴 API is down (was up · reason: HTTP 503 · 812 ms)"
}
```

Use it to page through PagerDuty or Opsgenie, post to chat tools we don't cover, or trigger automation.
