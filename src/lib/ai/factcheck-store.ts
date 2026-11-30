// Runs the fact-checker on stored questions and saves the result on each question.
// Shared by the staff "Fact-check" buttons (user session) and autopilot (service role).

import type { SupabaseClient } from '@supabase/supabase-js'
import type { AssistantConfig } from './server'
import { factCheckQuestion, type FactCheckResult } from './factcheck'

export interface StoredCheck extends FactCheckResult {
  id: string
}

export async function factCheckStored(db: SupabaseClient, config: AssistantConfig, questionIds: string[]): Promise<{ results: StoredCheck[]; errors: string[] }> {
  const { data: rows, error } = await db
    .from('exam_questions')
    .select('id, kind, prompt, options, correct, needs_review, source, topic:exam_topics(name), bank:exam_banks(title)')
    .in('id', questionIds)
  if (error) throw new Error(error.message)

  const results: StoredCheck[] = []
  const errors: string[] = []
  for (const row of (rows || []) as any[]) {
    try {
      const r = await factCheckQuestion(config, {
        prompt: row.prompt, options: row.options, correct: row.correct, kind: row.kind,
        topic: row.topic?.name, bank: row.bank?.title,
      })
      const letters = (ids: string[]) => ids.map((id) => String.fromCharCode(65 + row.options.findIndex((o: { id: string }) => o.id === id))).join(', ')
      const patch: Record<string, unknown> = {
        fact_status: r.verdict,
        fact_note: r.note,
        fact_sources: r.sources,
        fact_suggested: r.suggested,
        fact_checked_at: new Date().toISOString(),
      }
      // A doubtful question goes back to review; nothing else changes until staff decide.
      if (r.verdict === 'doubtful') {
        patch.needs_review = true
        patch.review_note = `Fact-check: sources point to ${letters(r.suggested || [])}, but ${letters(row.correct)} is marked. ${r.note}`.slice(0, 900)
      }
      const { error: updateError } = await db.from('exam_questions').update(patch).eq('id', row.id)
      if (updateError) throw new Error(updateError.message)
      results.push({ id: row.id, ...r })
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Check failed.'
      errors.push(message)
      if (/free limit|no gemini key|api key/i.test(message)) break
    }
  }
  return { results, errors }
}
