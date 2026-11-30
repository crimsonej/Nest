import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { chatComplete, extractJson, getAssistantConfig, recordUsage } from '@/lib/ai/server'
import { OPTION_IDS, TRUE_FALSE_OPTIONS, type QuestionKind } from '@/lib/exam-prep'

export const runtime = 'edge'
export const dynamic = 'force-dynamic'

/**
 * Staff only: Chela writes suggested questions from a study material (past paper, notes,
 * slides) or from pasted notes for one topic. Long materials are split into parts; the page
 * calls this once per part so every call stays small and fast.
 *
 * Suggestions are saved switched off and marked for review, each with the quote from the
 * material that supports its answer, so staff can approve, edit or reject them.
 */

const CHUNK_CHARS = 7000

const SYSTEM_PROMPT = `You write objective exam questions in the style of vendor certification practice exams (Huawei HCIA, Cisco CCNA).
Return only valid JSON in exactly this shape:
{"questions":[{"type":"single|multiple|true_false","topic":"<one of the given topic names>","question":"...","options":["...","..."],"answer":[0],"explanation":"...","source":"..."}]}
Rules:
- Base every question ONLY on the study material given. Do not use facts that are not in it.
- "source" is a short exact quote (one or two sentences) copied from the material that proves the answer.
- "answer" holds zero-based indexes into "options".
- single: 4 options, exactly 1 correct.
- multiple: 4 to 6 options, 2 or 3 correct; end the question with "Select all that apply."
- true_false: options must be exactly ["True","False"].
- Plausible distractors; no "all of the above" / "none of the above"; no trick wording.
- "explanation" says briefly why the answer is right (and why a tempting option is wrong).
- "topic" must be exactly one of the topic names provided.
- If the material is a past paper that already contains questions, turn those into objective questions with the correct answers, then add new questions on the same content.
- Do not repeat any of the existing questions listed.`

function splitIntoChunks(text: string) {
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

function cleanQuestions(raw: unknown, allowedKinds: QuestionKind[]): Clean[] {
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

export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })

    const body = await request.json().catch(() => ({}))
    const count = Math.min(15, Math.max(3, Number(body.count) || 8))
    const difficulty = ['easy', 'medium', 'hard', 'mixed'].includes(body.difficulty) ? body.difficulty : 'mixed'
    const kinds: QuestionKind[] = (Array.isArray(body.kinds) ? body.kinds : ['single', 'multiple', 'true_false'])
      .filter((k: unknown): k is QuestionKind => k === 'single' || k === 'multiple' || k === 'true_false')
    const allowedKinds: QuestionKind[] = kinds.length ? kinds : ['single', 'multiple', 'true_false']

    // Source text: a stored material (one part of it) or notes pasted for one topic.
    let bankId = ''
    let materialId: string | null = null
    let materialTitle = 'pasted notes'
    let text = ''
    let chunksTotal = 1
    let chunkIndex = 0
    let fixedTopicId: string | null = typeof body.topic_id === 'string' && body.topic_id ? body.topic_id : null

    if (typeof body.material_id === 'string' && body.material_id) {
      const { data: material } = await supabase.from('exam_materials').select('id, bank_id, topic_id, title, content').eq('id', body.material_id).maybeSingle()
      if (!material) return NextResponse.json({ error: 'Material not found.' }, { status: 404 })
      bankId = material.bank_id
      materialId = material.id
      materialTitle = material.title
      fixedTopicId = fixedTopicId || material.topic_id
      const chunks = splitIntoChunks(material.content)
      chunksTotal = Math.max(1, chunks.length)
      chunkIndex = Math.min(Math.max(0, Number(body.chunk_index) || 0), chunksTotal - 1)
      text = chunks[chunkIndex] || material.content.slice(0, CHUNK_CHARS)
    } else {
      if (!fixedTopicId) return NextResponse.json({ error: 'Choose a topic or a material.' }, { status: 400 })
      const { data: topic } = await supabase.from('exam_topics').select('bank_id').eq('id', fixedTopicId).maybeSingle()
      if (!topic) return NextResponse.json({ error: 'Topic not found.' }, { status: 404 })
      bankId = topic.bank_id
      text = typeof body.notes === 'string' ? body.notes.trim().slice(0, 15000) : ''
    }

    const { data: canManage } = await supabase.rpc('exam_can_manage_bank', { target_bank: bankId })
    if (!canManage) return NextResponse.json({ error: 'Only staff can create questions for this bank.' }, { status: 403 })

    const config = await getAssistantConfig('chela')
    if (!config?.apiKey) return NextResponse.json({ error: 'Set up Chela’s AI connection under AI Assistants first.' }, { status: 503 })

    const [{ data: bank }, { data: topics }, { data: existing }] = await Promise.all([
      supabase.from('exam_banks').select('title').eq('id', bankId).single(),
      supabase.from('exam_topics').select('id, name').eq('bank_id', bankId).eq('is_active', true).order('position'),
      supabase.from('exam_questions').select('prompt, topic_id').eq('bank_id', bankId).limit(3000),
    ])
    const topicList = topics || []
    if (!topicList.length) return NextResponse.json({ error: 'Add topics to the bank first.' }, { status: 400 })
    const fixedTopic = fixedTopicId ? topicList.find((t) => t.id === fixedTopicId) : null
    const allowedTopics = fixedTopic ? [fixedTopic] : topicList

    const examples = (existing || [])
      .filter((q) => !fixedTopic || q.topic_id === fixedTopic.id)
      .slice(-25)
      .map((q) => `- ${q.prompt.slice(0, 160).replace(/\s+/g, ' ')}`)

    const prompt = [
      `Question bank: ${bank?.title || ''}`,
      `Topic names (use exactly): ${allowedTopics.map((t) => `"${t.name}"`).join(', ')}`,
      `Write ${count} questions (${difficulty === 'mixed' ? 'a mix of easy, medium and hard' : difficulty}). Allowed types: ${allowedKinds.join(', ')}. Mix the types.`,
      text ? `Study material (${materialTitle}${chunksTotal > 1 ? `, part ${chunkIndex + 1} of ${chunksTotal}` : ''}):\n"""\n${text}\n"""` : 'No material was given: write questions on the topic using well-established facts only.',
      examples.length ? `Existing questions (do not repeat):\n${examples.join('\n')}` : '',
    ].filter(Boolean).join('\n\n')

    const reply = await chatComplete(config, [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }], {
      json: true, maxTokens: 7000, temperature: 0.6, timeoutMs: 100000,
    })

    let parsed: any
    try {
      parsed = extractJson(reply)
    } catch {
      return NextResponse.json({ error: 'Chela’s answer was not in the expected format. Try again, or pick another model under AI Assistants.' }, { status: 502 })
    }

    const existingWords = (existing || []).map((q) => words(q.prompt))
    const accepted: Clean[] = []
    let skipped = 0
    for (const q of cleanQuestions(parsed?.questions, allowedKinds)) {
      const w = words(q.prompt)
      if (existingWords.some((e) => similar(e, w))) { skipped += 1; continue }
      existingWords.push(w)
      accepted.push(q)
    }

    if (accepted.length) {
      const byName = new Map(topicList.map((t) => [t.name.toLowerCase(), t.id]))
      const { error } = await supabase.from('exam_questions').insert(
        accepted.map((q) => ({
          bank_id: bankId,
          topic_id: fixedTopic?.id || byName.get(q.topicName.toLowerCase()) || allowedTopics[0].id,
          kind: q.kind,
          prompt: q.prompt,
          options: q.options,
          correct: q.correct,
          explanation: q.explanation,
          source: 'ai',
          is_active: false,
          needs_review: true,
          material_id: materialId,
          source_quote: q.source,
          review_note: `Chela suggestion from ${materialTitle}${chunksTotal > 1 ? ` (part ${chunkIndex + 1} of ${chunksTotal})` : ''}`,
        }))
      )
      if (error) throw error
      if (materialId) {
        const { data: m } = await supabase.from('exam_materials').select('questions_generated').eq('id', materialId).single()
        await supabase.from('exam_materials').update({ questions_generated: (m?.questions_generated || 0) + accepted.length, last_generated_at: new Date().toISOString() }).eq('id', materialId)
      }
    }
    await recordUsage('chela', user.id, 'generate')

    return NextResponse.json({ success: true, question_count: accepted.length, skipped_duplicates: skipped, chunk_index: chunkIndex, chunks_total: chunksTotal })
  } catch (error) {
    const message = error instanceof Error ? error.message : (error as { message?: string })?.message
    return NextResponse.json({ error: message || 'Question generation failed.' }, { status: 500 })
  }
}
