'use client'

import { Fragment, useState, type ReactNode } from 'react'
import { AlertTriangle, Check, Copy, Info } from 'lucide-react'

/**
 * A small, safe formatter for help articles (no HTML is ever injected). Supports:
 *   ## Heading / ### Subheading
 *   - bullet, 1. numbered step
 *   ```code block```  and `inline code`
 *   **bold**, [link text](https://…)
 *   > Note: callout   and   ! Warning: callout
 */
/** Bold text that matches another article's title becomes a link to it. */
interface LinkContext {
  links?: Record<string, string>
  onOpen?: (id: string) => void
  /** Attached pictures by lower-case file name → viewable URL (undefined while loading). */
  images?: Record<string, string | undefined>
  onZoom?: (image: { url: string; caption: string }) => void
}

const IMAGE_LINE = /^!\[([^\]]*)\]\(([^)]+)\)$/

export function HelpMarkdown({ text, links, onOpen, images, onZoom }: { text: string } & LinkContext) {
  const ctx: LinkContext = { links, onOpen, images, onZoom }
  const inline = (value: string) => renderInline(value, ctx)
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let index = 0

  while (index < lines.length) {
    const line = lines[index]
    const trimmed = line.trim()

    if (!trimmed) {
      index += 1
      continue
    }

    // ![Caption](picture-name.png) shows an attached picture inside the article.
    const image = trimmed.match(IMAGE_LINE)
    if (image) {
      const caption = image[1].trim()
      const key = image[2].trim().toLowerCase()
      if (images && key in images) {
        const url = images[key]
        blocks.push(
          <figure key={blocks.length} className="overflow-hidden rounded-xl border border-border bg-surface-hover/30">
            {url ? (
              <button type="button" onClick={() => onZoom?.({ url, caption })} className="block w-full cursor-zoom-in" aria-label={caption ? `Enlarge picture: ${caption}` : 'Enlarge picture'}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt={caption} loading="lazy" className="mx-auto max-h-[480px] w-auto max-w-full object-contain" />
              </button>
            ) : (
              <div className="h-48 animate-pulse bg-surface-hover" aria-hidden="true" />
            )}
            {caption && <figcaption className="border-t border-border px-3 py-2 text-xs text-text-secondary">{caption}</figcaption>}
          </figure>
        )
      }
      index += 1
      continue
    }

    if (trimmed.startsWith('```')) {
      const code: string[] = []
      index += 1
      while (index < lines.length && !lines[index].trim().startsWith('```')) {
        code.push(lines[index])
        index += 1
      }
      index += 1
      blocks.push(<CodeBlock key={blocks.length} code={code.join('\n')} />)
      continue
    }

    if (trimmed.startsWith('### ')) {
      blocks.push(<h4 key={blocks.length} className="pt-1 text-sm font-bold text-text-primary">{inline(trimmed.slice(4))}</h4>)
      index += 1
      continue
    }
    if (trimmed.startsWith('## ')) {
      blocks.push(<h3 key={blocks.length} className="pt-2 text-base font-black text-text-primary">{inline(trimmed.slice(3))}</h3>)
      index += 1
      continue
    }

    if (trimmed.startsWith('> ') || trimmed.startsWith('! ')) {
      const warning = trimmed.startsWith('! ')
      const parts: string[] = []
      while (index < lines.length && (lines[index].trim().startsWith(warning ? '! ' : '> '))) {
        parts.push(lines[index].trim().slice(2))
        index += 1
      }
      const Icon = warning ? AlertTriangle : Info
      blocks.push(
        <div key={blocks.length} className={warning ? 'flex gap-2.5 rounded-xl border border-warning/35 bg-warning-light/70 px-3.5 py-3' : 'flex gap-2.5 rounded-xl border border-primary/25 bg-primary-light/60 px-3.5 py-3'}>
          <Icon className={warning ? 'mt-0.5 h-4 w-4 shrink-0 text-warning' : 'mt-0.5 h-4 w-4 shrink-0 text-primary'} aria-hidden="true" />
          <p className="text-sm leading-relaxed text-text-primary">{inline(parts.join(' '))}</p>
        </div>
      )
      continue
    }

    if (/^[-*] /.test(trimmed)) {
      const items: string[] = []
      while (index < lines.length && /^[-*] /.test(lines[index].trim())) {
        items.push(lines[index].trim().slice(2))
        index += 1
      }
      blocks.push(
        <ul key={blocks.length} className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-text-secondary marker:text-primary">
          {items.map((item, itemIndex) => <li key={itemIndex}>{inline(item)}</li>)}
        </ul>
      )
      continue
    }

    if (/^\d+[.)] /.test(trimmed)) {
      const items: string[] = []
      // Keep numbering going when a list is split by a command block (e.g. 1., code, 2.).
      const start = Number(trimmed.match(/^(\d+)/)?.[1] || 1)
      while (index < lines.length && /^\d+[.)] /.test(lines[index].trim())) {
        items.push(lines[index].trim().replace(/^\d+[.)] /, ''))
        index += 1
      }
      blocks.push(
        <ol key={blocks.length} start={start} className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-text-secondary marker:font-bold marker:text-primary">
          {items.map((item, itemIndex) => <li key={itemIndex}>{inline(item)}</li>)}
        </ol>
      )
      continue
    }

    const paragraph: string[] = []
    while (index < lines.length && lines[index].trim() && !/^(#{2,3} |```|> |! |[-*] |\d+[.)] |!\[)/.test(lines[index].trim())) {
      paragraph.push(lines[index].trim())
      index += 1
    }
    blocks.push(<p key={blocks.length} className="text-sm leading-relaxed text-text-secondary">{inline(paragraph.join(' '))}</p>)
  }

  return <div className="space-y-3">{blocks}</div>
}

function renderInline(text: string, ctx: LinkContext): ReactNode {
  const parts: ReactNode[] = []
  const pattern = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\[[^\]]+\]\((https?:\/\/[^)\s]+)\))/g
  let last = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text))) {
    if (match.index > last) parts.push(text.slice(last, match.index))
    const token = match[0]
    if (match[1]) {
      parts.push(<code key={parts.length} className="rounded-md bg-surface-hover px-1.5 py-0.5 font-mono text-[0.85em] text-text-primary">{token.slice(1, -1)}</code>)
    } else if (match[2]) {
      const label = token.slice(2, -2)
      const target = ctx.links?.[label.toLowerCase()]
      parts.push(
        target && ctx.onOpen ? (
          <button
            key={parts.length}
            type="button"
            onClick={() => ctx.onOpen?.(target)}
            className="font-semibold text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary"
          >
            {label}
          </button>
        ) : (
          <strong key={parts.length} className="font-semibold text-text-primary">{label}</strong>
        )
      )
    } else if (match[3]) {
      const label = token.slice(1, token.indexOf(']'))
      parts.push(
        <a key={parts.length} href={match[4]} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline-offset-2 hover:underline">
          {label}
        </a>
      )
    }
    last = match.index + token.length
  }
  if (last < text.length) parts.push(text.slice(last))
  return parts.map((part, partIndex) => <Fragment key={partIndex}>{part}</Fragment>)
}

/** A command block with a Copy button, so students can paste commands into eNSP. */
function CodeBlock({ code }: { code: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-xl border border-border bg-background/80 py-3 pl-4 pr-20 font-mono text-xs leading-relaxed text-text-primary">
        <code>{code}</code>
      </pre>
      <button
        type="button"
        onClick={copy}
        className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2 py-1 text-[11px] font-semibold text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        aria-label={copied ? 'Copied' : 'Copy commands'}
      >
        {copied ? <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  )
}
