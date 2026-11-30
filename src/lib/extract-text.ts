'use client'

// Turns an uploaded study file into plain text in the browser, so only text is stored.
// PDF (text-based, not scanned images), Word .docx, and plain text / Markdown / CSV.

export const SUPPORTED_MATERIAL_TYPES = '.pdf,.docx,.txt,.md,.csv'
const MAX_CHARS = 400_000

export async function extractText(file: File, onProgress?: (message: string) => void): Promise<string> {
  const name = file.name.toLowerCase()

  if (name.endsWith('.pdf') || file.type === 'application/pdf') {
    const pdfjs = await import('pdfjs-dist')
    // Served from /public (pdfjs-dist 4.10.38). Keep it in step with the installed version.
    pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise
    const pages: string[] = []
    for (let i = 1; i <= pdf.numPages; i++) {
      onProgress?.(`Reading page ${i} of ${pdf.numPages}…`)
      const page = await pdf.getPage(i)
      const content = await page.getTextContent()
      // Rebuild lines from text items using their vertical position.
      let lastY: number | null = null
      let line = ''
      const lines: string[] = []
      for (const item of content.items as Array<{ str: string; transform: number[]; hasEOL?: boolean }>) {
        const y = item.transform?.[5]
        if (lastY !== null && y !== undefined && Math.abs(y - lastY) > 2) {
          lines.push(line.trim())
          line = ''
        }
        line += item.str + (item.hasEOL ? '\n' : ' ')
        lastY = y ?? lastY
      }
      if (line.trim()) lines.push(line.trim())
      pages.push(lines.filter(Boolean).join('\n'))
    }
    const text = pages.join('\n\n').replace(/[ \t]+/g, ' ').trim()
    if (text.length < 50) throw new Error('This PDF has almost no text. It may be scanned pictures; paste the text instead.')
    return text.slice(0, MAX_CHARS)
  }

  if (name.endsWith('.docx')) {
    onProgress?.('Reading Word document…')
    // @ts-expect-error: the browser build ships without type declarations
    const mammoth = (await import('mammoth/mammoth.browser')).default
    const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })
    return String(result.value || '').trim().slice(0, MAX_CHARS)
  }

  if (/\.(txt|md|csv)$/.test(name) || file.type.startsWith('text/')) {
    return (await file.text()).trim().slice(0, MAX_CHARS)
  }

  throw new Error('Use a PDF, Word (.docx) or text file. For slides, save them as PDF first.')
}
