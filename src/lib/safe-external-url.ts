/**
 * Prüft, ob eine URL ein öffentliches http(s)-Ziel ist – für serverseitige Abrufe fremder URLs
 * (z. B. Bild-Proxy). Weist lokale Namen sowie private/reservierte IP-Literale ab, damit der
 * Server nicht als Brücke in interne Netze dient. Namensauflösung prüfen wir nicht (im Worker
 * nicht möglich); Cloudflare blockiert private Ziele zusätzlich selbst.
 */
export function isSafeExternalUrl(url: URL): boolean {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false
  if (url.username || url.password) return false

  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  if (!host) return false
  if (host === 'localhost' || /\.(localhost|local|internal|lan|home\.arpa)$/.test(host)) return false

  // IPv6-Literal: hostname kommt als „[…]“
  if (host.startsWith('[')) return isPublicIPv6(host.slice(1, -1))

  const v4 = parseIPv4(host)
  if (v4) return isPublicIPv4(v4)
  // Reine Zahl/Hex als Host (z. B. „2130706433“) – Browser/Fetch lösen das als IPv4 auf
  if (/^(0x[0-9a-f]+|\d+)$/.test(host)) return false
  return true
}

function parseIPv4(host: string): number[] | null {
  const parts = host.split('.')
  if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p))) return null
  const nums = parts.map(Number)
  return nums.every((n) => n <= 255) ? nums : null
}

function isPublicIPv4([a, b]: number[]): boolean {
  if (a === undefined || b === undefined) return false
  if (a === 0 || a === 10 || a === 127) return false
  if (a === 100 && b >= 64 && b <= 127) return false // Carrier-grade NAT
  if (a === 169 && b === 254) return false // Link-local / Cloud-Metadaten
  if (a === 172 && b >= 16 && b <= 31) return false
  if (a === 192 && b === 168) return false
  if (a === 192 && b === 0) return false
  if (a === 198 && (b === 18 || b === 19)) return false
  if (a >= 224) return false // Multicast und reserviert
  return true
}

function isPublicIPv6(addr: string): boolean {
  const a = addr.toLowerCase()
  if (a === '::' || a === '::1') return false
  if (/^f[cd]/.test(a)) return false // Unique local
  if (/^fe[89ab]/.test(a)) return false // Link-local
  if (a.startsWith('ff')) return false // Multicast
  // IPv4-gemappt (::ffff:127.0.0.1 bzw. ::ffff:7f00:1)
  const mapped = a.match(/^::ffff:(.+)$/)
  if (mapped?.[1]) {
    const v4 = parseIPv4(mapped[1])
    if (v4) return isPublicIPv4(v4)
    return false
  }
  return true
}
