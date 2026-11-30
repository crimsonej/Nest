import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getAssistantConfig, recordUsage } from '@/lib/ai/server'
import { factCheckStored } from '@/lib/ai/factcheck-store'

export const runtime = 'edge'
export const dynamic = 'force-dynamic'

/** Staff only: fact-check up to 5 questions against web sources (Gemini + Google Search). */
export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
    const { data: isStaff } = await supabase.rpc('is_staff_user')
    if (!isStaff) return NextResponse.json({ error: 'Only staff can fact-check questions.' }, { status: 403 })

    const body = await request.json().catch(() => ({}))
    const ids: string[] = (Array.isArray(body.question_ids) ? body.question_ids : []).filter((id: unknown) => typeof id === 'string').slice(0, 5)
    if (!ids.length) return NextResponse.json({ error: 'Choose questions to check.' }, { status: 400 })

    const config = await getAssistantConfig('factcheck')
    if (!config || !config.enabled) return NextResponse.json({ error: 'The fact-checker is switched off on AI Assistants.' }, { status: 503 })
    if (!config.apiKey) return NextResponse.json({ error: 'The fact-checker needs a Gemini key on AI Assistants.' }, { status: 503 })

    // The user's own session: row level security only lets staff update questions they manage.
    const { results, errors } = await factCheckStored(supabase, config, ids)
    if (results.length) await recordUsage('factcheck', user.id, 'check')
    if (!results.length && errors.length) return NextResponse.json({ error: errors[0] }, { status: 502 })
    return NextResponse.json({ results, errors })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Fact-check failed.' }, { status: 500 })
  }
}
