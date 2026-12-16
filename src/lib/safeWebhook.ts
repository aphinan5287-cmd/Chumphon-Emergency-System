import dns from 'node:dns/promises';
import net from 'node:net';

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10
  if (a === 127) return true; // 127.0.0.0/8
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateOrReservedIp(ipRaw: string): boolean {
  const ip = ipRaw.trim().toLowerCase();
  const ipVersion = net.isIP(ip);
  if (ipVersion === 4) {
    return isPrivateOrReservedIpv4(ip);
  }
  if (ipVersion === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('::ffff:')) {
      const mapped = ip.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) {
        return isPrivateOrReservedIpv4(mapped);
      }
      return true;
    }
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // Unique local fc00::/7
    if (/^fe[89ab]/.test(ip)) return true; // Link-local fe80::/10
    if (ip.startsWith('ff')) return true; // Multicast
    return false;
  }
  return true;
}

export async function validateSafeHttpsWebhookUrl(rawUrl: string): Promise<URL> {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('รูปแบบ URL ของ Webhook ไม่ถูกต้อง');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('รองรับเฉพาะ Webhook ที่ใช้โปรโตคอล HTTPS เท่านั้น');
  }
  if (parsed.username || parsed.password) {
    throw new Error('ไม่อนุญาตให้ระบุข้อมูลยืนยันตัวตนใน URL');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new Error('ไม่อนุญาตให้เชื่อมต่อ Webhook ไปยังที่อยู่ภายในเครือข่าย');
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('ไม่อนุญาตให้ใช้หมายเลข IP ภายในหรือ IP ต้องห้ามสำหรับ Webhook');
    }
    return parsed;
  }

  let resolved: { address: string; family: number }[];
  try {
    resolved = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error('ไม่พบชื่อโดเมนปลายทางของ Webhook (DNS Lookup ไม่สำเร็จ)');
  }

  if (!resolved || resolved.length === 0) {
    throw new Error('ไม่พบที่อยู่ปลายทางของ Webhook');
  }

  for (const record of resolved) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error('โดเมนปลายทางของ Webhook ชี้ไปยังเครือข่ายภายในที่ไม่อนุญาต');
    }
  }

  return parsed;
}

export async function dispatchSafeHttpsWebhook(
  rawUrl: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; status: number }> {
  const safeUrl = await validateSafeHttpsWebhookUrl(rawUrl);
  const res = await fetch(safeUrl.toString(), {
    method: 'POST',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'Chumphon-SMART-AED/1.0',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(6000),
  });
  return {
    ok: res.ok,
    status: res.status,
  };
}
