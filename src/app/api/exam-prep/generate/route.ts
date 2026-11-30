import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getAssistantConfig, recordUsage } from '@/lib/ai/server'
import { generateSuggestions } from '@/lib/chela/generate'
import type { QuestionKind } from '@/lib/exam-prep'

export const runtime = 'edge'
export const dynamic = 'force-dynamic'

/**
 * Staff only: Chela writes suggested questions from one part of a study material, or from
 * notes pasted for one topic. The page calls this once per part. Suggestions stay switched
 * off until staff approve them.
 */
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
    const materialId = typeof body.material_id === 'string' && body.material_id ? body.material_id : null
    const topicId = typeof body.topic_id === 'string' && body.topic_id ? body.topic_id : null

    let bankId = ''
    if (materialId) {
      const { data } = await supabase.from('exam_materials').select('bank_id').eq('id', materialId).maybeSingle()
      if (!data) return NextResponse.json({ error: 'Material not found.' }, { status: 404 })
      bankId = data.bank_id
    } else {
      if (!topicId) return NextResponse.json({ error: 'Choose a topic or a material.' }, { status: 400 })
      const { data } = await supabase.from('exam_topics').select('bank_id').eq('id', topicId).maybeSingle()
      if (!data) return NextResponse.json({ error: 'Topic not found.' }, { status: 404 })
      bankId = data.bank_id
    }

    const { data: canManage } = await supabase.rpc('exam_can_manage_bank', { target_bank: bankId })
    if (!canManage) return NextResponse.json({ error: 'Only staff can create questions for this bank.' }, { status: 403 })

    const config = await getAssistantConfig('chela')
    if (!config?.apiKey) return NextResponse.json({ error: 'Set up Chela\u2019s AI connection under AI Assistants first.' }, { status: 503 })

    const result = await generateSuggestions(supabase, config, {
      bankId, materialId, chunkIndex: Number(body.chunk_index) || 0, topicId,
      notes: typeof body.notes === 'string' ? body.notes : '', count, difficulty, kinds,
    })
    await recordUsage('chela', user.id, 'generate')

    return NextResponse.json({
      success: true,
      question_count: result.questionCount,
      skipped_duplicates: result.skippedDuplicates,
      chunk_index: result.chunkIndex,
      chunks_total: result.chunksTotal,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : (error as { message?: string })?.message
    return NextResponse.json({ error: message || 'Question generation failed.' }, { status: 500 })
  }
}
