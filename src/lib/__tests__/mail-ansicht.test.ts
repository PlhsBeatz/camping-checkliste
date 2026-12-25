import { describe, expect, it } from 'vitest'
import { anhangTyp, leseMail } from '@/lib/mail-ansicht'

const roh = (zeilen: string[]) => new TextEncoder().encode(zeilen.join('\r\n')).buffer as ArrayBuffer

describe('leseMail (#201)', () => {
  it('trennt eingebettete Bilder von Anhängen', async () => {
    const mail = await leseMail(
      roh([
        'Subject: Buchung', 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary=x', '',
        '--x', 'Content-Type: text/html; charset=utf-8', '', '<p>Grüße</p><img src="cid:logo@platz">',
        '--x', 'Content-Type: image/png; name=logo.png', 'Content-ID: <logo@platz>', 'Content-Transfer-Encoding: base64', '', 'iVBORw0KGgo=',
        '--x', 'Content-Type: application/octet-stream', 'Content-Disposition: attachment; filename="Buchung.PDF"', 'Content-Transfer-Encoding: base64', '', 'JVBERi0xLjQ=',
        '--x', 'Content-Type: text/html', 'Content-Disposition: attachment; filename="falle.html"', '', '<script>1</script>',
        '--x--', '',
      ])
    )
    expect(mail.html).toContain('Grüße')
    expect(mail.bilder['logo@platz']).toBe('data:image/png;base64,iVBORw0KGgo=')
    expect(mail.anhaenge.map(({ name, typ, anzeigbar }) => ({ name, typ, anzeigbar }))).toEqual([
      { name: 'Buchung.PDF', typ: 'application/pdf', anzeigbar: true },
      { name: 'falle.html', typ: 'application/octet-stream', anzeigbar: false },
    ])
  })

  it('reine Textmail', async () => {
    const mail = await leseMail(roh(['Subject: x', 'Content-Type: text/plain; charset=utf-8', '', 'Nur Text']))
    expect(mail.html).toBeNull()
    expect(mail.text).toContain('Nur Text')
  })
})

describe('anhangTyp', () => {
  it('lässt nur PDF und Rasterbilder als anzeigbaren Typ zu', () => {
    expect(anhangTyp('image/svg+xml', 'a.svg')).toBe('application/octet-stream')
    expect(anhangTyp('text/html', 'a.pdf')).toBe('application/octet-stream')
    expect(anhangTyp('image/JPG', 'a.jpg')).toBe('image/jpeg')
    expect(anhangTyp('application/pdf', '')).toBe('application/pdf')
  })
})
