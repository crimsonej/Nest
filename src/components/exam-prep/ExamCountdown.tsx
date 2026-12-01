'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { MapPin, Timer, Play } from 'lucide-react'
import { CountdownWidget, type CountdownLabels } from '@/components/shared/CountdownWidget'
import type { ExamBank } from '@/lib/exam-prep'

const EXAM_LABELS: CountdownLabels = {
  upcoming: 'Exam countdown',
  urgent: 'Exam starts soon',
  expired: 'Exam has started',
  when: 'Starts',
  urgentNote: 'Less than 1 hour to go. Good luck!',
}

/** How long after the start the countdown stays up ("Exam has started"), then it disappears. */
function examEndsAt(bank: Pick<ExamBank, 'exam_at' | 'exam_duration_minutes'>) {
  if (!bank.exam_at) return 0
  return new Date(bank.exam_at).getTime() + (bank.exam_duration_minutes || 180) * 60_000
}

/** True while there is an exam to count down to, or one in progress. */
export function hasUpcomingExam(bank: Pick<ExamBank, 'exam_at' | 'exam_duration_minutes'> | null | undefined) {
  return Boolean(bank?.exam_at) && examEndsAt(bank!) > Date.now()
}

/** The soonest exam among the banks a student can use. */
export function nextExam<T extends Pick<ExamBank, 'exam_at' | 'exam_duration_minutes'>>(banks: T[]) {
  return banks.filter(hasUpcomingExam).sort((a, b) => new Date(a.exam_at!).getTime() - new Date(b.exam_at!).getTime())[0] || null
}

export function ExamCountdown({ bank, showPractiseLink = false }: { bank: ExamBank; showPractiseLink?: boolean }) {
  // Re-check every minute so the card disappears once the exam is over.
  const [, setTick] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => setTick((value) => value + 1), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  if (!bank.exam_at || !hasUpcomingExam(bank)) return null

  const title = bank.course_unit?.code ? `${bank.course_unit.code} - ${bank.title}` : bank.title
  const details =
    bank.exam_venue || bank.exam_duration_minutes ? (
      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-text-muted">
        {bank.exam_venue && (
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" /> {bank.exam_venue}
          </span>
        )}
        {bank.exam_duration_minutes && (
          <span className="inline-flex items-center gap-1.5">
            <Timer className="h-3.5 w-3.5" aria-hidden="true" /> {bank.exam_duration_minutes} minutes
          </span>
        )}
      </div>
    ) : null

  const action = showPractiseLink ? (
    <Link
      href="/student/exam-prep"
      className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <Play className="h-3.5 w-3.5" aria-hidden="true" /> Practise now
    </Link>
  ) : undefined

  return <CountdownWidget lockAt={bank.exam_at} title={title} labels={EXAM_LABELS} details={details} action={action} />
}
