'use client'

import { Fragment, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import {
  ChevronRight,
  Info,
  Lightbulb,
  MessageSquareWarning,
  OctagonAlert,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Schlanke Markdown-Darstellung für GitHub-Release-Notizen – ohne Extra-Dependency.
 *
 * Blöcke: Überschriften (ATX 1–6 + Setext), Absätze mit harten Umbrüchen, (verschachtelte)
 * Listen inkl. Task-Listen, Code-Blöcke (``` / ~~~), Zitate inkl. GitHub-Alerts
 * (> [!NOTE] …), Tabellen, Trennlinien, `<details>`/`<summary>` (auch verschachtelt).
 *
 * Inline: Links, Autolinks/nackte URLs (GitHub-PR/Issue/Compare-Links verkürzt), @Mentions,
 * Fett, Kursiv, Durchgestrichen, Code, Escapes, Emoji-Shortcodes sowie gängiges Inline-HTML
 * (`<br>`, `<b>`, `<i>`, `<kbd>`, `<sub>`, `<sup>`, `<a href>` …). HTML-Kommentare werden entfernt.
 * Es wird nie rohes HTML gerendert – alles läuft über React-Elemente.
 */

// ---------------------------------------------------------------------------
// Inline
// ---------------------------------------------------------------------------

const EMOJI: Record<string, string> = {
  tada: '🎉',
  rocket: '🚀',
  sparkles: '✨',
  bug: '🐛',
  fire: '🔥',
  zap: '⚡',
  boom: '💥',
  art: '🎨',
  memo: '📝',
  pencil: '📝',
  pencil2: '✏️',
  wrench: '🔧',
  hammer: '🔨',
  gear: '⚙️',
  lock: '🔒',
  key: '🔑',
  package: '📦',
  recycle: '♻️',
  warning: '⚠️',
  bulb: '💡',
  white_check_mark: '✅',
  heavy_check_mark: '✔️',
  check: '✔️',
  x: '❌',
  arrow_up: '⬆️',
  arrow_down: '⬇️',
  arrow_right: '➡️',
  new: '🆕',
  construction: '🚧',
  lipstick: '💄',
  iphone: '📱',
  globe_with_meridians: '🌐',
  camping: '🏕️',
  tent: '⛺',
  sunny: '☀️',
  calendar: '📅',
  mag: '🔍',
  chart_with_upwards_trend: '📈',
  broom: '🧹',
  wastebasket: '🗑️',
  heart: '❤️',
  thumbsup: '👍',
  '+1': '👍',
  star: '⭐',
  information_source: 'ℹ️',
  ambulance: '🚑',
  adhesive_bandage: '🩹',
  truck: '🚚',
  card_file_box: '🗃️',
  speech_balloon: '💬',
  bell: '🔔',
  eyes: '👀',
  test_tube: '🧪',
  rotating_light: '🚨',
}

const INLINE_SOURCE = [
  // Escape: \* \_ \` …
  String.raw`\\(?<esc>[\\\x60*_{}\[\]()#+\-.!~|<>:@])`,
  // Code-Span mit beliebig vielen Backticks
  String.raw`(?<tick>\x60+)(?<code>[\s\S]*?[^\x60])\k<tick>(?!\x60)`,
  // Bild
  String.raw`!\[(?<imgAlt>[^\]]*)\]\((?<imgSrc>(?:[^()\s]|\([^()\s]*\))+)(?:\s+"[^"]*")?\)`,
  // Link (Label und URL dürfen je eine Klammerebene enthalten, z. B. Badge-Bilder)
  String.raw`\[(?<linkText>(?:[^\[\]]|\[[^\[\]]*\])*)\]\((?<linkHref>(?:[^()\s]|\([^()\s]*\))+)(?:\s+"[^"]*")?\)`,
  // HTML-Link
  String.raw`<a\s[^>]*?href="(?<aHref>[^"]+)"[^>]*>(?<aBody>[\s\S]*?)<\/a>`,
  // HTML-Bild
  String.raw`(?<imgTag><img\b[^>]*>)`,
  // Autolink <https://…>
  String.raw`<(?<auto>(?:https?:\/\/|mailto:)[^>\s]+)>`,
  // Nackte URL (Satzzeichen am Ende gehören nicht dazu)
  String.raw`(?<![\w\/("'=])(?<url>https?:\/\/[^\s<>]*[^\s<>.,:;!?"'*_~)\]])`,
  // @Mention (GitHub-Benutzername)
  String.raw`(?<![\w@\/.\x60])@(?<mention>[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38})(?![\w\-\/])`,
  // Fett
  String.raw`\*\*(?<strong>(?=\S)[\s\S]*?\S)\*\*`,
  String.raw`(?<!\w)__(?<strong2>(?=\S)[\s\S]*?\S)__(?!\w)`,
  // Durchgestrichen
  String.raw`~~(?<del>(?=\S)[\s\S]*?\S)~~`,
  // Kursiv (darf Fett enthalten)
  String.raw`\*(?<em>(?=[^\s*])(?:\*\*[\s\S]*?\*\*|[^*])*?[^\s*])\*`,
  String.raw`(?<!\w)_(?<em2>(?=\S)[^_]*?\S)_(?!\w)`,
  // Einfaches Inline-HTML-Paar
  String.raw`<(?<tag>b|strong|i|em|s|del|strike|u|ins|kbd|sub|sup|code|mark|small)>(?<tagBody>[\s\S]*?)<\/\k<tag>>`,
  // Zeilenumbrüche
  String.raw`(?<br><br\s*\/?>)`,
  String.raw`(?<hard>(?: {2,}|\\)\n)`,
  String.raw`(?<soft>\n)`,
  // Emoji-Shortcode
  String.raw`:(?<emoji>[a-z0-9_+\-]+):`,
].join('|')

/** Nur unbedenkliche Ziele verlinken (kein `javascript:` o. Ä.). */
function safeHref(href: string): string | null {
  const h = href.trim()
  if (/^(https?:|mailto:)/i.test(h)) return h
  if (h.startsWith('#') || (h.startsWith('/') && !h.startsWith('//'))) return h
  return null
}

/** Verkürzt GitHub-Links wie GitHub selbst (z. B. Pull-Request → „#12“). */
function displayUrl(url: string): string {
  const gh = /^https:\/\/github\.com\/[^/]+\/[^/]+\/(?:pull|issues)\/(\d+)\/?(?:[?#].*)?$/i.exec(url)
  if (gh) return `#${gh[1]}`
  const compare = /^https:\/\/github\.com\/[^/]+\/[^/]+\/compare\/([^?#]+)$/i.exec(url)
  if (compare) {
    try {
      return decodeURIComponent(compare[1]!)
    } catch {
      return compare[1]!
    }
  }
  const commit = /^https:\/\/github\.com\/[^/]+\/[^/]+\/commit\/([0-9a-f]{7,40})\/?$/i.exec(url)
  if (commit) return commit[1]!.slice(0, 7)
  return url
}

function htmlAttr(tag: string, name: string): string | null {
  const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag)
  return m ? (m[2] ?? m[3] ?? null) : null
}

const LINK_CLASS = 'text-primary underline underline-offset-2 break-words'

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  const external = /^(https?:|mailto:)/i.test(href)
  return (
    <a
      href={href}
      className={LINK_CLASS}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      {children}
    </a>
  )
}

function ImagePlaceholder({
  alt,
  src,
  inLink,
}: {
  alt: string
  src: string | null
  inLink: boolean
}) {
  const label = `[Bild${alt ? `: ${alt}` : ''}]`
  // Innerhalb eines Links kein weiteres <a> (ungültiges HTML)
  const href = src && !inLink ? safeHref(src) : null
  if (!href) return <span className="text-muted-foreground">{label}</span>
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-muted-foreground underline underline-offset-2"
    >
      {label}
    </a>
  )
}

/** `inLink`: wir sind bereits in einem Link-Label – dann keine verschachtelten Links erzeugen. */
function renderInline(text: string, keyPrefix: string, inLink = false): ReactNode[] {
  const nodes: ReactNode[] = []
  const pattern = new RegExp(INLINE_SOURCE, 'gi')
  let last = 0
  let i = 0
  const key = () => `${keyPrefix}-${i++}`
  const pushText = (s: string) => {
    if (s) nodes.push(<Fragment key={key()}>{s}</Fragment>)
  }

  let match: RegExpExecArray | null
  while ((match = pattern.exec(text)) !== null) {
    pushText(text.slice(last, match.index))
    last = match.index + match[0].length
    const g = match.groups ?? {}
    const k = key()

    if (g.esc != null) {
      pushText(g.esc)
    } else if (g.code != null) {
      // GFM: je ein umschließendes Leerzeichen entfernen
      const code = /^ [\s\S]* $/.test(g.code) && g.code.trim() ? g.code.slice(1, -1) : g.code
      nodes.push(
        <code key={k} className="rounded bg-muted px-1 py-0.5 text-[0.85em] font-mono">
          {code}
        </code>
      )
    } else if (g.imgSrc != null) {
      nodes.push(<ImagePlaceholder key={k} alt={g.imgAlt ?? ''} src={g.imgSrc} inLink={inLink} />)
    } else if (g.linkHref != null) {
      const href = inLink ? null : safeHref(g.linkHref)
      const label = renderInline(g.linkText ?? '', k, true)
      nodes.push(
        href ? (
          <ExternalLink key={k} href={href}>
            {label}
          </ExternalLink>
        ) : (
          <Fragment key={k}>{label}</Fragment>
        )
      )
    } else if (g.aHref != null) {
      const href = inLink ? null : safeHref(g.aHref)
      const label = renderInline(g.aBody ?? '', k, true)
      nodes.push(
        href ? (
          <ExternalLink key={k} href={href}>
            {label}
          </ExternalLink>
        ) : (
          <Fragment key={k}>{label}</Fragment>
        )
      )
    } else if (g.imgTag != null) {
      nodes.push(
        <ImagePlaceholder
          key={k}
          alt={htmlAttr(g.imgTag, 'alt') ?? ''}
          src={htmlAttr(g.imgTag, 'src')}
          inLink={inLink}
        />
      )
    } else if (g.auto != null || g.url != null) {
      const url = (g.auto ?? g.url)!
      if (inLink) {
        pushText(url)
        continue
      }
      nodes.push(
        <ExternalLink key={k} href={url}>
          {url.startsWith('mailto:') ? url.slice(7) : displayUrl(url)}
        </ExternalLink>
      )
    } else if (g.mention != null) {
      if (inLink) {
        pushText(match[0])
        continue
      }
      nodes.push(
        <ExternalLink key={k} href={`https://github.com/${g.mention}`}>
          {`@${g.mention}`}
        </ExternalLink>
      )
    } else if (g.strong != null || g.strong2 != null) {
      nodes.push(<strong key={k}>{renderInline((g.strong ?? g.strong2)!, k, inLink)}</strong>)
    } else if (g.del != null) {
      nodes.push(<del key={k}>{renderInline(g.del, k, inLink)}</del>)
    } else if (g.em != null || g.em2 != null) {
      nodes.push(<em key={k}>{renderInline((g.em ?? g.em2)!, k, inLink)}</em>)
    } else if (g.tag != null) {
      nodes.push(renderHtmlTag(g.tag.toLowerCase(), g.tagBody ?? '', k, inLink))
    } else if (g.br != null || g.hard != null) {
      nodes.push(<br key={k} />)
    } else if (g.soft != null) {
      pushText(' ')
    } else if (g.emoji != null) {
      pushText(EMOJI[g.emoji.toLowerCase()] ?? match[0])
    }
  }
  pushText(text.slice(last))
  return nodes
}

function renderHtmlTag(tag: string, body: string, key: string, inLink: boolean): ReactNode {
  const children = renderInline(body, key, inLink)
  switch (tag) {
    case 'b':
    case 'strong':
      return <strong key={key}>{children}</strong>
    case 'i':
    case 'em':
      return <em key={key}>{children}</em>
    case 's':
    case 'del':
    case 'strike':
      return <del key={key}>{children}</del>
    case 'u':
    case 'ins':
      return (
        <ins key={key} className="underline underline-offset-2">
          {children}
        </ins>
      )
    case 'kbd':
      return (
        <kbd
          key={key}
          className="rounded border border-border bg-muted px-1 py-0.5 text-[0.8em] font-mono shadow-sm"
        >
          {body}
        </kbd>
      )
    case 'code':
      return (
        <code key={key} className="rounded bg-muted px-1 py-0.5 text-[0.85em] font-mono">
          {body}
        </code>
      )
    case 'sub':
      return <sub key={key}>{children}</sub>
    case 'sup':
      return <sup key={key}>{children}</sup>
    case 'mark':
      return (
        <mark key={key} className="rounded bg-amber-200/70 px-0.5 text-foreground dark:bg-amber-500/30">
          {children}
        </mark>
      )
    case 'small':
      return (
        <small key={key} className="text-xs">
          {children}
        </small>
      )
    default:
      return <Fragment key={key}>{children}</Fragment>
  }
}

// ---------------------------------------------------------------------------
// Blöcke
// ---------------------------------------------------------------------------

type Align = 'left' | 'center' | 'right' | null
type AlertKind = 'note' | 'tip' | 'important' | 'warning' | 'caution'

type ListItem = { checked: boolean | null; children: Block[] }

type Block =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; ordered: boolean; start: number; loose: boolean; items: ListItem[] }
  | { type: 'code'; text: string }
  | { type: 'hr' }
  | { type: 'quote'; alert: AlertKind | null; children: Block[] }
  | { type: 'table'; header: string[]; align: Align[]; rows: string[][] }
  | { type: 'details'; summary: string; open: boolean; children: Block[] }

const HR_RE = /^(?:(?:-[ ]*){3,}|(?:\*[ ]*){3,}|(?:_[ ]*){3,})$/
const LIST_RE = /^( *)([-*+]|\d{1,9}[.)])( +)(.*)$/
const FENCE_RE = /^(`{3,}|~{3,})/
const ATX_RE = /^(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/
const TABLE_DELIM_RE = /^\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?$/
const PURE_TAG_LINE_RE = /^(?:<\/?(?:details|summary|div|p|center|span)\b[^>]*>\s*)+$/i

const indentOf = (line: string) => line.length - line.trimStart().length
const isBlank = (line: string | undefined) => !line || line.trim() === ''

function startsBlock(trimmed: string): boolean {
  return (
    /^#{1,6}(?:\s|$)/.test(trimmed) ||
    FENCE_RE.test(trimmed) ||
    HR_RE.test(trimmed) ||
    /^(?:[-*+]|\d{1,9}[.)]) +\S/.test(trimmed) ||
    trimmed.startsWith('>') ||
    /^<\/?(?:details|summary)\b/i.test(trimmed)
  )
}

function splitRow(line: string): string[] {
  let t = line.trim()
  if (t.startsWith('|')) t = t.slice(1)
  if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1)
  return t.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'))
}

function isTableStart(lines: string[], i: number): boolean {
  const head = lines[i]
  const delim = lines[i + 1]
  if (!head || !delim || !head.includes('|')) return false
  const d = delim.trim()
  return d.includes('-') && TABLE_DELIM_RE.test(d) && splitRow(d).length === splitRow(head).length
}

function dedent(lines: string[]): string[] {
  const indents = lines.filter((l) => !isBlank(l)).map(indentOf)
  const min = indents.length ? Math.min(...indents) : 0
  return min ? lines.map((l) => l.slice(Math.min(min, indentOf(l)))) : lines
}

function countMatches(text: string, re: RegExp): number {
  return text.match(re)?.length ?? 0
}

function parseDetails(lines: string[], start: number): { blocks: Block[]; next: number } {
  let depth = 0
  let j = start
  const collected: string[] = []
  while (j < lines.length) {
    const l = lines[j] ?? ''
    depth += countMatches(l, /<details\b/gi) - countMatches(l, /<\/details\s*>/gi)
    collected.push(l)
    j++
    if (depth <= 0) break
  }

  const raw = collected.join('\n')
  const openTag = /<details\b([^>]*)>/i.exec(raw)
  let body = openTag ? raw.slice(openTag.index + openTag[0].length) : raw
  let after = ''
  const closeIdx = body.search(/<\/details\s*>(?![\s\S]*<\/details\s*>)/i)
  if (closeIdx >= 0) {
    after = body.slice(closeIdx).replace(/^<\/details\s*>/i, '')
    body = body.slice(0, closeIdx)
  }

  /* Leer = Standardtitel „Details“ (übersetzt in `DetailsBlock`) */
  let summary = ''
  const sum = /<summary\b[^>]*>([\s\S]*?)<\/summary\s*>/i.exec(body)
  if (sum) {
    summary = sum[1]!.replace(/\s+/g, ' ').trim() || summary
    body = body.slice(0, sum.index) + body.slice(sum.index + sum[0].length)
  }

  const blocks: Block[] = [
    {
      type: 'details',
      summary,
      open: /\bopen\b/i.test(openTag?.[1] ?? ''),
      children: parseBlocks(dedent(body.split('\n'))),
    },
  ]
  if (after.trim()) blocks.push(...parseBlocks(after.split('\n')))
  return { blocks, next: j }
}

function parseList(lines: string[], start: number): { block: Block; next: number } {
  const first = LIST_RE.exec(lines[start] ?? '')!
  const baseIndent = first[1]!.length
  const ordered = /\d/.test(first[2]!)
  const items: ListItem[] = []
  let loose = false
  let i = start

  const sibling = (line: string | undefined) => {
    const m = line != null ? LIST_RE.exec(line) : null
    return !!m && m[1]!.length === baseIndent && /\d/.test(m[2]!) === ordered && !HR_RE.test(line!.trim())
  }

  while (i < lines.length && sibling(lines[i])) {
    const m = LIST_RE.exec(lines[i]!)!
    const contentIndent = baseIndent + m[2]!.length + 1
    const itemLines: string[] = [m[4]!]
    i++

    while (i < lines.length) {
      const l = lines[i]!
      if (isBlank(l)) {
        let k = i
        while (k < lines.length && isBlank(lines[k])) k++
        if (k < lines.length && indentOf(lines[k]!) > baseIndent) {
          for (; i < k; i++) itemLines.push('')
          continue
        }
        break
      }
      const ind = indentOf(l)
      if (ind > baseIndent) {
        itemLines.push(l.slice(Math.min(ind, contentIndent)))
        i++
        continue
      }
      // Lazy continuation: Fortsetzung des Absatzes ohne Einrückung
      const prev = itemLines[itemLines.length - 1]
      if (!isBlank(prev) && !startsBlock(l.trim()) && !sibling(l)) {
        itemLines.push(l.trim())
        i++
        continue
      }
      break
    }

    let checked: boolean | null = null
    const task = /^\[([ xX])\](?:\s+|$)/.exec(itemLines[0] ?? '')
    if (task) {
      checked = task[1] !== ' '
      itemLines[0] = (itemLines[0] ?? '').slice(task[0].length)
    }
    if (itemLines.some((l, idx) => idx > 0 && isBlank(l) && !isBlank(itemLines[idx + 1]))) {
      loose = true
    }
    items.push({ checked, children: parseBlocks(itemLines) })

    // Leerzeilen zwischen Geschwister-Einträgen → lockere Liste
    let k = i
    while (k < lines.length && isBlank(lines[k])) k++
    if (k > i && sibling(lines[k])) {
      loose = true
      i = k
    }
  }

  return {
    block: {
      type: 'list',
      ordered,
      start: ordered ? Number.parseInt(first[2]!, 10) || 1 : 1,
      loose,
      items,
    },
    next: i,
  }
}

function parseBlocks(lines: string[]): Block[] {
  const blocks: Block[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i] ?? ''
    const trimmed = line.trim()

    if (!trimmed) {
      i++
      continue
    }

    if (/^<details\b/i.test(trimmed)) {
      const res = parseDetails(lines, i)
      blocks.push(...res.blocks)
      i = res.next
      continue
    }

    if (/^<summary\b/i.test(trimmed) && /<\/summary\s*>/i.test(trimmed)) {
      // <summary> ohne <details>: als fetten Absatz zeigen
      const text = trimmed.replace(/<\/?summary\b[^>]*>/gi, '').trim()
      if (text) blocks.push({ type: 'paragraph', text: `**${text}**` })
      i++
      continue
    }

    if (PURE_TAG_LINE_RE.test(trimmed)) {
      i++
      continue
    }

    const fence = FENCE_RE.exec(trimmed)
    if (fence) {
      const marker = fence[1]!
      const closing = new RegExp(`^${marker[0]}{${marker.length},}\\s*$`)
      const fenceIndent = indentOf(line)
      i++
      const codeLines: string[] = []
      while (i < lines.length && !closing.test((lines[i] ?? '').trim())) {
        const l = lines[i] ?? ''
        codeLines.push(l.slice(Math.min(fenceIndent, indentOf(l))))
        i++
      }
      if (i < lines.length) i++ // schließender Zaun
      blocks.push({ type: 'code', text: codeLines.join('\n') })
      continue
    }

    const atx = ATX_RE.exec(trimmed)
    if (atx) {
      blocks.push({
        type: 'heading',
        level: atx[1]!.length as 1 | 2 | 3 | 4 | 5 | 6,
        text: (atx[2] ?? '').trim(),
      })
      i++
      continue
    }

    if (HR_RE.test(trimmed)) {
      blocks.push({ type: 'hr' })
      i++
      continue
    }

    if (isTableStart(lines, i)) {
      const header = splitRow(line)
      const align: Align[] = splitRow(lines[i + 1]!).map((c) => {
        const l = c.startsWith(':')
        const r = c.endsWith(':')
        return l && r ? 'center' : r ? 'right' : l ? 'left' : null
      })
      i += 2
      const rows: string[][] = []
      while (i < lines.length && !isBlank(lines[i]) && lines[i]!.includes('|')) {
        const cells = splitRow(lines[i]!)
        rows.push(header.map((_, c) => cells[c] ?? ''))
        i++
      }
      blocks.push({ type: 'table', header, align, rows })
      continue
    }

    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = []
      while (i < lines.length) {
        const l = lines[i] ?? ''
        const t = l.trim()
        if (t.startsWith('>')) {
          quoteLines.push(t.replace(/^> ?/, ''))
        } else if (
          t &&
          !startsBlock(t) &&
          !isBlank(quoteLines[quoteLines.length - 1]) &&
          quoteLines.length > 0
        ) {
          quoteLines.push(t) // Lazy continuation
        } else {
          break
        }
        i++
      }
      let alert: AlertKind | null = null
      const alertMatch = /^\[!(note|tip|important|warning|caution)\]\s*$/i.exec(
        (quoteLines[0] ?? '').trim()
      )
      if (alertMatch) {
        alert = alertMatch[1]!.toLowerCase() as AlertKind
        quoteLines.shift()
      }
      blocks.push({ type: 'quote', alert, children: parseBlocks(quoteLines) })
      continue
    }

    if (LIST_RE.test(line)) {
      const res = parseList(lines, i)
      blocks.push(res.block)
      i = res.next
      continue
    }

    // Absatz (inkl. Setext-Überschrift)
    const para: string[] = [line.trimStart()]
    i++
    let setext: 1 | 2 | null = null
    while (i < lines.length) {
      const l = lines[i] ?? ''
      const t = l.trim()
      if (!t) break
      if (/^=+$/.test(t)) {
        setext = 1
        i++
        break
      }
      if (/^-+$/.test(t)) {
        setext = 2
        i++
        break
      }
      if (startsBlock(t) || isTableStart(lines, i) || PURE_TAG_LINE_RE.test(t)) break
      para.push(l.trimStart())
      i++
    }
    const text = para.join('\n').trimEnd()
    blocks.push(setext ? { type: 'heading', level: setext, text } : { type: 'paragraph', text })
  }

  return blocks
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

const ALERTS: Record<
  AlertKind,
  { icon: LucideIcon; box: string; title: string }
> = {
  note: {
    icon: Info,
    box: 'border-sky-500/60 bg-sky-500/5',
    title: 'text-sky-700 dark:text-sky-300',
  },
  tip: {
    icon: Lightbulb,
    box: 'border-primary/60 bg-primary/5',
    title: 'text-primary',
  },
  important: {
    icon: MessageSquareWarning,
    box: 'border-violet-500/60 bg-violet-500/5',
    title: 'text-violet-700 dark:text-violet-300',
  },
  warning: {
    icon: TriangleAlert,
    box: 'border-amber-500/70 bg-amber-500/5',
    title: 'text-amber-800 dark:text-amber-200',
  },
  caution: {
    icon: OctagonAlert,
    box: 'border-destructive/60 bg-destructive/5',
    title: 'text-destructive',
  },
}

const HEADING_TAGS = ['h3', 'h4', 'h5', 'h6', 'h6', 'h6'] as const

/** Übersetzter Titel eines Hinweis-Kastens (`> [!NOTE]` …). */
function AlertLabel({ kind }: { kind: AlertKind }) {
  const t = useTranslations('releaseMarkdown')
  return <>{t(`alert.${kind}`)}</>
}

/** Nur-Lese-Checkbox einer Aufgabenliste (`- [x]`). */
function TaskCheckbox({ checked }: { checked: boolean }) {
  const t = useTranslations('releaseMarkdown')
  return (
    <input
      type="checkbox"
      checked={checked}
      readOnly
      disabled
      aria-label={checked ? t('taskDone') : t('taskOpen')}
      className="mt-[0.3em] h-3.5 w-3.5 shrink-0 accent-primary"
    />
  )
}

function DetailsBlock({
  summary,
  defaultOpen,
  children,
  keyPrefix,
}: {
  summary: string
  defaultOpen: boolean
  children: Block[]
  keyPrefix: string
}) {
  const t = useTranslations('releaseMarkdown')
  const [open, setOpen] = useState(defaultOpen)
  return (
    <details
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className="rounded-md border border-border/60 bg-card/60"
    >
      <summary className="flex cursor-pointer list-none select-none items-center gap-2 rounded-md px-3 py-2 font-medium text-brand-heading hover:bg-muted [&::-webkit-details-marker]:hidden">
        <ChevronRight
          className={cn('h-4 w-4 shrink-0 transition-transform', open && 'rotate-90')}
          aria-hidden
        />
        <span className="min-w-0">
          {summary ? renderInline(summary, `${keyPrefix}-s`) : t('details')}
        </span>
      </summary>
      {children.length > 0 && (
        <div className="space-y-3 border-t border-border/60 px-3 py-3">
          {renderBlocks(children, keyPrefix)}
        </div>
      )}
    </details>
  )
}

function renderBlocks(blocks: Block[], prefix: string): ReactNode[] {
  return blocks.map((block, idx) => {
    const key = `${prefix}-${idx}`
    switch (block.type) {
      case 'heading': {
        const Tag = HEADING_TAGS[block.level - 1]!
        return (
          <Tag
            key={key}
            className={cn(
              'font-semibold text-brand-heading tracking-tight',
              block.level === 1 ? 'text-base' : 'text-sm',
              block.level >= 4 && 'text-foreground/80'
            )}
          >
            {renderInline(block.text, key)}
          </Tag>
        )
      }
      case 'paragraph':
        return (
          <p key={key} className="leading-relaxed text-foreground/90">
            {renderInline(block.text, key)}
          </p>
        )
      case 'list': {
        const ListTag = block.ordered ? 'ol' : 'ul'
        return (
          <ListTag
            key={key}
            start={block.ordered && block.start !== 1 ? block.start : undefined}
            className={cn(
              'pl-5 leading-relaxed',
              block.ordered ? 'list-decimal' : 'list-disc',
              block.loose ? 'space-y-3' : 'space-y-1.5'
            )}
          >
            {block.items.map((item, j) => {
              const itemKey = `${key}-${j}`
              const content = (
                <div className={block.loose ? 'space-y-2' : 'space-y-1.5'}>
                  {renderBlocks(item.children, itemKey)}
                </div>
              )
              if (item.checked === null) return <li key={itemKey}>{content}</li>
              return (
                <li key={itemKey} className="-ml-5 flex list-none items-start gap-2">
                  <TaskCheckbox checked={item.checked} />
                  <div className="min-w-0 flex-1">{content}</div>
                </li>
              )
            })}
          </ListTag>
        )
      }
      case 'code':
        return (
          <pre
            key={key}
            className="overflow-x-auto rounded-md border border-border/60 bg-muted/50 p-3 text-xs font-mono leading-relaxed"
          >
            <code>{block.text}</code>
          </pre>
        )
      case 'hr':
        return <hr key={key} className="border-border/60" />
      case 'quote': {
        if (block.alert) {
          const a = ALERTS[block.alert]
          const Icon = a.icon
          return (
            <div key={key} className={cn('space-y-1.5 rounded-r-md border-l-4 px-3 py-2', a.box)}>
              <p className={cn('flex items-center gap-1.5 text-sm font-semibold', a.title)}>
                <Icon className="h-4 w-4 shrink-0" aria-hidden />
                <AlertLabel kind={block.alert} />
              </p>
              {renderBlocks(block.children, key)}
            </div>
          )
        }
        return (
          <blockquote
            key={key}
            className="space-y-2 border-l-4 border-border pl-3 text-muted-foreground"
          >
            {renderBlocks(block.children, key)}
          </blockquote>
        )
      }
      case 'table':
        return (
          <div key={key} className="overflow-x-auto rounded-md border border-border/60">
            <table className="w-full border-collapse text-left text-xs sm:text-sm">
              <thead className="bg-muted/50">
                <tr>
                  {block.header.map((cell, c) => (
                    <th
                      key={c}
                      className="px-3 py-2 font-semibold"
                      style={block.align[c] ? { textAlign: block.align[c]! } : undefined}
                    >
                      {renderInline(cell, `${key}-h${c}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, r) => (
                  <tr key={r} className="border-t border-border/60">
                    {row.map((cell, c) => (
                      <td
                        key={c}
                        className="px-3 py-2 align-top"
                        style={block.align[c] ? { textAlign: block.align[c]! } : undefined}
                      >
                        {renderInline(cell, `${key}-${r}-${c}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      case 'details':
        return (
          <DetailsBlock
            key={key}
            keyPrefix={key}
            summary={block.summary}
            defaultOpen={block.open}
          >
            {block.children}
          </DetailsBlock>
        )
      default:
        return null
    }
  })
}

function normalizeSource(source: string): string[] {
  return source
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '    ')
    .replace(/<!--[\s\S]*?-->/g, '')
    .split('\n')
}

export function ReleaseMarkdown({
  content,
  className,
}: {
  content: string
  className?: string
}) {
  const blocks = parseBlocks(normalizeSource(content.trim()))
  if (blocks.length === 0) return null

  return (
    <div className={cn('space-y-3 text-sm text-foreground break-words', className)}>
      {renderBlocks(blocks, 'b')}
    </div>
  )
}
