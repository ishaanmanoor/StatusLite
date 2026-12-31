// Outbound alerts on status changes. Every channel is a single HTTPS POST.
import { requestError } from './checks.js';

const EMOJI = { down: '🔴', degraded: '🟡', up: '🟢', maintenance: '🔵' };

export function describe(evt) {
  const { monitor, from, to, result } = evt;
  const head = `${EMOJI[to] || '⚪'} ${monitor.name} is ${to === 'up' ? 'back up' : to}`;
  const detail = [
    from ? `was ${from}` : null,
    result?.error ? `reason: ${result.error}` : null,
    result?.ms != null ? `${result.ms} ms` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return { head, detail, text: detail ? `${head} (${detail})` : head };
}

const COLORS = { down: 0xff5c5c, degraded: 0xf5b041, up: 0x3ddc97, maintenance: 0x5b9dff };

function payload(channel, evt, siteUrl) {
  const { head, detail, text } = describe(evt);
  switch (channel.type) {
    case 'slack':
      return { text: siteUrl ? `${text} <${siteUrl}|status page>` : text };
    case 'discord':
      return {
        username: channel.username || 'StatusLite',
        embeds: [{ title: head, description: detail || undefined, url: siteUrl || undefined, color: COLORS[evt.to] }],
      };
    case 'teams':
      return { text: siteUrl ? `${text} — [status page](${siteUrl})` : text };
    case 'telegram':
      return { chat_id: channel.chatId, text: siteUrl ? `${text}\n${siteUrl}` : text, disable_web_page_preview: true };
    case 'ntfy':
      return text;
    default:
      return {
        event: 'status.changed',
        monitor: { id: evt.monitor.id, name: evt.monitor.name, group: evt.monitor.group },
        from: evt.from,
        to: evt.to,
        error: evt.result?.error ?? null,
        ms: evt.result?.ms ?? null,
        at: new Date().toISOString(),
        url: siteUrl || null,
        text,
      };
  }
}

function endpoint(channel) {
  if (channel.type === 'telegram') return channel.token ? `https://api.telegram.org/bot${channel.token}/sendMessage` : '';
  return channel.url || '';
}

/** Fan out one status-change event. Failures are logged, never thrown. */
export async function notify(channels, evt, siteUrl = '') {
  const jobs = (channels || [])
    .filter((c) => c && c.enabled !== false)
    .filter((c) => !c.monitors || c.monitors.includes(evt.monitor.id))
    .filter((c) => !c.on || c.on.includes(evt.to))
    .map(async (c) => {
      const url = endpoint(c);
      if (!url) return; // secret not configured: skip quietly
      const body = payload(c, evt, siteUrl);
      const isText = typeof body === 'string';
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': isText ? 'text/plain' : 'application/json', ...(c.headers || {}) },
          body: isText ? body : JSON.stringify(body),
          signal: AbortSignal.timeout(10000),
        });
        if (!res.ok) console.warn(`[notify] ${c.type} responded ${res.status}`);
      } catch (e) {
        console.warn(`[notify] ${c.type} failed: ${requestError(e)}`);
      }
    });
  await Promise.all(jobs);
}
