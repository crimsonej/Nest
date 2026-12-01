'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useToast } from '@/hooks/useToast'

export interface AccountPause {
  user_id: string
  paused_by: string | null
  paused_at: string
  paused_by_user?: { full_name: string | null } | null
}

interface PausableStudent {
  id: string
  full_name?: string | null
}

/** Loads which students are paused and lets staff pause or unpause them. */
export function useAccountPauses() {
  const supabase = useMemo(() => createClient(), [])
  const toast = useToast()
  const [pauses, setPauses] = useState<Map<string, AccountPause>>(new Map())
  const [busyId, setBusyId] = useState<string | null>(null)
  // Students the signed-in user may pause (decided by the database: coordinators and admins any
  // student, lecturers their unit's students, selected coordinators their units' students).
  const [allowed, setAllowed] = useState<Set<string>>(new Set())

  const load = useCallback(async () => {
    const [{ data }, { data: ids }] = await Promise.all([
      supabase.from('account_pauses').select('user_id, paused_by, paused_at, paused_by_user:users!account_pauses_paused_by_fkey(full_name)'),
      supabase.rpc('pausable_student_ids'),
    ])
    setPauses(new Map(((data as unknown as AccountPause[]) || []).map((row) => [row.user_id, row])))
    setAllowed(new Set(((ids as unknown as string[]) || []).map(String)))
  }, [supabase])

  useEffect(() => {
    load()
  }, [load])

  const toggle = useCallback(
    async (student: PausableStudent) => {
      const name = student.full_name || 'this student'
      const paused = pauses.has(student.id)
      if (paused) {
        if (!window.confirm(`Unpause ${name}'s account? They will be able to use Nest again straight away.`)) return
      } else if (!window.confirm(`Pause ${name}'s account? Until you unpause it they will only see "Account temporarily paused". They will not be told who paused it or why.`)) {
        return
      }

      setBusyId(student.id)
      const { data: auth } = await supabase.auth.getUser()
      const { data: changed, error } = paused
        ? await supabase.from('account_pauses').delete().eq('user_id', student.id).select('user_id')
        : await supabase.from('account_pauses').insert({ user_id: student.id, paused_by: auth.user?.id }).select('user_id')
      setBusyId(null)

      if (error || !changed?.length) {
        const denied = !error || /row-level security|permission/i.test(error.message)
        toast.error(denied ? 'You are not allowed to pause this account.' : error?.message || 'Could not change the account.')
        return
      }
      toast.success(paused ? `${name}'s account is active again` : `${name}'s account is paused`)
      await load()
    },
    [load, pauses, supabase, toast]
  )

  return { pauses, isPaused: (id: string) => pauses.has(id), canPause: (id: string) => allowed.has(id), toggle, busyId, reload: load }
}
