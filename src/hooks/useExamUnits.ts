'use client'

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useAuth } from '@/hooks/useAuth'
import { getStudentCourseUnitIds } from '@/lib/faculty-access'
import type { UnitOption } from '@/lib/exam-prep'

export type ExamRole = 'student' | 'lecturer' | 'coordinator' | 'admin'

/**
 * Course units the current user works with in Exam Prep:
 * - student: units they are actively enrolled in
 * - lecturer: units assigned to them
 * - coordinator: active units in their faculty (all active units if none is set)
 * - admin: all active units
 */
export function useExamUnits(role: ExamRole) {
  const { user } = useAuth()
  const supabase = useMemo(() => createClient(), [])
  const [units, setUnits] = useState<UnitOption[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!user) return
    let cancelled = false

    async function load() {
      setLoading(true)
      setError('')
      try {
        let result: UnitOption[] = []

        if (role === 'student') {
          const { data, error } = await supabase
            .from('student_course_units')
            .select('course_unit:course_units(id, code, name)')
            .eq('user_id', user!.id)
            .eq('status', 'active')
          if (error) throw error
          result = (data || []).map((row: any) => row.course_unit).filter(Boolean)
        } else if (role === 'lecturer') {
          const [assigned, legacy] = await Promise.all([
            supabase.from('course_units').select('id, code, name').eq('lecturer_id', user!.id),
            supabase.from('lecturers').select('course_unit:course_units(id, code, name)').eq('id', user!.id).maybeSingle(),
          ])
          if (assigned.error) throw assigned.error
          result = [...(assigned.data || [])]
          const legacyUnit = (legacy.data as any)?.course_unit
          if (legacyUnit && !result.some((unit) => unit.id === legacyUnit.id)) result.push(legacyUnit)
        } else {
          const scopedIds = role === 'coordinator' ? await getStudentCourseUnitIds(supabase, user!).catch(() => []) : []
          let query = supabase.from('course_units').select('id, code, name').eq('is_active', true)
          if (scopedIds.length) query = query.in('id', scopedIds)
          const { data, error } = await query.order('code').limit(2000)
          if (error) throw error
          result = data || []
        }

        const unique = Array.from(new Map(result.map((unit) => [unit.id, unit])).values())
        unique.sort((a, b) => a.code.localeCompare(b.code))
        if (!cancelled) setUnits(unique)
      } catch {
        if (!cancelled) {
          setUnits([])
          setError('Could not load your course units.')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    load()
    return () => {
      cancelled = true
    }
  }, [role, supabase, user])

  return { units, loading, error }
}
