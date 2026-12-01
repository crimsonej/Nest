// Who is calling a staff API route, and which faculty they belong to.
// Coordinators may be stored with role "coordinator" or as students with status "coordinator".

type ServerClient = Awaited<ReturnType<typeof import('@/lib/supabase/server').createClient>>

export interface StaffContext {
  id: string
  isAdmin: boolean
  isCoordinator: boolean
  isLecturer: boolean
  facultyId: string | null
  university: string | null
}

export async function getStaffContext(client: ServerClient): Promise<StaffContext | null> {
  const { data: { user } } = await client.auth.getUser()
  if (!user) return null
  const { data: profile } = await client
    .from('users')
    .select('id, role, status, faculty_id, university')
    .eq('id', user.id)
    .maybeSingle()
  if (!profile) return null
  const isAdmin = profile.role === 'admin' || profile.status === 'admin'
  const isCoordinator = isAdmin || profile.role === 'coordinator' || profile.status === 'coordinator'
  const isLecturer = profile.role === 'lecturer'
  return {
    id: profile.id,
    isAdmin,
    isCoordinator,
    isLecturer,
    facultyId: profile.faculty_id || null,
    university: profile.university || null,
  }
}
