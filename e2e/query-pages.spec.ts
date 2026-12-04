import { expect, test } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/**
 * #246: Alle auf TanStack Query umgestellten Seiten einmal öffnen – ohne Laufzeitfehler,
 * Lade-Skeleton verschwindet. Erster Aufruf im Dev-Server kompiliert on demand (langsam).
 */
const PAGES = [
  '/',
  '/urlaube',
  '/ausruestung',
  '/campingplaetze',
  '/rastplaetze',
  '/pack-status',
  '/tools/wartung',
  '/tools/verbrauch',
  '/tools/checklisten',
  '/tools/optimierungen',
  '/tools/vorschlaege',
  '/einstellungen/kategorien',
  '/einstellungen/tags',
  '/einstellungen/mitreisende',
  '/einstellungen/transportmittel',
  '/einstellungen/verbrauch-medien',
  '/einstellungen/wartung-vorlagen',
  '/einstellungen/standort',
  '/einstellungen/feedback',
  '/einstellungen/infos',
]

test.describe.configure({ timeout: 600_000 })

// DEBUG #418: DOM-Änderungen vor der Hydration und Commit-Zeitpunkt protokollieren
export const DIAG = `(() => {
  const t0 = performance.now()
  const log = []
  window.__diag = log
  const desc = (n) => {
    if (!n) return 'null'
    if (n.nodeType === 3) return '#text(' + JSON.stringify((n.textContent || '').slice(0, 40)) + ')'
    if (n.nodeType === 8) return '#comment(' + JSON.stringify((n.textContent || '').slice(0, 40)) + ')'
    if (n.nodeType !== 1) return '#node' + n.nodeType
    let s = n.tagName.toLowerCase()
    if (n.id) s += '#' + n.id
    for (const a of ['rel', 'href', 'src', 'name', 'class', 'hidden', 'role']) {
      const v = n.getAttribute && n.getAttribute(a)
      if (v != null) s += '[' + a + '=' + JSON.stringify(v.slice(-60)) + ']'
    }
    return s
  }
  const path = (n) => {
    const p = []
    while (n && n.nodeType === 1 && p.length < 4) { p.unshift(n.tagName.toLowerCase()); n = n.parentNode }
    return p.join('>')
  }
  const reactAttached = () => Object.keys(document).some((k) => k.startsWith('__reactContainer'))
  new MutationObserver((muts) => {
    for (const m of muts) {
      const base = { t: Math.round(performance.now() - t0), rs: document.readyState, react: reactAttached(), type: m.type, target: path(m.target) + ' ' + desc(m.target) }
      if (m.type === 'childList') {
        // Parser-Einfügungen sind normal – nur Knoten außerhalb des Parsers interessant, daher alles loggen, aber kompakt
        for (const n of m.addedNodes) log.push({ ...base, add: desc(n) })
        for (const n of m.removedNodes) log.push({ ...base, remove: desc(n) })
      } else if (m.type === 'attributes') {
        log.push({ ...base, attr: m.attributeName, old: (m.oldValue || '').slice(0, 80), now: ((m.target.getAttribute && m.target.getAttribute(m.attributeName)) || '').slice(0, 80) })
      } else {
        log.push({ ...base, text: (m.target.textContent || '').slice(0, 80) })
      }
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeOldValue: true, characterData: true })
  document.addEventListener('DOMContentLoaded', () => {
    log.push({ t: Math.round(performance.now() - t0), event: 'DOMContentLoaded', react: reactAttached() })
    window.__dclHtml = document.documentElement.outerHTML
  })
  window.addEventListener('error', (e) => {
    log.push({ t: Math.round(performance.now() - t0), event: 'error', msg: String(e.message).slice(0, 80), rs: document.readyState })
  })
  // Client-Baum (Host-Fibers) beim ersten Commit mitschneiden
  const dump = (f, d, out) => {
    for (let c = f; c; c = c.sibling) {
      let next = d
      if (c.tag === 5 || c.tag === 26 || c.tag === 27) {
        const p = c.memoizedProps || {}
        let s = c.type
        for (const a of ['id', 'rel', 'href', 'src', 'name', 'hidden', 'role', 'precedence', 'async']) if (p[a] != null && p[a] !== false) s += '[' + a + '=' + String(p[a]).slice(-50) + ']'
        if (p.className) s += '.' + String(p.className).slice(0, 40)
        if (typeof p.children === 'string' || typeof p.children === 'number') s += ' "' + String(p.children).slice(0, 40) + '"'
        out.push('  '.repeat(d) + (c.tag === 26 ? '(hoistable) ' : '') + s)
        next = d + 1
      } else if (c.tag === 6) {
        out.push('  '.repeat(d) + '#text "' + String(c.memoizedProps).slice(0, 40) + '"')
      } else if (c.tag === 13) {
        out.push('  '.repeat(d) + '<Suspense' + (c.memoizedState ? ' state=' + (c.memoizedState.dehydrated ? 'dehydrated' : 'fallback') : '') + '>')
        next = d + 1
      }
      if (out.length < 400 && c.child) dump(c.child, next, out)
    }
  }
  let commits = 0
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    renderers: new Map(), supportsFiber: true, isDisabled: false,
    inject() { log.push({ t: Math.round(performance.now() - t0), event: 'react-inject', rs: document.readyState }); return 1 },
    onScheduleFiberRoot() {},
    onCommitFiberRoot(id, root) {
      if (commits >= 2) return
      const out = []
      try { dump(root.current.child, 0, out) } catch (err) { out.push('dump failed ' + err) }
      if (out.length === 0) return
      commits++
      {
        log.push({ t: Math.round(performance.now() - t0), event: 'commit', n: commits, rs: document.readyState })
        window['__tree' + commits] = out.join('\\n')
      }
    },
    onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, checkDCE() {},
  }
})()`

test('umgestellte Seiten laden ohne Laufzeitfehler', async ({ page, request }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(`${page.url()}: ${err.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error' || /hydrat/i.test(m.text())) console.log(`[console] ${page.url()}: ${m.text().slice(0, 6000)}`)
  })
  await page.addInitScript(DIAG)
  const docs = new Map<string, string>()
  page.on('response', async (res) => {
    if (res.request().resourceType() !== 'document') return
    try {
      docs.set(new URL(res.url()).pathname, await res.text())
    } catch {
      /* ignore */
    }
  })

  // Detailseiten mit echten Daten
  const vac = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/vacations', {
    titel: unique('Querytest'),
    startdatum: '2027-09-01',
    enddatum: '2027-09-05',
  })
  const pages = [...PAGES, `/urlaube/${vac.data.id}`]

  for (let round = 0; round < 8; round++) {
    for (const url of pages) {
      const before = errors.length
      await gotoHydrated(page, url)
      await expect(page.getByRole('status', { name: /geladen/i })).toHaveCount(0, { timeout: 60_000 })
      await expect(page.getByText(/Application error|Unhandled Runtime Error/i)).toHaveCount(0)
      if (round === 0 && (url === '/einstellungen/kategorien' || url === '/urlaube') && errors.length === before) {
        const ok = await page.evaluate(() => (window as unknown as { __tree1?: string }).__tree1 ?? null)
        console.log(`[diag-ok] ${url}: tree1=\n${ok}`)
      }
      if (errors.length > before) {
        const diag = await page.evaluate(() => ({
          log: (window as unknown as { __diag: unknown[] }).__diag,
          dclHtml: (window as unknown as { __dclHtml?: string }).__dclHtml ?? null,
          tree1: (window as unknown as { __tree1?: string }).__tree1 ?? null,
          tree2: (window as unknown as { __tree2?: string }).__tree2 ?? null,
          recov: (window as unknown as { __recov?: string[] }).__recov ?? null,
        }))
        console.log(`[diag] ${url}: recov=${JSON.stringify(diag.recov)}`)
        console.log(`[diag] ${url}: tree1=\n${diag.tree1}`)
        console.log(`[diag] ${url}: tree2=\n${diag.tree2}`)
        const served = docs.get(new URL(page.url()).pathname) ?? null
        // Parser-Einfügungen ausblenden: nur Einträge nach DOMContentLoaded oder Attribut-/Textänderungen
        const dclIdx = diag.log.findIndex((l) => (l as { event?: string }).event === 'DOMContentLoaded')
        const interesting = diag.log.filter(
          (l, i) => i >= dclIdx - 5 || (l as { type?: string }).type !== 'childList'
        )
        console.log(`[diag] ${url}: ${JSON.stringify(interesting, null, 0).slice(0, 20000)}`)
        console.log(`[diag] ${url}: served html length ${served?.length} dcl length ${diag.dclHtml?.length}`)
        if (served && diag.dclHtml) {
          const body = (s: string) => s.slice(s.indexOf('<body'), s.indexOf('</body>'))
          const strip = (s: string) => body(s).replace(/<script[\s\S]*?<\/script>/g, '')
          const a = strip(served)
          const b = strip(diag.dclHtml)
          let i = 0
          while (i < a.length && a[i] === b[i]) i++
          console.log(`[diag] ${url}: body differs at ${i}: served=${JSON.stringify(a.slice(Math.max(0, i - 200), i + 300))} dcl=${JSON.stringify(b.slice(Math.max(0, i - 200), i + 300))}`)
          const head = (s: string) => s.slice(s.indexOf('<head'), s.indexOf('</head>'))
          console.log(`[diag] ${url}: head served=${JSON.stringify(head(served).replace(/<script[\s\S]*?<\/script>/g, '<S/>').slice(0, 4000))}`)
          console.log(`[diag] ${url}: head dcl=${JSON.stringify(head(diag.dclHtml).replace(/<script[\s\S]*?<\/script>/g, '<S/>').slice(0, 4000))}`)
        }
      }
    }
  }
  expect(errors).toEqual([])
})
