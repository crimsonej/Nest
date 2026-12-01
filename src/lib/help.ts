export interface HelpFile {
  id: string
  article_id: string
  file_path: string
  file_name: string
  mime_type: string | null
  size_bytes: number | null
  created_at: string
}

export interface HelpArticle {
  id: string
  section_id: string
  title: string
  summary: string | null
  body: string
  platforms: string[]
  sort_order: number
  is_published: boolean
  updated_at: string
  files?: HelpFile[]
}

export interface HelpSection {
  id: string
  title: string
  description: string | null
  icon: string
  sort_order: number
  is_published: boolean
}

export const HELP_BUCKET = 'help-files'
export const HELP_MAX_FILE_BYTES = 50 * 1024 * 1024

/** Devices an article can be marked for. Articles with none apply to everyone. */
export const HELP_PLATFORMS: { id: string; label: string; short: string }[] = [
  { id: 'windows-11-new', label: 'Windows 11 24H2 / 25H2', short: 'Win 11 24H2+' },
  { id: 'windows-11-old', label: 'Windows 11 23H2 or older', short: 'Win 11 ≤23H2' },
  { id: 'windows-10', label: 'Windows 10', short: 'Win 10' },
  { id: 'windows-7-8', label: 'Windows 7 / 8.1', short: 'Win 7/8' },
  { id: 'mac-intel', label: 'MacBook (Intel, 2020 and older)', short: 'Mac Intel' },
  { id: 'mac-apple-silicon', label: 'MacBook (Apple M1, M2, M3, M4)', short: 'Mac M-chip' },
  { id: 'linux', label: 'Linux', short: 'Linux' },
]

export const HELP_ICONS = ['book', 'flask', 'wrench', 'monitor', 'life-buoy', 'file'] as const

/** Older articles were tagged just "windows-11"; they count for both Windows 11 groups. */
export function articleMatchesPlatform(platforms: string[], platform: string) {
  if (platforms.includes(platform)) return true
  return platform.startsWith('windows-11') && platforms.includes('windows-11')
}

export function platformLabel(id: string, short = false) {
  if (id === 'windows-11') return short ? 'Win 11' : 'Windows 11'
  const found = HELP_PLATFORMS.find((platform) => platform.id === id)
  return found ? (short ? found.short : found.label) : id
}
