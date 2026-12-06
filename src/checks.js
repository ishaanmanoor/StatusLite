import net from 'node:net';
import tls from 'node:tls';
import dns from 'node:dns';

const UA = 'StatusLite/1.0 (+https://github.com/ishaanmanoor/StatusLite)';

/** "200-299", 200, [200, "300-399"] -> predicate */
export function statusMatcher(spec = '200-399') {
  const parts = Array.isArray(spec) ? spec : [spec];
  const tests = parts.map((p) => {
    const s = String(p).trim();
    const m = s.match(/^(\d{3})\s*-\s*(\d{3})$/);
    if (m) return (c) => c >= Number(m[1]) && c <= Number(m[2]);
    if (/^\dxx$/i.test(s)) return (c) => Math.floor(c / 100) === Number(s[0]);
    return (c) => c === Number(s);
  });
  return (code) => tests.some((t) => t(code));
}

/** Read "a.b.0.c" from an object. */
export function getPath(obj, p) {
  return String(p)
    .split('.')
    .filter(Boolean)
    .reduce((acc, k) => (acc == null ? undefined : acc[k]), obj);
}

// Reads the certificate's expiry date only; no data is sent on this socket.
// Verification is off here so an expired cert can still be read and reported;
// the real request in checkHttp() uses fetch(), which verifies TLS normally.
export function sslDaysLeft(host, port = 443, timeout = 8000) {
  return new Promise((resolve) => {
    const sock = tls.connect({ host, port, servername: host, rejectUnauthorized: false, timeout }, () => {
      const cert = sock.getPeerCertificate();
      sock.end();
      if (!cert || !cert.valid_to) return resolve(null);
      resolve(Math.floor((new Date(cert.valid_to) - Date.now()) / 86400000));
    });
    sock.on('error', () => resolve(null));
    sock.on('timeout', () => {
      sock.destroy();
      resolve(null);
    });
  });
}

async function checkHttp(m) {
  const started = performance.now();
  const res = await fetch(m.url, {
    method: m.method || 'GET',
    headers: { 'user-agent': UA, accept: '*/*', ...(m.headers || {}) },
    body: m.body ? (typeof m.body === 'string' ? m.body : JSON.stringify(m.body)) : undefined,
    redirect: m.followRedirects === false ? 'manual' : 'follow',
    signal: AbortSignal.timeout(m.timeout),
  });
  const expect = m.expect || {};
  const needBody = expect.keyword || expect.notKeyword || expect.json;
  const text = needBody ? await res.text() : (await res.arrayBuffer(), '');
  const ms = Math.round(performance.now() - started);
  const out = { ms, code: res.status };

  if (!statusMatcher(expect.status)(res.status)) return { ...out, status: 'down', error: `HTTP ${res.status}` };
  if (expect.keyword && !text.includes(expect.keyword)) {
    return { ...out, status: 'down', error: `Keyword "${expect.keyword}" not found` };
  }
  if (expect.notKeyword && text.includes(expect.notKeyword)) {
    return { ...out, status: 'down', error: `Unexpected keyword "${expect.notKeyword}" found` };
  }
  if (expect.json) {
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      return { ...out, status: 'down', error: 'Response is not JSON' };
    }
    const actual = getPath(body, expect.json.path);
    if ('equals' in expect.json && actual !== expect.json.equals) {
      // Don't echo the actual value: errors are published on the status page.
      return { ...out, status: 'down', error: `JSON check failed: ${expect.json.path} did not match` };
    }
  }

  if (m.url.startsWith('https:') && m.sslWarnDays > 0) {
    const u = new URL(m.url);
    const days = await sslDaysLeft(u.hostname, Number(u.port) || 443);
    if (days != null) {
      out.sslDaysLeft = days;
      if (days < 0) return { ...out, status: 'down', error: 'TLS certificate expired' };
      if (days < m.sslWarnDays) return { ...out, status: 'degraded', error: `TLS certificate expires in ${days}d` };
    }
  }
  if (ms > m.degradedMs) return { ...out, status: 'degraded', error: `Slow response (${ms} ms)` };
  return { ...out, status: 'up' };
}

function checkTcp(m) {
  return new Promise((resolve) => {
    const started = performance.now();
    const sock = net.connect({ host: m.host, port: Number(m.port) });
    const done = (r) => {
      sock.destroy();
      resolve(r);
    };
    sock.setTimeout(m.timeout, () => done({ status: 'down', error: 'Connection timed out' }));
    sock.on('connect', () => {
      const ms = Math.round(performance.now() - started);
      done({ status: ms > m.degradedMs ? 'degraded' : 'up', ms });
    });
    sock.on('error', (e) => done({ status: 'down', error: e.code || e.message }));
  });
}

async function checkDns(m) {
  const resolver = new dns.promises.Resolver({ timeout: m.timeout, tries: 1 });
  if (m.server) resolver.setServers([m.server]);
  const started = performance.now();
  const records = await resolver.resolve(m.hostname, m.recordType || 'A');
  const ms = Math.round(performance.now() - started);
  const flat = records.map((r) => (typeof r === 'string' ? r : Array.isArray(r) ? r.join('') : JSON.stringify(r)));
  if (!flat.length) return { status: 'down', ms, error: 'No records' };
  if (m.expect?.contains && !flat.some((r) => r.includes(m.expect.contains))) {
    return { status: 'down', ms, error: `No record contains "${m.expect.contains}"` };
  }
  return { status: ms > m.degradedMs ? 'degraded' : 'up', ms };
}

const RUNNERS = { http: checkHttp, tcp: checkTcp, dns: checkDns };

/** Run one monitor with retries. Always resolves with { status, ms, code?, error?, sslDaysLeft? }. */
export async function runCheck(m) {
  const attempts = Math.max(1, Number(m.retries) + 1);
  let last;
  for (let i = 0; i < attempts; i++) {
    try {
      last = await RUNNERS[m.type](m);
    } catch (e) {
      const msg = e?.name === 'TimeoutError' ? `Timed out after ${m.timeout} ms` : e?.cause?.code || e?.code || e?.message;
      last = { status: 'down', error: String(msg || 'Unknown error') };
    }
    if (last.status !== 'down') break;
    if (i < attempts - 1) await new Promise((r) => setTimeout(r, 1500));
  }
  return last;
}
