'use client'

import Link from 'next/link'
import { Users, BookOpen, Target, ArrowRight, Plus, Check, AlertCircle } from 'lucide-react'
import { Card, CardHeader, CardTitle, CardContent } from '../ui/Card'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'
import { useAuth } from '@/hooks/useAuth'
import { createClient } from '@/lib/supabase/client'
import { useEffect, useState } from 'react'
import { readScreenCache, screenKey, writeScreenCache } from '@/lib/screen-cache'
import { motion } from 'framer-motion'
import { useReducedMotion, applyMotionPreference } from '@/lib/animation'
import { MetricCard } from '../ui/MetricCard'
import { ErrorBanner } from '../ui/ErrorBanner'
import { EmptyState } from '../ui/EmptyState'
import { getStudentCourseUnitIds } from '@/lib/faculty-access'
import { CountdownWidget } from '@/components/shared/CountdownWidget'
import { givenName } from '@/lib/given-name'
import { ExamCountdown, nextExam } from '@/components/exam-prep/ExamCountdown'
import type { ExamBank } from '@/lib/exam-prep'
import { reportStudentQuery } from '@/lib/student-query-diagnostics'


/* ────────────────────────────────────────
   Loading Skeleton
   ──────────────────────────────────────── */

function DashboardSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      {/* Header skeleton */}
      <div className="rounded-3xl border border-border/40 bg-surface/60 p-6 sm:p-8">
        <div className="h-3 bg-border/30 rounded-full w-48 mb-4" />
        <div className="h-8 bg-border/30 rounded-xl w-72 mb-2" />
        <div className="h-4 bg-border/20 rounded-lg w-96 max-w-full" />
      </div>

      {/* Countdown skeleton */}
      <div className="rounded-3xl border border-border/40 bg-surface/60 p-6">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-5">
          <div className="space-y-2">
            <div className="h-3 bg-border/30 rounded-full w-24" />
            <div className="h-6 bg-border/30 rounded-xl w-64" />
            <div className="h-3 bg-border/20 rounded-lg w-40" />
          </div>
          <div className="flex gap-3">
            {[1, 2, 3, 4].map(i => (
              <div key={i} className="flex flex-col items-center gap-2">
                <div className="flex gap-1">
                  <div className="w-[38px] h-[52px] sm:w-[52px] sm:h-[68px] rounded-xl bg-border/20" />
                  <div className="w-[38px] h-[52px] sm:w-[52px] sm:h-[68px] rounded-xl bg-border/20" />
                </div>
                <div className="h-2 w-8 bg-border/20 rounded" />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Metrics skeleton */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {[1, 2, 3].map(i => (
          <div key={i} className="rounded-3xl border border-border/40 bg-surface/60 p-6">
            <div className="flex items-start justify-between">
              <div className="space-y-3">
                <div className="h-3 bg-border/30 rounded-full w-32" />
                <div className="h-9 bg-border/30 rounded-xl w-16" />
              </div>
              <div className="h-12 w-12 rounded-2xl bg-border/20" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ────────────────────────────────────────
   Main Dashboard
   ──────────────────────────────────────── */

export function StudentDashboard() {
  const { user } = useAuth()
  const supabase = createClient()
  const [metrics, setMetrics] = useState({
    myGroups: 0,
    registeredCourseUnits: 0,
    activeTasks: 0,
  })
  const [loading, setLoading] = useState(true)
  const [dataError, setDataError] = useState('')
  const [recentGroups, setRecentGroups] = useState<any[]>([])
  const [recentTasks, setRecentTasks] = useState<any[]>([])
  const [nearestCoursework, setNearestCoursework] = useState<any>(null)
  const [upcomingExam, setUpcomingExam] = useState<ExamBank | null>(null)

  // The soonest exam among the question banks this student can use.
  useEffect(() => {
    if (!user) return
    supabase
      .from('exam_banks')
      .select('id, title, exam_at, exam_venue, exam_duration_minutes, course_unit:course_units(code, name)')
      .eq('is_published', true)
      .not('exam_at', 'is', null)
      .gte('exam_at', new Date(Date.now() - 10 * 60 * 60 * 1000).toISOString())
      .order('exam_at')
      .limit(10)
      .then(({ data }) => setUpcomingExam(nextExam(((data as unknown) as ExamBank[]) || [])))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])
  const [allCourseUnits, setAllCourseUnits] = useState<any[]>([])
  const [myCourseUnitIds, setMyCourseUnitIds] = useState<string[]>([])
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [dataVersion, setDataVersion] = useState(0)
  const [pendingUnitId, setPendingUnitId] = useState<string | null>(null)
  const [enrollmentError, setEnrollmentError] = useState<string | null>(null)
  const [selectedGroup, setSelectedGroup] = useState<any>(null)
  const [groupModalOpen, setGroupModalOpen] = useState(false)

  useEffect(() => {
    if (!user?.id) return
    // Show the last dashboard straight away, then refresh it.
    const cached = readScreenCache<any>(screenKey('student-dashboard', user.id))
    if (cached) {
      setMetrics(cached.metrics)
      setRecentGroups(cached.recentGroups)
      setRecentTasks(cached.recentTasks)
      setAllCourseUnits(cached.allCourseUnits)
      setMyCourseUnitIds(cached.myCourseUnitIds)
      setNearestCoursework(cached.nearestCoursework)
      setLoading(false)
    }
  }, [user?.id])

  useEffect(() => {
    async function fetchData() {
      if (!user) return

      try {
        const allowedCourseUnitIds = await getStudentCourseUnitIds(supabase, user)
        const courseUnitFilter = allowedCourseUnitIds.length
          ? allowedCourseUnitIds
          : ['00000000-0000-0000-0000-000000000000']
        const [groupsRes, tasksRes, enrollmentsRes, cwRes, allUnitsRes] = await Promise.all([
          supabase
            .from('group_members')
            .select(`group:groups!inner(
              id, name, status, description, max_members,
              leader:users!groups_leader_id_fkey(id, full_name, email, whatsapp_phone),
              member_count:group_members(count),
              coursework:courseworks(title, course_unit_id, course_unit:course_units(code, name))
            )`)
            .eq('user_id', user.id)
            .in('groups.status', ['forming', 'active']),
          supabase
            .from('tasks')
            .select('*')
            .eq('user_id', user.id)
            .order('created_at', { ascending: false })
            .limit(10),
          supabase
            .from('student_course_units')
            .select('course_unit_id')
            .eq('user_id', user.id)
            .eq('status', 'active'),
          supabase
            .from('courseworks')
            .select('*, course_unit:course_units(name, code)')
            .eq('is_published', true)
            .in('course_unit_id', courseUnitFilter)
            .order('lock_at', { ascending: true }),
          supabase.from('course_units').select('*').eq('is_active', true).in('id', courseUnitFilter),

        ])

        reportStudentQuery('student group memberships', { user_id: 'authenticated profile id', group_status: 'forming or active' }, groupsRes.data, groupsRes.error)
        reportStudentQuery('student tasks', { user_id: 'authenticated profile id', order: 'created_at desc', limit: 10 }, tasksRes.data, tasksRes.error)
        reportStudentQuery('student enrollments', { user_id: 'authenticated profile id', status: 'active' }, enrollmentsRes.data, enrollmentsRes.error)
        reportStudentQuery('published coursework', { is_published: true, course_unit_id_count: allowedCourseUnitIds.length }, cwRes.data, cwRes.error)
        reportStudentQuery('active course units', { is_active: true, id_filter_count: allowedCourseUnitIds.length }, allUnitsRes.data, allUnitsRes.error)
        const queryError = groupsRes.error || tasksRes.error || enrollmentsRes.error || cwRes.error || allUnitsRes.error
        if (queryError) throw queryError

        const allowedIds = new Set(allowedCourseUnitIds)
        const groups = (groupsRes.data || []).filter((row: any) => allowedIds.has(row.group?.coursework?.course_unit_id))
        reportStudentQuery('student groups after faculty course-unit filter', {
          membership_row_count: (groupsRes.data || []).length,
          allowed_course_unit_count: allowedCourseUnitIds.length,
        }, groups, null)
        const tasks = tasksRes.data || []
        const enrolledIds = Array.from(new Set((enrollmentsRes.data || [])
          .map((e: any) => e.course_unit_id)
          .filter((id: string) => id && allowedIds.has(id))))
        reportStudentQuery('enrollments after faculty course-unit filter', {
          active_enrollment_row_count: (enrollmentsRes.data || []).length,
          allowed_course_unit_count: allowedCourseUnitIds.length,
        }, enrolledIds, null)

        // Show all faculty-accessible coursework for the countdown,
        // not just enrolled ones (so new students still see deadlines)
        const allCourseworks = cwRes.data || []
        const enrolledCourseworks = allCourseworks.filter((coursework: any) => {
          if (!coursework.course_unit_id) return true
          return enrolledIds.includes(coursework.course_unit_id)
        })
        // Use enrolled coursework if any, otherwise fall back to all accessible
        const relevantCourseworks = enrolledCourseworks.length > 0 ? enrolledCourseworks : allCourseworks

        reportStudentQuery('coursework for countdown', {
          published_coursework_count: allCourseworks.length,
          enrolled_filtered_count: enrolledCourseworks.length,
          using_all_fallback: enrolledCourseworks.length === 0,
        }, relevantCourseworks, null)
        reportStudentQuery('active task metric', { task_count: tasks.length, status: 'active' }, tasks.filter((task: { status: string }) => task.status !== 'completed' && task.status !== 'submitted'), null)

        const nextMetrics = {
          myGroups: groups.length,
          registeredCourseUnits: enrolledIds.length,
          activeTasks: tasks.filter((t: { status: string }) => t.status !== 'completed' && t.status !== 'submitted').length,
        }
        setMetrics(nextMetrics)

        setRecentGroups(groups.slice(0, 5))
        setRecentTasks(tasks.slice(0, 5))
        setAllCourseUnits(allUnitsRes.data || [])
        setMyCourseUnitIds(enrolledIds)

        const activeCw = relevantCourseworks.find((coursework: any) => coursework.lock_at && new Date(coursework.lock_at) > new Date())
        setNearestCoursework(activeCw || relevantCourseworks[0] || null)
        writeScreenCache(screenKey('student-dashboard', user.id), {
          metrics: nextMetrics,
          recentGroups: groups.slice(0, 5),
          recentTasks: tasks.slice(0, 5),
          allCourseUnits: allUnitsRes.data || [],
          myCourseUnitIds: enrolledIds,
          nearestCoursework: activeCw || relevantCourseworks[0] || null,
        })
      } catch (error) {
        console.error('[student-data][temporary] Dashboard load failed', {
          errorName: error instanceof Error ? error.name : 'unknown',
        })
        setDataError('We couldn’t load your dashboard. Check your connection and try again.')
      } finally {
        setLoading(false)
      }
    }

    fetchData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, dataVersion])

  async function toggleCourseUnitEnrollment(unitId: string) {
    if (!user || pendingUnitId) return
    const isEnrolled = myCourseUnitIds.includes(unitId)
    setPendingUnitId(unitId)
    setEnrollmentError(null)

    try {
      if (isEnrolled) {
        const { error } = await supabase.from('student_course_units').delete().eq('user_id', user.id).eq('course_unit_id', unitId)
        if (error) throw error
        setMyCourseUnitIds((prev) => prev.filter((id) => id !== unitId))
      } else {
        const { error } = await supabase.from('student_course_units').insert({ user_id: user.id, course_unit_id: unitId, status: 'active' })
        if (error) throw error
        setMyCourseUnitIds((prev) => [...prev, unitId])
      }
      setDataVersion((v) => v + 1)
    } catch (err) {
      console.error('Failed to toggle course unit enrollment:', err)
      setEnrollmentError(isEnrolled ? 'Couldn’t remove that course unit. Please try again.' : 'Couldn’t register that course unit. Please try again.')
    } finally {
      setPendingUnitId(null)
    }
  }

  const reducedMotion = useReducedMotion()

  if (loading) {
    return <DashboardSkeleton />
  }

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: applyMotionPreference(reducedMotion, { staggerChildren: 0.1 }, { staggerChildren: 0 })
    },
  }

  const itemVariants = {
    hidden: applyMotionPreference(reducedMotion, { opacity: 0, y: 15 }, { opacity: 0 }),
    visible: applyMotionPreference(reducedMotion, { opacity: 1, y: 0, transition: { duration: 0.4 } }, { opacity: 1, y: 0 }),
  }

  return (
    <motion.div variants={containerVariants} initial="hidden" animate="visible" className="space-y-6">
      {dataError && (
        <ErrorBanner
          title="Dashboard unavailable"
          message={dataError}
          onRetry={() => {
            setDataError('')
            setDataVersion((v) => v + 1)
          }}
        />
      )}

      {/* Header Banner */}
      <motion.div
        variants={itemVariants}
        className="workspace-dashboard-hero rounded-2xl p-6 sm:p-8"
      >
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between z-10">
          <div>
            <div className="workspace-hero-eyebrow mb-3 inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-[11px] font-bold backdrop-blur-md">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-60" aria-hidden="true"></span>
                <span className="relative inline-flex h-2 w-2 rounded-full bg-white" aria-hidden="true"></span>
              </span>
              <span>Student Workspace · Ndejje University</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-4xl">
              {givenName(user?.full_name) ? `Welcome back, ${givenName(user?.full_name)}` : 'Welcome back!'}
            </h1>
            <p className="workspace-hero-copy mt-2 max-w-xl text-xs font-medium sm:text-sm">
              Track active coursework deadlines, manage project group tasks, and monitor your academic progress.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button variant="outline" size="sm" onClick={() => setIsModalOpen(true)} className="border-white/35 bg-white/10 text-white hover:border-white/70 hover:bg-white/15">
              <BookOpen className="h-4 w-4" aria-hidden="true" />
              Course Units ({myCourseUnitIds.length})
            </Button>
            <Link
              href="/student/coursework"
              className="workspace-dashboard-action-primary inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold shadow-md transition hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Browse Coursework
            </Link>
          </div>
        </div>
      </motion.div>

      {nearestCoursework && nearestCoursework.lock_at && (
        <motion.div variants={itemVariants}>
          <CountdownWidget lockAt={nearestCoursework.lock_at} title={`${nearestCoursework.course_unit?.code || 'Course'} - ${nearestCoursework.title}`} />
        </motion.div>
      )}

      {upcomingExam && (
        <motion.div variants={itemVariants}>
          <ExamCountdown bank={upcomingExam} showPractiseLink />
        </motion.div>
      )}

      {/* Metric Cards Grid */}
      <motion.div variants={itemVariants} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <MetricCard title="My Active Groups" value={metrics.myGroups} icon={<Users className="h-6 w-6" />} color="primary" />
        <MetricCard title="Registered Course Units" value={metrics.registeredCourseUnits} icon={<BookOpen className="h-6 w-6" />} color="primary" onClick={() => setIsModalOpen(true)} />
        <MetricCard title="Active Tasks" value={metrics.activeTasks} icon={<Target className="h-6 w-6" />} color="warning" />
      </motion.div>

      {/* Lists Grid */}
      <motion.div variants={itemVariants} className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between px-6 py-4">
            <CardTitle>My Groups</CardTitle>
            <Link href="/student/groups" className="flex items-center gap-1 text-xs font-bold text-primary hover:underline">
              View all <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </CardHeader>
          <CardContent className="px-6 py-4">
            {recentGroups.length === 0 ? (
              <EmptyState
                icon={Users}
                title="You haven't joined any groups yet"
                description="Browse coursework to find or create a project group."
                action={{ label: 'Browse coursework', href: '/student/coursework' }}
              />
            ) : (
              <div className="space-y-3">
                {recentGroups.map(({ group }) => {
                  const memberCount = Array.isArray(group.member_count) && group.member_count[0]?.count != null
                    ? group.member_count[0].count
                    : 0;
                  return (
                    <button
                      type="button"
                      key={group.id}
                      onClick={() => {
                        setSelectedGroup({ ...group, _memberCount: memberCount });
                        setGroupModalOpen(true);
                      }}
                      aria-label={`View details for ${group.name}`}
                      className="flex w-full items-center justify-between gap-3 rounded-2xl border border-border/60 bg-surface/80 p-3.5 text-left shadow-xs transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <div className="flex items-center gap-3">
                        <div className="h-10 w-10 rounded-xl bg-primary-light flex items-center justify-center text-primary font-bold">
                          <Users className="h-5 w-5" aria-hidden="true" />
                        </div>
                        <div>
                          <p className="font-bold text-sm text-text-primary">{group.name}</p>
                          <p className="text-xs text-text-muted mt-0.5">
                            {group.coursework?.course_unit?.code} - {group.coursework?.title}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold text-text-muted">
                          {memberCount}/{group.max_members || '?'}
                        </span>
                        <Badge variant={group.status === 'active' ? 'success' : 'warning'} dot>
                          {group.status}
                        </Badge>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between px-6 py-4">
            <CardTitle>Recent Tasks</CardTitle>
            <Link href="/student/tasks" className="flex items-center gap-1 text-xs font-bold text-primary hover:underline">
              View all <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </CardHeader>
          <CardContent className="px-6 py-4">
            {recentTasks.length === 0 ? (
              <EmptyState
                icon={Target}
                title="No tasks yet"
                description="Create tasks to track your coursework progress."
                action={{ label: 'Add a task', href: '/student/tasks' }}
              />
            ) : (
              <div className="space-y-3">
                {recentTasks.map((task) => (
                  <div key={task.id} className="flex items-center justify-between gap-3 rounded-2xl border border-border/60 bg-surface/80 p-3.5 shadow-xs hover:border-primary/40 transition-colors">
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-xl bg-primary-light flex items-center justify-center text-primary font-bold">
                        <Target className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div>
                        <p className="font-bold text-sm text-text-primary">{task.title}</p>
                        <p className="text-xs text-text-muted mt-0.5">
                          {task.coursework_id ? 'Coursework task' : 'Personal task'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={task.status === 'completed' || task.status === 'submitted' ? 'success' : task.status === 'in_progress' ? 'primary' : 'secondary'}>
                        {task.status.replace('_', ' ')}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </motion.div>

      {/* Registered Course Units Modal */}
      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="Registered Course Units" size="lg">
        <div className="space-y-4 pt-2">
          <p className="text-xs text-text-secondary leading-relaxed">
            Select or remove course units you are taking this semester. Group discovery and coursework deadlines will be tailored to these selections.
          </p>

          {enrollmentError && (
            <p role="alert" className="flex items-center gap-2 rounded-xl border border-danger/30 bg-danger-light/60 px-3 py-2 text-xs font-semibold text-danger">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {enrollmentError}
            </p>
          )}

          <div className="max-h-96 space-y-3 overflow-y-auto pr-1 scrollbar-thin">
            {allCourseUnits.length === 0 && (
              <EmptyState icon={BookOpen} title="No course units available" description="Your faculty hasn't published any course units yet." />
            )}
            {allCourseUnits.map((unit) => {
              const isEnrolled = myCourseUnitIds.includes(unit.id)
              return (
                <div key={unit.id} className="flex items-center justify-between rounded-2xl border border-border/70 bg-surface p-4 shadow-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-primary text-sm">{unit.code}</span>
                      <span className="font-bold text-text-primary text-sm">{unit.name}</span>
                    </div>
                    <p className="text-xs text-text-muted mt-0.5">{unit.description || 'Ndejje University Course Unit'}</p>
                  </div>

                  <Button
                    size="sm"
                    variant={isEnrolled ? 'outline' : 'primary'}
                    onClick={() => toggleCourseUnitEnrollment(unit.id)}
                    loading={pendingUnitId === unit.id}
                    disabled={Boolean(pendingUnitId) && pendingUnitId !== unit.id}
                    aria-label={`${isEnrolled ? 'Remove' : 'Register'} ${unit.code} ${unit.name}`}
                  >
                    {pendingUnitId === unit.id ? (
                      isEnrolled ? 'Removing…' : 'Registering…'
                    ) : isEnrolled ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                        Registered
                      </>
                    ) : (
                      <>
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        Register
                      </>
                    )}
                  </Button>
                </div>
              )
            })}
          </div>

          <div className="flex justify-end pt-3 border-t border-border/60">
            <Button onClick={() => setIsModalOpen(false)}>Done</Button>
          </div>
        </div>
      </Modal>
      {/* Group Details Modal */}
      <Modal isOpen={groupModalOpen} onClose={() => {
        setGroupModalOpen(false)
        setSelectedGroup(null)
      }} title={`Group: ${selectedGroup?.name}`} size="lg">
        <div className="space-y-4">
          <div className="flex items-start gap-4">
            <div className="h-12 w-12 shrink-0 rounded-xl bg-primary-light flex items-center justify-center text-primary font-bold">
              <Users className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl font-bold text-text-primary">{selectedGroup?.name}</h2>
              <p className="mt-1 text-xs text-text-muted">
                {selectedGroup?.coursework?.course_unit?.code} - {selectedGroup?.coursework?.title}
              </p>

              <div className="mt-3 grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-border/70 bg-surface-hover/40 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Status</p>
                  <div className="mt-1">
                    <Badge variant={selectedGroup?.status === 'active' ? 'success' : 'warning'} dot>
                      {selectedGroup?.status}
                    </Badge>
                  </div>
                </div>
                <div className="rounded-xl border border-border/70 bg-surface-hover/40 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Members</p>
                  <p className="mt-1 text-lg font-black text-text-primary">
                    {selectedGroup?._memberCount ?? 0}
                    <span className="text-sm font-semibold text-text-muted"> / {selectedGroup?.max_members || '—'}</span>
                  </p>
                </div>
              </div>

              <div className="mt-3 rounded-xl border border-border/70 bg-surface-hover/40 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Group Leader</p>
                <p className="mt-1 text-sm font-semibold text-text-primary">
                  {selectedGroup?.leader?.full_name || 'Not assigned'}
                </p>
                {selectedGroup?.leader?.whatsapp_phone && (
                  <p className="text-xs text-text-muted mt-0.5">{selectedGroup.leader.whatsapp_phone}</p>
                )}
              </div>

              {selectedGroup?.description && (
                <div className="mt-3 p-3 rounded-xl border border-border/70 bg-surface-hover/40">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Description</p>
                  <p className="mt-1 text-sm text-text-primary">{selectedGroup?.description}</p>
                </div>
              )}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-border/60">
            <Button variant="outline" onClick={() => {
              setGroupModalOpen(false)
              setSelectedGroup(null)
            }}>Close</Button>
            {selectedGroup?.leader?.id === user?.id && (
              <Link href="/student/groups">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    setGroupModalOpen(false)
                    setSelectedGroup(null)
                  }}
                >
                  Manage Members
                </Button>
              </Link>
            )}
          </div>
        </div>
      </Modal>
    </motion.div>
  )
}