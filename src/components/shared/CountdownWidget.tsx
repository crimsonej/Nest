'use client'

import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Clock, AlertTriangle } from 'lucide-react'
import { motion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { Card, CardContent } from '../ui/Card'
import { useReducedMotion, applyMotionPreference } from '@/lib/animation'

/** Words shown around the clock; coursework and exams use different ones. */
export interface CountdownLabels {
  upcoming: string
  urgent: string
  expired: string
  /** Prefix before the date, e.g. "Due" or "Starts". */
  when: string
  urgentNote: string
}

const COURSEWORK_LABELS: CountdownLabels = {
  upcoming: 'Next Deadline',
  urgent: 'Urgent — Due Soon',
  expired: 'Deadline Expired',
  when: 'Due',
  urgentNote: 'Less than 1 hour remaining',
}

/* ────────────────────────────────────────
   Flip-Clock Digit Card
   Airport departure board style animation
   ──────────────────────────────────────── */

function FlipDigit({ value, prevValue, flipKey }: { value: string; prevValue: string; flipKey: number }) {
  const isFlipping = value !== prevValue

  return (
    <div className="flip-clock-card relative" style={{ width: 38, height: 52 }}>
      {/* ── Static layers (always visible, clipped to top/bottom half) ── */}
      {/* Top half - current value */}
      <div
        className="absolute inset-0 flex items-center justify-center overflow-hidden rounded-t-xl bg-gradient-to-b from-surface to-surface-hover/80"
        style={{ clipPath: 'inset(0 0 50% 0)' }}
      >
        <span className="text-[26px] font-black tracking-tight text-text-primary select-none">{value}</span>
      </div>
      {/* Bottom half - current value */}
      <div
        className="absolute inset-0 flex items-center justify-center overflow-hidden rounded-b-xl bg-gradient-to-t from-surface to-surface-hover/60"
        style={{ clipPath: 'inset(50% 0 0 0)' }}
      >
        <span className="text-[26px] font-black tracking-tight text-text-primary select-none">{value}</span>
      </div>

      {/* ── Flip animation layers (only while flipping) ── */}
      {isFlipping && (
        <>
          {/* Top flap - old value flipping down */}
          <div
            key={`top-${flipKey}`}
            className="flip-top-old absolute inset-0 flex items-center justify-center overflow-hidden rounded-t-xl bg-gradient-to-b from-surface to-surface-hover/80"
            style={{ clipPath: 'inset(0 0 50% 0)', zIndex: 10 }}
          >
            <span className="text-[26px] font-black tracking-tight text-text-primary select-none">{prevValue}</span>
          </div>
          {/* Bottom flap - new value flipping up */}
          <div
            key={`bot-${flipKey}`}
            className="flip-bottom-new absolute inset-0 flex items-center justify-center overflow-hidden rounded-b-xl bg-gradient-to-t from-surface to-surface-hover/60"
            style={{ clipPath: 'inset(50% 0 0 0)', zIndex: 10 }}
          >
            <span className="text-[26px] font-black tracking-tight text-text-primary select-none">{value}</span>
          </div>
          {/* Glow flash */}
          <div
            className="flip-glow absolute inset-0 rounded-xl opacity-0 pointer-events-none"
            style={{
              zIndex: 15,
              background: 'radial-gradient(ellipse at center, color-mix(in srgb, var(--color-primary) 25%, transparent), transparent 70%)',
            }}
          />
        </>
      )}

      {/* Center divider line */}
      <div
        className="absolute inset-x-0 pointer-events-none"
        style={{ top: '50%', height: 1, background: 'color-mix(in srgb, var(--color-border) 60%, transparent)', zIndex: 20, transform: 'translateY(-0.5px)' }}
      />
    </div>
  )
}

function FlipClockGroup({ value, label }: { value: number; label: string }) {
  const [displayValue, setDisplayValue] = useState(String(value).padStart(2, '0'))
  const prevValueRef = useRef(displayValue)
  const flipKeyRef = useRef(0)

  useEffect(() => {
    const newVal = String(value).padStart(2, '0')
    if (newVal !== displayValue) {
      prevValueRef.current = displayValue
      flipKeyRef.current += 1
      setDisplayValue(newVal)
    }
  }, [value, displayValue])

  const digits = displayValue.split('')
  const prevDigits = prevValueRef.current.split('')

  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="flex items-center gap-[3px]">
        {digits.map((digit, i) => (
          <FlipDigit
            key={i}
            value={digit}
            prevValue={prevDigits[i] || digit}
            flipKey={flipKeyRef.current}
          />
        ))}
      </div>
      <span className="text-[9px] font-extrabold uppercase tracking-[0.2em] text-text-muted">
        {label}
      </span>
    </div>
  )
}

function FlipClockSeparator() {
  const reducedMotion = useReducedMotion()
  return (
    <div className="flex flex-col items-center gap-1.5 pb-4">
      <motion.div
        animate={applyMotionPreference(reducedMotion, { opacity: [1, 0.2, 1] }, { opacity: [1] })}
        transition={applyMotionPreference(reducedMotion, { duration: 1, repeat: Infinity, ease: 'easeInOut' }, { duration: 0, repeat: 0 })}
        className="flex flex-col gap-1.5"
      >
        <div className="w-1.5 h-1.5 rounded-full bg-primary shadow-glow-primary" />
        <div className="w-1.5 h-1.5 rounded-full bg-primary shadow-glow-primary" />
      </motion.div>
    </div>
  )
}

export function CountdownWidget({
  lockAt,
  title,
  labels = COURSEWORK_LABELS,
  details,
  action,
}: {
  lockAt: string
  title: string
  labels?: CountdownLabels
  /** Extra lines under the date (e.g. venue). */
  details?: ReactNode
  /** A button or link shown beside the clock. */
  action?: ReactNode
}) {
  const reducedMotion = useReducedMotion()
  const [timeLeft, setTimeLeft] = useState<{ days: number; hours: number; minutes: number; seconds: number } | null>(null)

  useEffect(() => {
    function calculate() {
      const diff = new Date(lockAt).getTime() - Date.now()
      if (diff <= 0) {
        setTimeLeft({ days: 0, hours: 0, minutes: 0, seconds: 0 })
        return
      }
      const days = Math.floor(diff / (1000 * 60 * 60 * 24))
      const hours = Math.floor((diff / (1000 * 60 * 60)) % 24)
      const minutes = Math.floor((diff / 1000 / 60) % 60)
      const seconds = Math.floor((diff / 1000) % 60)
      setTimeLeft({ days, hours, minutes, seconds })
    }

    calculate()
    const timer = setInterval(calculate, 1000)
    return () => clearInterval(timer)
  }, [lockAt])

  if (!timeLeft) return null

  const isExpired = timeLeft.days === 0 && timeLeft.hours === 0 && timeLeft.minutes === 0 && timeLeft.seconds === 0
  const totalSecondsLeft = timeLeft.days * 86400 + timeLeft.hours * 3600 + timeLeft.minutes * 60 + timeLeft.seconds
  const isUrgent = totalSecondsLeft > 0 && totalSecondsLeft < 3600 // less than 1 hour
  const isWarning = totalSecondsLeft > 0 && totalSecondsLeft < 86400 // less than 1 day

  const urgencyBorder = isExpired
    ? 'border-danger/40'
    : isUrgent
    ? 'border-danger/40'
    : isWarning
    ? 'border-warning/30'
    : 'border-primary/30'

  const urgencyGlow = isExpired
    ? 'shadow-glow-rose'
    : isUrgent
    ? 'shadow-glow-rose'
    : isWarning
    ? ''
    : ''

  return (
    <Card className={cn('relative overflow-hidden bg-surface/90 shadow-xl backdrop-blur-xl', urgencyBorder, urgencyGlow)}>
      {/* Ambient background glow */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: isUrgent
            ? 'radial-gradient(circle at 80% 20%, color-mix(in srgb, var(--color-danger) 12%, transparent), transparent 50%)'
            : isWarning
            ? 'radial-gradient(circle at 80% 20%, color-mix(in srgb, var(--color-warning) 10%, transparent), transparent 50%)'
            : 'radial-gradient(circle at 80% 20%, color-mix(in srgb, var(--color-primary) 10%, transparent), transparent 50%)',
        }}
        aria-hidden="true"
      />

      <CardContent className="relative p-5 sm:p-7">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
          {/* Info section */}
          <div className="max-w-xl">
            <div className="flex items-center gap-2">
              <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
                <span className={cn(
                  'animate-ping absolute inline-flex h-full w-full rounded-full opacity-75',
                  isExpired ? 'bg-danger' : isUrgent ? 'bg-danger' : isWarning ? 'bg-warning' : 'bg-primary'
                )} aria-hidden="true"/>
                <span className={cn(
                  'relative inline-flex rounded-full h-2.5 w-2.5',
                  isExpired ? 'bg-danger' : isUrgent ? 'bg-danger' : isWarning ? 'bg-warning' : 'bg-primary'
                )} aria-hidden="true"/>
              </span>
              <p className={cn(
                'text-[11px] font-extrabold uppercase tracking-[0.2em]',
                isExpired ? 'text-danger' : isUrgent ? 'text-danger' : isWarning ? 'text-warning' : 'text-primary'
              )}>
                {isExpired ? labels.expired : isUrgent ? labels.urgent : labels.upcoming}
              </p>
            </div>
            <h3 className="mt-2 text-xl font-extrabold tracking-tight text-text-primary sm:text-2xl">{title}</h3>
            <div className="flex items-center gap-2 mt-1.5">
              <Clock className="h-3.5 w-3.5 text-text-muted" aria-hidden="true" />
              <p className="text-xs font-medium text-text-muted">
                {labels.when} {new Date(lockAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
              </p>
            </div>
            {details}
            {action && <div className="mt-3">{action}</div>}
            {isUrgent && !isExpired && (
              <motion.div
                initial={applyMotionPreference(reducedMotion, { opacity: 0, y: 5 }, {})}
                animate={applyMotionPreference(reducedMotion, { opacity: 1, y: 0 }, {})}
                className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-danger/20 bg-danger/10 px-2.5 py-1 text-[10px] font-bold text-danger"
              >
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                {labels.urgentNote}
              </motion.div>
            )}
          </div>

          {/* Countdown clock */}
          {isExpired ? (
            <motion.div
              initial={applyMotionPreference(reducedMotion, { scale: 0.9, opacity: 0 }, {})}
              animate={applyMotionPreference(reducedMotion, { scale: 1, opacity: 1 }, {})}
              className="inline-flex items-center self-start gap-2 rounded-2xl border border-danger/20 bg-danger-light px-5 py-3 text-sm font-bold text-danger"
            >
              <AlertTriangle className="h-4 w-4" />
              {labels.expired}
            </motion.div>
          ) : (
            <div className="flex items-center gap-2 sm:gap-3">
              <FlipClockGroup value={timeLeft.days} label="Days" />
              <FlipClockSeparator />
              <FlipClockGroup value={timeLeft.hours} label="Hours" />
              <FlipClockSeparator />
              <FlipClockGroup value={timeLeft.minutes} label="Min" />
              <FlipClockSeparator />
              <FlipClockGroup value={timeLeft.seconds} label="Sec" />
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

