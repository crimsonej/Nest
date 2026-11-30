// Chela's question writer, shared by the "Make questions" button and autopilot.
// Works on one part of a material (or pasted notes), saves suggestions switched off and
// marked for review, each with a supporting quote. Near-duplicates are skipped.

import type { SupabaseClient } from '@supabase/supabase-js'
import { chatComplete, extractJson, type AssistantConfig } from '@/lib/ai/server'

/**
 * Pulls question objects out of a model reply, even when the JSON is wrapped in text,
 * fenced, a bare array, or cut off part-way (complete questions before the cut are kept).
 */
export function readQuestions(reply: string): unknown[] {
  const text = reply.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^[\s\S]*<\/think>/i, '')
  try {
    const whole = extractJson(text)
    if (Array.isArray(whole?.questions) && whole.questions.length) return whole.questions
    if (Array.isArray(whole) && whole.length) return whole
  } catch { /* fall through to salvage */ }
  try {
    const start = text.indexOf('['), end = text.lastIndexOf(']')
    if (start >= 0 && end > start) {
      const arr = JSON.parse(text.slice(start, end + 1))
      if (Array.isArray(arr) && arr.some((q) => q && typeof q === 'object' && 'question' in q)) return arr
    }
  } catch { /* fall through */ }
  // Salvage: parse every balanced {...} that is itself a question (works on cut-off replies).
  const out: unknown[] = []
  const starts: number[] = []
  let inString = false
  let escaped = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inString) {
      if (escaped) escaped = false
      else if (c === '\\') escaped = true
      else if (c === '"') inString = false
      continue
    }
    if (c === '"') inString = true
    else if (c === '{') starts.push(i)
    else if (c === '}' && starts.length) {
      const begin = starts.pop()!
      const chunk = text.slice(begin, i + 1)
      if (/"question"\s*:/.test(chunk)) {
        try {
          const obj = JSON.parse(chunk)
          if (obj && typeof obj === 'object' && typeof obj.question === 'string') out.push(obj)
        } catch { /* not valid JSON on its own */ }
      }
    }
  }
  return out
}
import { OPTION_IDS, TRUE_FALSE_OPTIONS, type QuestionKind } from '@/lib/exam-prep'

export const CHUNK_CHARS = 7000

export const SYSTEM_PROMPT = `You write objective exam questions in the style of vendor certification practice exams (Huawei HCIA, Cisco CCNA).
Return only valid JSON in exactly this shape:
{"questions":[{"type":"single|multiple|true_false","topic":"<one of the given topic names>","question":"...","options":["...","..."],"answer":[0],"explanation":"...","source":"..."}]}
Rules:
- Base every question ONLY on the study material given. Do not use facts that are not in it.
- "source" is a short exact quote (one or two sentences) copied from the material that proves the answer. When no material is given, "source" is one sentence stating the standard fact that proves the answer (no quote needed); do not deliberate about this rule.
- "answer" holds zero-based indexes into "options".
- single: 4 options, exactly 1 correct.
- multiple: 4 to 6 options, 2 or 3 correct; end the question with "Select all that apply."
- true_false: options must be exactly ["True","False"].
- Plausible distractors; no "all of the above" / "none of the above"; no trick wording.
- "explanation" says briefly why the answer is right (and why a tempting option is wrong).
- "topic" must be exactly one of the topic names provided.
- If the material is a past paper that already contains questions, turn those into objective questions with the correct answers, then add new questions on the same content.
- Do not repeat any of the existing questions listed.`

export function splitIntoChunks(text: string) {
  const chunks: string[] = []
  let current = ''
  for (const paragraph of text.split(/\n{2,}/)) {
    if ((current + '\n\n' + paragraph).length > CHUNK_CHARS && current) {
      chunks.push(current)
      current = ''
    }
    if (paragraph.length > CHUNK_CHARS) {
      for (let i = 0; i < paragraph.length; i += CHUNK_CHARS) chunks.push(paragraph.slice(i, i + CHUNK_CHARS))
    } else {
      current = current ? `${current}\n\n${paragraph}` : paragraph
    }
  }
  if (current.trim()) chunks.push(current)
  return chunks.filter((c) => c.trim().length > 80)
}

function words(text: string) {
  return new Set(text.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2))
}

function similar(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return false
  let shared = 0
  a.forEach((w) => { if (b.has(w)) shared += 1 })
  return shared / (a.size + b.size - shared) >= 0.7
}

interface Clean {
  kind: QuestionKind
  prompt: string
  options: { id: string; text: string }[]
  correct: string[]
  explanation: string | null
  topicName: string
  source: string | null
}

export function cleanQuestions(raw: unknown, allowedKinds: QuestionKind[]): Clean[] {
  if (!Array.isArray(raw)) return []
  const result: Clean[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const entry = item as Record<string, unknown>
    const kind = String(entry.type || entry.kind || 'single') as QuestionKind
    if (!allowedKinds.includes(kind)) continue
    const prompt = typeof entry.question === 'string' ? entry.question.trim() : ''
    if (prompt.length < 10) continue
    const answers = (Array.isArray(entry.answer) ? entry.answer : [entry.answer])
      .map((v) => (typeof v === 'string' && /^[A-Ha-h]$/.test(v) ? v.toLowerCase().charCodeAt(0) - 97 : Number(v)))
      .filter((v) => Number.isInteger(v) && v >= 0)
    let options: { id: string; text: string }[]
    if (kind === 'true_false') {
      options = TRUE_FALSE_OPTIONS
    } else {
      const texts = (Array.isArray(entry.options) ? entry.options : []).map((t) => (typeof t === 'string' ? t.trim() : '')).slice(0, OPTION_IDS.length)
      if (texts.length < 2 || texts.some((t) => !t) || new Set(texts.map((t) => t.toLowerCase())).size !== texts.length) continue
      options = texts.map((text, i) => ({ id: OPTION_IDS[i], text }))
    }
    const correct = Array.from(new Set(answers.filter((i) => i < options.length))).map((i) => options[i].id)
    if (!correct.length) continue
    if (kind !== 'multiple' && correct.length !== 1) continue
    if (kind === 'multiple' && correct.length < 2) continue
    result.push({
      kind, prompt, options, correct,
      explanation: typeof entry.explanation === 'string' && entry.explanation.trim() ? entry.explanation.trim() : null,
      topicName: typeof entry.topic === 'string' ? entry.topic.trim() : '',
      source: typeof entry.source === 'string' && entry.source.trim() ? entry.source.trim().slice(0, 600) : null,
    })
  }
  return result
}


export interface GenerateOptions {
  bankId: string
  materialId?: string | null
  chunkIndex?: number
  topicId?: string | null
  notes?: string
  count: number
  difficulty: string
  kinds: QuestionKind[]
  /** Shown in the review note when there is no material, e.g. "autopilot (general knowledge)". */
  label?: string
}

export interface GenerateResult {
  questionCount: number
  skippedDuplicates: number
  chunkIndex: number
  chunksTotal: number
  questionIds: string[]
}

/** `db` decides permissions: the user's session (button) or the service role (autopilot). */
export async function generateSuggestions(db: SupabaseClient, config: AssistantConfig, opts: GenerateOptions): Promise<GenerateResult> {
  const allowedKinds: QuestionKind[] = opts.kinds.length ? opts.kinds : ['single', 'multiple', 'true_false']
  let materialTitle = opts.label || 'pasted notes'
  let text = (opts.notes || '').trim().slice(0, 15000)
  let chunksTotal = 1
  let chunkIndex = 0
  let fixedTopicId = opts.topicId || null

  if (opts.materialId) {
    const { data: material, error } = await db.from('exam_materials').select('id, topic_id, title, content').eq('id', opts.materialId).maybeSingle()
    if (error || !material) throw new Error('Material not found.')
    materialTitle = material.title
    fixedTopicId = fixedTopicId || material.topic_id
    const chunks = splitIntoChunks(material.content)
    chunksTotal = Math.max(1, chunks.length)
    chunkIndex = Math.min(Math.max(0, opts.chunkIndex || 0), chunksTotal - 1)
    text = chunks[chunkIndex] || material.content.slice(0, CHUNK_CHARS)
  }

  const [{ data: bank }, { data: topics }, { data: existing }] = await Promise.all([
    db.from('exam_banks').select('title').eq('id', opts.bankId).single(),
    db.from('exam_topics').select('id, name').eq('bank_id', opts.bankId).eq('is_active', true).order('position'),
    db.from('exam_questions').select('prompt, topic_id').eq('bank_id', opts.bankId).limit(3000),
  ])
  const topicList = topics || []
  if (!topicList.length) throw new Error('Add topics to the bank first.')
  const fixedTopic = fixedTopicId ? topicList.find((t) => t.id === fixedTopicId) : null
  const allowedTopics = fixedTopic ? [fixedTopic] : topicList

  const examples = (existing || [])
    .filter((q) => !fixedTopic || q.topic_id === fixedTopic.id)
    .slice(-25)
    .map((q) => `- ${q.prompt.slice(0, 160).replace(/\s+/g, ' ')}`)

  const prompt = [
    `Question bank: ${bank?.title || ''}`,
    `Topic names (use exactly): ${allowedTopics.map((t) => `"${t.name}"`).join(', ')}`,
    `Write ${Math.min(opts.count, 6)} questions (${opts.difficulty === 'mixed' ? 'a mix of easy, medium and hard' : opts.difficulty}). Allowed types: ${allowedKinds.join(', ')}. Mix the types.`,
    text ? `Study material (${materialTitle}${chunksTotal > 1 ? `, part ${chunkIndex + 1} of ${chunksTotal}` : ''}):\n"""\n${text}\n"""` : 'No material was given: write questions on the topic using well-established facts only.',
    examples.length ? `Existing questions (do not repeat):\n${examples.join('\n')}` : '',
  ].filter(Boolean).join('\n\n')

  // Reasoning models think before answering (it makes their answers more accurate), so leave
  // plenty of room; ask for at most 6 questions per call to stay well under the 100 s limit.
  const ask = (userPrompt: string, maxTokens: number) =>
    chatComplete(config, [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: userPrompt }], {
      json: true, maxTokens, temperature: 0.4, timeoutMs: 85000,
    })

  let reply = await ask(prompt, 12000)
  let found = readQuestions(reply)
  if (!found.length) {
    // One stricter retry with fewer questions: some models wrap or cut off long JSON.
    const fewer = Math.max(3, Math.min(opts.count, 5))
    reply = await ask(`${prompt.replace(/Write \d+ questions/, `Write ${fewer} questions`)}\n\nReply with the JSON object only: no explanations and no markdown.`, 12000)
    found = readQuestions(reply)
  }
  if (!found.length) {
    const start = reply.replace(/\s+/g, ' ').trim().slice(0, 160)
    throw new Error(`Chela\u2019s answer was not in the expected format${start ? ` (it began: "${start}")` : ' (it was empty)'}. Try another model under AI Assistants.`)
  }
  const parsed = { questions: found }

  const existingWords = (existing || []).map((q) => words(q.prompt))
  const accepted: Clean[] = []
  let skipped = 0
  for (const q of cleanQuestions(parsed?.questions, allowedKinds)) {
    const w = words(q.prompt)
    if (existingWords.some((e) => similar(e, w))) { skipped += 1; continue }
    existingWords.push(w)
    accepted.push(q)
  }

  let questionIds: string[] = []
  if (accepted.length) {
    const byName = new Map(topicList.map((t) => [t.name.toLowerCase(), t.id]))
    const { data: inserted, error } = await db.from('exam_questions').insert(
      accepted.map((q) => ({
        bank_id: opts.bankId,
        topic_id: fixedTopic?.id || byName.get(q.topicName.toLowerCase()) || allowedTopics[0].id,
        kind: q.kind,
        prompt: q.prompt,
        options: q.options,
        correct: q.correct,
        explanation: q.explanation,
        source: 'ai',
        is_active: false,
        needs_review: true,
        material_id: opts.materialId || null,
        source_quote: q.source,
        review_note: `Chela suggestion from ${materialTitle}${chunksTotal > 1 ? ` (part ${chunkIndex + 1} of ${chunksTotal})` : ''}`,
      }))
    ).select('id')
    if (error) throw new Error(error.message)
    questionIds = (inserted || []).map((row: { id: string }) => row.id)
    if (opts.materialId) {
      const { data: m } = await db.from('exam_materials').select('questions_generated').eq('id', opts.materialId).single()
      await db.from('exam_materials').update({ questions_generated: (m?.questions_generated || 0) + accepted.length, last_generated_at: new Date().toISOString() }).eq('id', opts.materialId)
    }
  }

  return { questionCount: accepted.length, skippedDuplicates: skipped, chunkIndex, chunksTotal, questionIds }
}
