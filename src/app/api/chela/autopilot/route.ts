import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { chatComplete, getAssistantConfig } from '@/lib/ai/server'
import { generateSuggestions } from '@/lib/chela/generate'
import { factCheckStored } from '@/lib/ai/factcheck-store'

export const runtime = 'edge'
export const dynamic = 'force-dynamic'

/**
 * Chela's autopilot. Called every two hours by the database scheduler (pg_cron, with a
 * token) and by coordinators with "Run now".
 *
 * Each run, per question bank:
 *  - topics with few questions, or whose questions students have mostly seen, get new
 *    suggested questions (from the bank's materials when there are any);
 *  - once a day, if students took tests in the last week, Chela writes a short note on how
 *    they are doing.
 * Suggestions stay switched off until staff approve them. Everything is logged in
 * chela_activity. Each run makes at most a few AI calls so it stays quick.
 */

const MAX_GENERATION_CALLS = 2
const MAX_INSIGHT_CALLS = 1
const LOW_QUESTION_COUNT = 20
const SEEN_THRESHOLD = 70
const MAX_PENDING_PER_TOPIC = 15
const MAX_FACT_CHECKS = 6

type Admin = ReturnType<typeof createAdminClient>

async function log(admin: Admin, kind: string, title: string, body?: string | null, bankId?: string | null, data?: unknown) {
  await admin.from('chela_activity').insert({ kind, title, body: body || null, bank_id: bankId || null, data: data ?? null })
}

async function authorize(request: Request, admin: Admin) {
  const token = request.headers.get('x-chela-token')
  if (token) {
    const { data } = await admin.from('chela_autopilot_config').select('token').eq('id', 1).single()
    return data?.token && token === data.token ? { source: 'schedule' as const } : null
  }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: isCoordinator } = await supabase.rpc('is_coordinator_user')
  if (!isCoordinator) return null
  // Keep the scheduler pointed at the address the site is actually served from.
  const origin = new URL(request.url).origin
  if (origin.startsWith('https://')) await admin.from('chela_autopilot_config').update({ site_url: origin, updated_at: new Date().toISOString() }).eq('id', 1)
  return { source: 'manual' as const }
}

export async function POST(request: Request) {
  const admin = createAdminClient()
  const who = await authorize(request, admin)
  if (!who) return NextResponse.json({ error: 'Not allowed.' }, { status: 401 })

  const config = await getAssistantConfig('chela')
  if (!config) return NextResponse.json({ error: 'Chela is not set up.' }, { status: 500 })

  const finish = async (result: string, status = 200, extra: Record<string, unknown> = {}) => {
    await admin.from('ai_assistants').update({ autopilot_last_run_at: new Date().toISOString(), autopilot_last_result: result }).eq('id', 'chela')
    return NextResponse.json({ result, ...extra }, { status })
  }

  if (!config.enabled) return finish('Skipped: Chela is switched off.')
  if (who.source === 'schedule' && config.autopilot_enabled === false) return finish('Skipped: autopilot is off.')
  if (!config.apiKey) {
    await log(admin, 'error', 'Chela could not work: no API key', 'Add a key on the AI Assistants page so Chela can write questions and notes.')
    return finish('Stopped: no API key saved.')
  }

  let budget = Math.max(1, config.autopilot_max_per_run || 10)
  let generationCalls = 0
  let insightCalls = 0
  let made = 0
  const notes: string[] = []

  // The fact-checker (Gemini + Google Search) checks a few of the new suggestions each run.
  const checker = await getAssistantConfig('factcheck').catch(() => null)
  const canCheck = Boolean(checker?.enabled && checker.apiKey && checker.autopilot_enabled !== false)
  let checksLeft = MAX_FACT_CHECKS

  const { data: banks } = await admin.from('exam_banks').select('id, title').order('created_at')

  for (const bank of banks || []) {
    // 1. Fresh questions where they are needed.
    if (generationCalls < MAX_GENERATION_CALLS && budget > 0) {
      const [{ data: freshness }, { data: materials }] = await Promise.all([
        admin.rpc('exam_bank_freshness', { target_bank: bank.id }),
        admin.from('exam_materials').select('id, topic_id, char_count').eq('bank_id', bank.id),
      ])
      const needs = ((freshness as any[]) || [])
        .filter((t) => t.pending_suggestions < MAX_PENDING_PER_TOPIC && (t.active_questions < LOW_QUESTION_COUNT || (t.students > 0 && (t.avg_seen_percent ?? 0) >= SEEN_THRESHOLD)))
        .sort((a, b) => (b.avg_seen_percent ?? 0) - (a.avg_seen_percent ?? 0) || a.active_questions - b.active_questions)

      for (const topic of needs) {
        if (generationCalls >= MAX_GENERATION_CALLS || budget <= 0) break
        const options = (materials || []).filter((m) => m.topic_id === topic.topic_id || !m.topic_id)
        const material = options.length ? options[Math.floor(Math.random() * options.length)] : null
        const parts = material ? Math.max(1, Math.ceil(material.char_count / 7000)) : 1
        const count = Math.min(budget, 8)
        generationCalls += 1
        try {
          const result = await generateSuggestions(admin, config, {
            bankId: bank.id,
            topicId: topic.topic_id,
            materialId: material?.id || null,
            chunkIndex: Math.floor(Math.random() * parts),
            count,
            difficulty: 'mixed',
            kinds: ['single', 'multiple', 'true_false'],
            label: 'autopilot (general knowledge, check carefully)',
          })
          budget -= result.questionCount
          made += result.questionCount
          if (result.questionCount) {
            const why = topic.active_questions < LOW_QUESTION_COUNT ? `only ${topic.active_questions} questions` : `students had seen ${topic.avg_seen_percent}%`
            await log(admin, 'suggestions', `${result.questionCount} new suggestions for ${topic.name}`, `Because the topic had ${why}. ${material ? 'Written from your study materials.' : 'No materials for this topic yet, so written from general knowledge: check them carefully.'} Review them in the bank's Chela tab.`, bank.id, { topic_id: topic.topic_id, count: result.questionCount, material_id: material?.id || null })
            notes.push(`${result.questionCount} for ${topic.name}`)
            if (canCheck && checksLeft > 0 && result.questionIds.length) {
              const ids = result.questionIds.slice(0, Math.min(5, checksLeft))
              checksLeft -= ids.length
              const { results, errors } = await factCheckStored(admin, checker!, ids)
              if (results.length) {
                const tally = (v: string) => results.filter((r) => r.verdict === v).length
                await log(admin, 'info', `Fact-checked ${results.length} of the new ${topic.name} suggestions`, `${tally('confirmed')} confirmed, ${tally('doubtful')} doubtful, ${tally('unverifiable')} could not be verified. Doubtful ones show the answer the sources point to.`, bank.id)
              }
              if (errors.length && !results.length) await log(admin, 'error', 'Fact-check could not run', errors[0], bank.id)
            }
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Unknown error'
          await log(admin, 'error', `Could not write questions for ${topic.name}`, message, bank.id)
          if (/api key|rejected|not found on|rate limit/i.test(message)) break
        }
      }
    }

    // 2. A daily note for coordinators.
    if (config.autopilot_daily_insights !== false && insightCalls < MAX_INSIGHT_CALLS) {
      const since = new Date(Date.now() - 20 * 60 * 60 * 1000).toISOString()
      const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
      const [{ count: recentInsights }, { count: recentTests }] = await Promise.all([
        admin.from('chela_activity').select('id', { count: 'exact', head: true }).eq('bank_id', bank.id).eq('kind', 'insight').gte('created_at', since),
        admin.from('exam_attempts').select('id', { count: 'exact', head: true }).eq('bank_id', bank.id).not('submitted_at', 'is', null).gte('submitted_at', weekAgo),
      ])
      if (!recentInsights && (recentTests || 0) > 0) {
        insightCalls += 1
        try {
          const { data: analytics } = await admin.rpc('exam_bank_analytics', { target_bank: bank.id })
          const a = analytics as any
          const compact = {
            summary: a?.summary,
            topics: (a?.topics || []).map((t: any) => ({ name: t.name, percent: t.percent, answered: t.answered, questions: t.question_count })),
            students: (a?.students || []).slice(0, 40).map((s: any) => ({ name: s.full_name, tests: s.attempts, wins: s.wins, losses: s.losses, average: s.average, last: s.last_attempt })),
            hardest: (a?.hardest_questions || []).slice(0, 5).map((q: any) => ({ question: String(q.prompt).slice(0, 120), topic: q.topic, percent: q.percent })),
            tests_last_7_days: recentTests,
          }
          const note = await chatComplete(config, [
            { role: 'system', content: 'You are Chela, writing a short daily note for a university coordinator about how students are doing in a practice question bank. Use only the data given. 4 to 6 short bullet points: overall trend, weakest and strongest topics, students who may need help (by name, only if the data shows repeated losses or low averages), questions that may be worded badly (very low correct rate), and one concrete suggestion. Plain, encouraging, no greetings.' },
            { role: 'user', content: `Bank: ${bank.title}\nData: ${JSON.stringify(compact)}` },
          ], { maxTokens: 600, temperature: 0.3, timeoutMs: 60000, noThinking: true })
          if (note.trim()) {
            await log(admin, 'insight', `Daily note: ${bank.title}`, note.trim(), bank.id)
            notes.push(`note for ${bank.title}`)
          }
        } catch (error) {
          await log(admin, 'error', `Could not write the daily note for ${bank.title}`, error instanceof Error ? error.message : 'Unknown error', bank.id)
        }
      }
    }
  }

  const result = notes.length ? `Wrote ${notes.join(', ')}.` : 'Checked every bank: nothing needed right now.'
  if (who.source === 'manual' || notes.length) await log(admin, 'autopilot', who.source === 'manual' ? 'Run started by a coordinator' : 'Scheduled run', result)
  return finish(result, 200, { made })
}
