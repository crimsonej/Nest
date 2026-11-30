import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { chatComplete, extractJson, getAssistantConfig, recordUsage } from '@/lib/ai/server'
import { OPTION_IDS, TRUE_FALSE_OPTIONS, type QuestionKind } from '@/lib/exam-prep'

export const runtime = 'edge'
export const dynamic = 'force-dynamic'

/**
 * Staff only: drafts objective questions into a topic with AI, using Chela's AI connection.
 * Drafts are saved switched off and marked for review; staff approve them in the editor.
 */

const SYSTEM_PROMPT = `You write objective exam questions in the style of vendor certification practice exams (Huawei HCIA, Cisco CCNA).
Return only valid JSON in exactly this shape:
{"questions":[{"type":"single|multiple|true_false","question":"...","options":["...","..."],"answer":[0],"explanation":"..."}]}
Rules:
- "answer" holds zero-based indexes into "options".
- single: 4 options, exactly 1 correct.
- multiple: 4 to 6 options, 2 or 3 correct; end the question with "Select all that apply."
- true_false: options must be exactly ["True","False"].
- Plausible distractors; no "all of the above" or "none of the above".
- Each explanation briefly says why the answer is right.
- Be factually correct and stay within the topic and notes given. Do not repeat the example questions.`

function cleanQuestions(raw: unknown, allowedKinds: QuestionKind[]) {
  if (!Array.isArray(raw)) return []
  const result: { kind: QuestionKind; prompt: string; options: { id: string; text: string }[]; correct: string[]; explanation: string | null }[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const entry = item as Record<string, unknown>
    const kind = String(entry.type || entry.kind || 'single') as QuestionKind
    if (!allowedKinds.includes(kind)) continue
    const prompt = typeof entry.question === 'string' ? entry.question.trim() : ''
    if (!prompt) continue
    const answers = (Array.isArray(entry.answer) ? entry.answer : [entry.answer])
      .map((value) => (typeof value === 'string' && /^[A-Ha-h]$/.test(value) ? value.toLowerCase().charCodeAt(0) - 97 : Number(value)))
      .filter((value) => Number.isInteger(value) && value >= 0)
    let options: { id: string; text: string }[]
    if (kind === 'true_false') {
      options = TRUE_FALSE_OPTIONS
    } else {
      const texts = (Array.isArray(entry.options) ? entry.options : []).map((t) => (typeof t === 'string' ? t.trim() : '')).slice(0, OPTION_IDS.length)
      if (texts.length < 2 || texts.some((t) => !t)) continue
      options = texts.map((text, index) => ({ id: OPTION_IDS[index], text }))
    }
    const correct = Array.from(new Set(answers.filter((i) => i < options.length))).map((i) => options[i].id)
    if (!correct.length) continue
    if (kind !== 'multiple' && correct.length !== 1) continue
    if (kind === 'multiple' && correct.length < 2) continue
    result.push({ kind, prompt, options, correct, explanation: typeof entry.explanation === 'string' && entry.explanation.trim() ? entry.explanation.trim() : null })
  }
  return result
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })

    const body = await request.json().catch(() => ({}))
    const topicId = typeof body.topic_id === 'string' ? body.topic_id : ''
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 15000) : ''
    const count = Math.min(20, Math.max(3, Number(body.count) || 10))
    const difficulty = ['easy', 'medium', 'hard'].includes(body.difficulty) ? body.difficulty : 'medium'
    const kinds = (Array.isArray(body.kinds) ? body.kinds : ['single', 'multiple', 'true_false'])
      .filter((k: unknown): k is QuestionKind => k === 'single' || k === 'multiple' || k === 'true_false')

    const { data: topic } = await supabase.from('exam_topics').select('id, name, bank_id, bank:exam_banks(title)').eq('id', topicId).maybeSingle()
    if (!topic) return NextResponse.json({ error: 'Topic not found.' }, { status: 404 })
    const { data: canManage } = await supabase.rpc('exam_can_manage_bank', { target_bank: topic.bank_id })
    if (!canManage) return NextResponse.json({ error: 'Only staff can draft questions for this bank.' }, { status: 403 })

    const config = await getAssistantConfig('chela')
    if (!config?.apiKey) return NextResponse.json({ error: 'Set up the AI connection under AI Assistants first.' }, { status: 503 })

    const { data: examples } = await supabase.from('exam_questions').select('prompt').eq('topic_id', topicId).limit(8)
    const prompt = [
      `Question bank: ${(topic as any).bank?.title || ''}`,
      `Topic: ${topic.name}`,
      `Write ${count} ${difficulty} questions. Allowed types: ${(kinds.length ? kinds : ['single', 'multiple', 'true_false']).join(', ')}. Mix them.`,
      examples?.length ? `Existing questions in this topic (for style; do not repeat):\n${examples.map((e) => `- ${e.prompt.slice(0, 200)}`).join('\n')}` : '',
      notes ? `Base the questions on these notes:\n"""\n${notes}\n"""` : '',
    ].filter(Boolean).join('\n\n')

    const reply = await chatComplete(config, [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }], {
      json: true,
      maxTokens: 6000,
      temperature: 0.7,
      timeoutMs: 90000,
    })
    const questions = cleanQuestions(extractJson(reply)?.questions, kinds.length ? kinds : ['single', 'multiple', 'true_false']).slice(0, count)
    if (!questions.length) return NextResponse.json({ error: 'The AI did not return usable questions. Try again.' }, { status: 502 })

    const { error } = await supabase.from('exam_questions').insert(
      questions.map((q) => ({
        ...q,
        bank_id: topic.bank_id,
        topic_id: topic.id,
        source: 'ai',
        is_active: false,
        needs_review: true,
        review_note: 'AI draft: check the answer, then switch it on.',
      }))
    )
    if (error) throw error
    await recordUsage('chela', user.id, 'generate')
    return NextResponse.json({ success: true, question_count: questions.length })
  } catch (error) {
    const message = error instanceof Error ? error.message : (error as { message?: string })?.message
    return NextResponse.json({ error: message || 'Question drafting failed.' }, { status: 500 })
  }
}
