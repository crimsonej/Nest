'use client'

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'

/**
 * What the signed-in staff member may work with (decided by the database):
 * admins everything; coordinators their faculty's courses and units plus units shared in;
 * lecturers and selected coordinators their own units.
 */
export interface FacultyScope {
  loading: boolean
  isAdmin: boolean
  facultyId: string | null
  /** Courses of the faculty (all courses for admins). */
  courseIds: Set<string>
  /** Units the person may edit (owned by their faculty). */
  ownedUnitIds: Set<string>
  /** Units the person may run day to day (owned or shared in, or taught). */
  unitIds: Set<string>
  canEditUnit: (unitId: string | null | undefined) => boolean
  canRunUnit: (unitId: string | null | undefined) => boolean
  canEditCourse: (courseId: string | null | undefined) => boolean
}

interface ScopeRow {
  is_admin: boolean
  faculty_id: string | null
  course_ids: string[]
  owned_unit_ids: string[]
  unit_ids: string[]
}

export function useFacultyScope(): FacultyScope {
  const supabase = useMemo(() => createClient(), [])
  const [row, setRow] = useState<ScopeRow | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    supabase.rpc('nest_my_scope').then(({ data }) => {
      if (cancelled) return
      setRow((data as ScopeRow) || null)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [supabase])

  return useMemo(() => {
    const courseIds = new Set(row?.course_ids || [])
    const ownedUnitIds = new Set(row?.owned_unit_ids || [])
    const unitIds = new Set(row?.unit_ids || [])
    const isAdmin = Boolean(row?.is_admin)
    return {
      loading,
      isAdmin,
      facultyId: row?.faculty_id || null,
      courseIds,
      ownedUnitIds,
      unitIds,
      canEditUnit: (id) => Boolean(id) && (isAdmin || ownedUnitIds.has(id as string)),
      canRunUnit: (id) => Boolean(id) && (isAdmin || unitIds.has(id as string)),
      canEditCourse: (id) => Boolean(id) && (isAdmin || courseIds.has(id as string)),
    }
  }, [row, loading])
}
