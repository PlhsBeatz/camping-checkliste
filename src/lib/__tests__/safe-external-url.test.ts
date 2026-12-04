import { describe, expect, it } from 'vitest'
import { isSafeExternalUrl } from '@/lib/safe-external-url'

const ok = (u: string) => isSafeExternalUrl(new URL(u))

describe('isSafeExternalUrl', () => {
  it('erlaubt öffentliche http(s)-Ziele', () => {
    expect(ok('https://www.hymer.com/bild.jpg')).toBe(true)
    expect(ok('http://example.org:8080/a.png')).toBe(true)
    expect(ok('https://8.8.8.8/x.png')).toBe(true)
    expect(ok('https://[2606:4700::1111]/x.png')).toBe(true)
  })

  it('weist andere Protokolle und Zugangsdaten ab', () => {
    expect(ok('ftp://example.org/a.png')).toBe(false)
    expect(ok('file:///etc/passwd')).toBe(false)
    expect(ok('https://user:pass@example.org/a.png')).toBe(false)
  })

  it('weist lokale Namen ab', () => {
    expect(ok('http://localhost/a.png')).toBe(false)
    expect(ok('http://LOCALHOST./a.png')).toBe(false)
    expect(ok('http://app.localhost/a.png')).toBe(false)
    expect(ok('http://drucker.local/a.png')).toBe(false)
    expect(ok('http://metadata.internal/a.png')).toBe(false)
  })

  it('weist private und reservierte IPv4 ab', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1']) {
      expect(ok(`http://${ip}/a.png`), ip).toBe(false)
    }
    expect(ok('http://172.32.0.1/a.png')).toBe(true)
  })

  it('weist Zahlen-Hosts und private IPv6 ab', () => {
    expect(ok('http://2130706433/a.png')).toBe(false)
    expect(ok('http://0x7f000001/a.png')).toBe(false)
    expect(ok('http://[::1]/a.png')).toBe(false)
    expect(ok('http://[fd00::1]/a.png')).toBe(false)
    expect(ok('http://[fe80::1]/a.png')).toBe(false)
    expect(ok('http://[::ffff:127.0.0.1]/a.png')).toBe(false)
  })
})
