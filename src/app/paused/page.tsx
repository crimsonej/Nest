import type { Metadata } from 'next'

export const metadata: Metadata = { title: 'Account temporarily paused' }
export const dynamic = 'force-static'

export default function PausedPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-6">
      <h1 className="text-center text-2xl font-bold text-text-primary sm:text-3xl">Account temporarily paused</h1>
    </main>
  )
}
