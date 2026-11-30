'use client'

import { useCallback, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useToast } from '@/hooks/useToast'
import { QuizPlayer } from './QuizPlayer'
import { QuizReview } from './QuizReview'
import { errorMessage, studentError, type AttemptReview, type ReviewQuestion, type StartedAttempt } from '@/lib/exam-prep'

/**
 * Runs a test from start to results. Returns `start`, `showReview` and the element to render.
 * `onDone` fires after results are closed so pages can refresh progress.
 */
export function useQuizSession(options: { onDone?: () => void; onAskChela?: (question: ReviewQuestion) => void } = {}) {
  const { onDone, onAskChela } = options
  const supabase = useMemo(() => createClient(), [])
  const toast = useToast()
  const [attempt, setAttempt] = useState<StartedAttempt | null>(null)
  const [review, setReview] = useState<AttemptReview | null>(null)
  const [starting, setStarting] = useState(false)

  const start = useCallback(
    async (bankId: string, topicIds: string[] | null, questionCount: number) => {
      setStarting(true)
      const { data, error } = await supabase.rpc('start_exam_attempt', {
        target_bank: bankId,
        chosen_topics: topicIds && topicIds.length ? topicIds : null,
        question_count: questionCount,
      })
      setStarting(false)
      if (error || !data) {
        toast.error(studentError(error, 'Could not start the test. Please try again in a moment.'))
        onDone?.()
        return false
      }
      setReview(null)
      setAttempt(data as StartedAttempt)
      return true
    },
    [onDone, supabase, toast]
  )

  const showReview = useCallback(
    async (attemptId: string) => {
      const { data, error } = await supabase.rpc('get_exam_attempt_review', { target_attempt: attemptId })
      if (error || !data) {
        toast.error(studentError(error, 'Could not open that test. Please try again.'))
        return
      }
      setReview(data as AttemptReview)
    },
    [supabase, toast]
  )

  const element = (
    <>
      {attempt && !review && (
        <QuizPlayer
          key={attempt.attempt_id}
          attempt={attempt}
          onFinished={(result) => {
            setAttempt(null)
            setReview(result)
          }}
        />
      )}
      {review && (
        <QuizReview
          review={review}
          onAskChela={onAskChela}
          onClose={() => {
            setReview(null)
            onDone?.()
          }}
        />
      )}
    </>
  )

  return { start, showReview, starting, active: Boolean(attempt), element }
}
