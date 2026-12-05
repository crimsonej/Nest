// Shared types and helpers for Exam Prep (question banks, topic tests, past papers).

export type QuestionKind = 'single' | 'multiple' | 'true_false'

export interface QuizOption {
  id: string
  text: string
}

export interface ExamBank {
  id: string
  title: string
  description: string | null
  course_unit_id: string | null
  is_published: boolean
  max_questions: number
  default_questions: number
  pass_mark: number
  seconds_per_question: number
  cooldown_min_minutes: number
  cooldown_max_minutes: number
  /** When the real exam is, for the students' countdown. */
  exam_at?: string | null
  exam_venue?: string | null
  exam_duration_minutes?: number | null
  created_at: string
  updated_at: string
  course_unit?: { code: string; name: string } | null
}

export interface ExamTopic {
  id: string
  bank_id: string
  name: string
  description: string | null
  position: number
  is_active: boolean
}

export interface ExamQuestion {
  id: string
  bank_id: string
  topic_id: string
  kind: QuestionKind
  prompt: string
  image_url: string | null
  options: QuizOption[]
  correct: string[]
  explanation: string | null
  is_active: boolean
  needs_review: boolean
  review_note: string | null
  source: 'manual' | 'ai' | 'import'
  created_at: string
  fact_status?: 'confirmed' | 'doubtful' | 'unverifiable' | null
  fact_note?: string | null
  fact_sources?: { title: string; url: string }[] | null
  fact_suggested?: string[] | null
  fact_checked_at?: string | null
}

/** A question as served while answering: no answer key. */
export interface PlayerQuestion {
  id: string
  topic_id: string
  topic_name: string
  kind: QuestionKind
  prompt: string
  image_url: string | null
  options: QuizOption[]
  select_count: number
}

export interface StartedAttempt {
  attempt_id: string
  bank_id: string
  bank_title: string
  is_random: boolean
  started_at: string
  deadline_at: string
  pass_mark: number
  questions: PlayerQuestion[]
}

export interface ReviewQuestion {
  id: string
  topic_id: string
  topic_name: string
  kind: QuestionKind
  prompt: string
  image_url: string | null
  options: QuizOption[]
  correct: string[]
  chosen: string[]
  is_correct: boolean
  explanation: string | null
}

export interface AttemptReview {
  attempt_id: string
  bank_id: string
  bank_title: string
  is_random: boolean
  started_at: string
  submitted_at: string
  duration_seconds: number
  score: number
  total: number
  percent: number
  passed: boolean
  pass_mark: number
  cooldown_minutes: number
  cooldown_until: string | null
  topic_results: Record<string, { name: string; right: number; total: number }>
  questions: ReviewQuestion[]
}

export interface TopicProgress {
  id: string
  name: string
  description: string | null
  question_count: number
  answered: number
  correct: number
  recent_percent: number | null
}

export interface AttemptSummary {
  id: string
  is_random: boolean
  submitted_at: string
  score: number
  total: number
  percent: number
  passed: boolean
  duration_seconds: number
  topic_count: number
}

export interface MyProgress {
  next_allowed_at: string | null
  topics: TopicProgress[]
  attempts: AttemptSummary[]
}

export interface BankAnalytics {
  summary: { students: number; attempts: number; average: number | null; pass_rate: number | null; questions_answered: number }
  topics: { id: string; name: string; question_count: number; answered: number; correct: number; students: number; percent: number | null }[]
  trend: { day: string; attempts: number; average: number; pass_rate: number }[]
  students: {
    id: string
    full_name: string
    reg_number: string | null
    attempts: number
    wins: number
    losses: number
    average: number | null
    best: number | null
    last_attempt: string
    cooldown_until: string | null
    topics: { topic_id: string; name: string; answered: number; correct: number; percent: number }[] | null
  }[]
  hardest_questions: { id: string; prompt: string; topic: string; answered: number; percent: number }[]
}

export interface PastPaper {
  id: string
  course_unit_id: string
  title: string
  year: number | null
  session_label: string | null
  file_path: string
  file_name: string
  mime_type: string | null
  size_bytes: number | null
  created_at: string
  course_unit?: { code: string; name: string } | null
}

export interface UnitOption {
  id: string
  code: string
  name: string
}

export const MAX_TEST_QUESTIONS = 40

export const OPTION_IDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const

export const TRUE_FALSE_OPTIONS: QuizOption[] = [
  { id: 'a', text: 'True' },
  { id: 'b', text: 'False' },
]

export const KIND_LABELS: Record<QuestionKind, string> = {
  single: 'Single choice',
  multiple: 'Multiple choice',
  true_false: 'True / False',
}

export function optionLetter(index: number) {
  return String.fromCharCode(65 + index)
}

/** Tests and results are grouped like the Huawei papers: single choice, multiple choice, true or false. */
export const QUESTION_KIND_ORDER: QuestionKind[] = ['single', 'multiple', 'true_false']

export function kindLabel(kind: QuestionKind) {
  if (kind === 'multiple') return 'Multiple choice'
  if (kind === 'true_false') return 'True or false'
  return 'Single choice'
}

/** Same questions, grouped by kind (order inside each group kept). */
export function groupByKind<T extends { kind: QuestionKind }>(questions: T[]): T[] {
  return QUESTION_KIND_ORDER.flatMap((kind) => questions.filter((q) => (q.kind || 'single') === kind)).concat(
    questions.filter((q) => !QUESTION_KIND_ORDER.includes(q.kind))
  )
}

export function questionHint(question: { kind: QuestionKind }) {
  if (question.kind === 'multiple') return 'Select all that apply'
  if (question.kind === 'true_false') return 'True or false'
  return 'Select one'
}

export function percentOf(correct: number, total: number) {
  return total > 0 ? Math.round((correct / total) * 100) : null
}

/** Mastery label for a topic score; shown as text next to the bar, never color alone. */
export function masteryLabel(percent: number | null, answered: number) {
  if (percent === null || answered === 0) return 'Not started'
  if (answered < 5) return 'Just started'
  if (percent >= 85) return 'Strong'
  if (percent >= 70) return 'Good'
  if (percent >= 50) return 'Getting there'
  return 'Needs work'
}

export function formatDuration(totalSeconds: number) {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}

export function formatMinutesLeft(until: string | null, now = Date.now()) {
  if (!until) return null
  const ms = new Date(until).getTime() - now
  if (ms <= 0) return null
  const minutes = Math.ceil(ms / 60000)
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`
}

export function formatFileSize(bytes: number | null | undefined) {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** Supabase errors come back as plain objects; pull out a readable message. */
export function errorMessage(error: unknown, fallback = 'Something went wrong.') {
  if (!error) return fallback
  if (typeof error === 'string') return error
  if (error instanceof Error) return error.message || fallback
  const maybe = error as { message?: string }
  if (maybe.message?.startsWith('COOLDOWN:')) {
    const left = formatMinutesLeft(maybe.message.slice(9))
    return left ? `You are on a cooldown. You can take your next test in ${left}.` : 'Your cooldown just ended. Try again.'
  }
  return maybe.message || fallback
}

// Messages written for students by Nest's own test functions. Anything else (database, network
// or AI details) is replaced with a plain message so students never see technical errors.
const STUDENT_SAFE = [
  'Sign in to take a test.',
  'You do not have access to this question bank.',
  'Choose at least one topic.',
  'There are no questions in the chosen topics yet.',
  'Test not found.',
  'This test has not been submitted yet.',
]

export function studentError(error: unknown, fallback = 'Something went wrong. Please try again in a moment.') {
  const message = typeof error === 'string' ? error : (error as { message?: string } | null)?.message || ''
  if (message.startsWith('COOLDOWN:')) return errorMessage(error, fallback)
  return STUDENT_SAFE.includes(message.trim()) ? message.trim() : fallback
}
