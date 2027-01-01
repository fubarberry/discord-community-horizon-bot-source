export const CHART_OF_MONTH_TIME_ZONE = 'Europe/Bucharest'
export const DEFAULT_ANNOUNCEMENTS_CHANNEL = '1398304136482656266'
export const DEFAULT_CHART_RELEASES_CHANNEL = '1398471274917003334'
export const DEFAULT_EXCLUDED_AUTHORS = ['Mama Madara#1616115', 'Blushing Boo#573281']
export const BUTTON_ANSWER_LIMIT = 20
export const SELECT_MENU_ANSWER_LIMIT = 25
export const MAX_CHOICES = 3
export const POLL_DURATION_MS = 2 * 24 * 60 * 60 * 1000
/** EasyPoll Reveal at End visibility. Hides counts until the poll closes. See https://easypoll.com/docs/api/poll-visibility/ */
export const REVEAL_AT_END_VISIBILITY = 139810
export const POLL_DUE_HOUR = 23
export const POLL_DUE_MINUTE = 59

export const ANSWER_EMOJIS = [
    '🎵',
    '🎶',
    '⭐',
    '🌟',
    '💫',
    '✨',
    '🔥',
    '🎯',
    '🏆',
    '💎',
    '🌈',
    '🍀',
    '🌸',
    '🌙',
    '☀️',
    '⚡',
    '🎧',
    '🎹',
    '🎸',
    '🥁',
    '🎤',
    '🎼',
    '💜',
    '💙',
    '💚',
] as const

export type VotingMonth = {
    year: number
    month: number
}

export type ChartNomination = {
    name: string
    title: string
    artists: string
    author: string
    url: string
    rating?: number
    announcedAt: number
}

export type PollVotingType = 'Buttons' | 'SelectMenu'

export type EasyPollAnswer = {
    name: string
    emoji: { unicode: string }
}

export type EasyPollCreateBody = {
    guildId: string
    channelId: string
    visibility: number
    votingType: PollVotingType
    question: string
    description: string
    maxChoices: number
    allowVoteRemove: boolean
    endsAt: string
    answers: EasyPollAnswer[]
}

type ZonedParts = {
    year: number
    month: number
    day: number
    hour: number
    minute: number
    second: number
}

const bucharestFormatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: CHART_OF_MONTH_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
})

export const bucharestParts = (date: Date): ZonedParts => {
    const values: Record<string, string> = {}
    for (const part of bucharestFormatter.formatToParts(date)) {
        if (part.type !== 'literal') values[part.type] = part.value
    }
    return {
        year: Number(values.year),
        month: Number(values.month),
        day: Number(values.day),
        hour: Number(values.hour),
        minute: Number(values.minute),
        second: Number(values.second),
    }
}

/** Convert a Europe/Bucharest wall time to a UTC Date. */
export const bucharestWallTimeToUtc = (
    year: number,
    month: number,
    day: number,
    hour: number,
    minute: number,
    second = 0,
): Date => {
    const desired = Date.UTC(year, month - 1, day, hour, minute, second)
    let utc = desired
    for (let i = 0; i < 4; i++) {
        const parts = bucharestParts(new Date(utc))
        const shown = Date.UTC(
            parts.year,
            parts.month - 1,
            parts.day,
            parts.hour,
            parts.minute,
            parts.second,
        )
        const delta = desired - shown
        if (delta === 0) break
        utc += delta
    }
    return new Date(utc)
}

export const votingMonthKey = (votingMonth: VotingMonth): string =>
    `${votingMonth.year}-${String(votingMonth.month).padStart(2, '0')}`

export const addMonths = (votingMonth: VotingMonth, delta: number): VotingMonth => {
    const index = votingMonth.year * 12 + (votingMonth.month - 1) + delta
    return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

export const compareVotingMonths = (a: VotingMonth, b: VotingMonth): number =>
    a.year * 12 + a.month - (b.year * 12 + b.month)

export const monthLabel = (votingMonth: VotingMonth): string => {
    const date = new Date(Date.UTC(votingMonth.year, votingMonth.month - 1, 1))
    return new Intl.DateTimeFormat('en-GB', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
    }).format(date)
}

export const pollQuestion = (votingMonth: VotingMonth): string =>
    `Chart of the month: ${monthLabel(votingMonth)}`

/** Poll for voting month M is due at 23:59 Europe/Bucharest on the 1st of month M+1. */
export const pollDueAt = (votingMonth: VotingMonth): Date => {
    const next = addMonths(votingMonth, 1)
    return bucharestWallTimeToUtc(next.year, next.month, 1, POLL_DUE_HOUR, POLL_DUE_MINUTE, 0)
}

export const nominationWindowStart = (votingMonth: VotingMonth): Date =>
    bucharestWallTimeToUtc(votingMonth.year, votingMonth.month, 1, 0, 0, 0)

/** Last millisecond of the first day of the following month, Europe/Bucharest. */
export const nominationWindowEnd = (votingMonth: VotingMonth): Date => {
    const next = addMonths(votingMonth, 1)
    const startOfSecond = bucharestWallTimeToUtc(next.year, next.month, 2, 0, 0, 0)
    return new Date(startOfSecond.getTime() - 1)
}

export const nominationCutoff = (votingMonth: VotingMonth, now: Date): Date => {
    const end = nominationWindowEnd(votingMonth)
    return now.getTime() < end.getTime() ? now : end
}

export const isPollDue = (votingMonth: VotingMonth, now: Date): boolean =>
    now.getTime() >= pollDueAt(votingMonth).getTime()

export const currentBucharestMonth = (now: Date): VotingMonth => {
    const parts = bucharestParts(now)
    return { year: parts.year, month: parts.month }
}

/**
 * Voting month a manual trigger should run.
 * The poll for month M is due at 23:59 on the 1st of month M+1, so the
 * current Bucharest month's predecessor is the poll that just ran or is next.
 */
export const votingMonthForManualTrigger = (now: Date): VotingMonth =>
    addMonths(currentBucharestMonth(now), -1)

/**
 * First voting month this install should handle.
 * A poll whose due time has already passed is not backfilled.
 */
export const firstEligibleVotingMonth = (now: Date): VotingMonth => {
    const current = currentBucharestMonth(now)
    const previous = addMonths(current, -1)
    if (!isPollDue(previous, now)) return previous
    return current
}

export const dueVotingMonths = (now: Date, firstEligible: VotingMonth): VotingMonth[] => {
    const due: VotingMonth[] = []
    let month = firstEligible
    for (let i = 0; i < 36; i++) {
        if (!isPollDue(month, now)) break
        due.push(month)
        month = addMonths(month, 1)
    }
    return due
}

export const normalizeAuthor = (author: string): string =>
    author
        .replace(/^##:?\s*/, '')
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase()

export const isExcludedAuthor = (author: string, excludedAuthors: string[]): boolean => {
    const normalized = normalizeAuthor(author)
    return excludedAuthors.some((excluded) => normalizeAuthor(excluded) === normalized)
}

export const nominationInWindow = (
    nomination: ChartNomination,
    votingMonth: VotingMonth,
    cutoff: Date,
): boolean => {
    const start = nominationWindowStart(votingMonth).getTime()
    return nomination.announcedAt >= start && nomination.announcedAt <= cutoff.getTime()
}

export const selectNominations = (
    nominations: ChartNomination[],
    votingMonth: VotingMonth,
    cutoff: Date,
    excludedAuthors: string[],
): ChartNomination[] => {
    const seen = new Set<string>()
    const selected: ChartNomination[] = []
    const ordered = [...nominations].sort((a, b) => a.announcedAt - b.announcedAt)
    for (const nomination of ordered) {
        if (!nominationInWindow(nomination, votingMonth, cutoff)) continue
        if (isExcludedAuthor(nomination.author, excludedAuthors)) continue
        const key = nomination.url || nomination.name
        if (seen.has(key)) continue
        seen.add(key)
        selected.push(nomination)
    }
    return selected
}

export const votingTypeForCount = (count: number): PollVotingType | 'overflow' | 'none' => {
    if (count <= 0) return 'none'
    if (count <= BUTTON_ANSWER_LIMIT) return 'Buttons'
    if (count <= SELECT_MENU_ANSWER_LIMIT) return 'SelectMenu'
    return 'overflow'
}

export const answerName = (nomination: ChartNomination): string => {
    const rating = nomination.rating !== undefined ? `[${nomination.rating}] ` : ''
    const base = `${rating}${nomination.title} - ${nomination.artists}`.trim()
    return base.slice(0, 256)
}

export const uniqueAnswerNames = (nominations: ChartNomination[]): string[] => {
    const used = new Map<string, number>()
    return nominations.map((nomination) => {
        const base = answerName(nomination)
        const count = used.get(base) ?? 0
        used.set(base, count + 1)
        if (count === 0) return base
        const suffix = ` (${nomination.name})`
        return `${base.slice(0, Math.max(1, 256 - suffix.length))}${suffix}`.slice(0, 256)
    })
}

export const buildLinkMessages = (
    votingMonth: VotingMonth,
    nominations: ChartNomination[],
    votingType: PollVotingType,
): string[] => {
    const header = [
        `**Chart of the month — ${monthLabel(votingMonth)}**`,
        'Vote in the poll below. Each person may pick up to 3 charts. Results stay hidden until the poll closes after two days.',
    ]
    if (votingType === 'SelectMenu') {
        header.push(
            'This month has more than 20 charts, so the poll uses a select menu instead of buttons.',
        )
    }

    const lines = nominations.map(
        (nomination, index) => `${index + 1}. [${answerName(nomination)}](${nomination.url})`,
    )

    const messages: string[] = []
    let current = header.join('\n')
    for (const line of lines) {
        const next = `${current}\n${line}`
        if (next.length > 2000) {
            messages.push(current)
            current = line
        } else {
            current = next
        }
    }
    if (current) messages.push(current)
    return messages
}

export const buildPollBody = (input: {
    guildId: string
    channelId: string
    votingMonth: VotingMonth
    nominations: ChartNomination[]
    votingType: PollVotingType
    now: Date
}): EasyPollCreateBody => {
    const names = uniqueAnswerNames(input.nominations)
    const maxChoices = Math.min(MAX_CHOICES, names.length)
    const description =
        input.votingType === 'SelectMenu'
            ? 'Reveal at End poll. Pick up to 3 charts from the select menu. Results stay hidden until voting closes after two days.'
            : 'Reveal at End poll. Pick up to 3 charts. Results stay hidden until voting closes after two days.'

    return {
        guildId: input.guildId,
        channelId: input.channelId,
        visibility: REVEAL_AT_END_VISIBILITY,
        votingType: input.votingType,
        question: pollQuestion(input.votingMonth),
        description,
        maxChoices,
        allowVoteRemove: true,
        endsAt: new Date(input.now.getTime() + POLL_DURATION_MS).toISOString(),
        answers: names.map((name, index) => ({
            name,
            emoji: { unicode: ANSWER_EMOJIS[index] ?? '🎵' },
        })),
    }
}

const ANNOUNCEMENT_TITLE = 'NEW CHART RELEASE'
const LINK_RE = /###\s*\[(.*)\]\((https?:\/\/[^)\s]+)\)/
const AUTHOR_RE = /By:\s*\*\*\*(.+?)\*\*\*/

export type AnnouncementEmbed = {
    title?: string | null
    description?: string | null
}

export const parseChartAnnouncement = (input: {
    embeds: AnnouncementEmbed[]
    createdTimestamp: number
    authorIsBot: boolean
}): ChartNomination | undefined => {
    if (!input.authorIsBot) return undefined
    const embed = input.embeds.find((item) => item.title?.includes(ANNOUNCEMENT_TITLE))
    if (!embed?.description) return undefined

    const link = LINK_RE.exec(embed.description)
    const authorMatch = AUTHOR_RE.exec(embed.description)
    if (!link?.[1] || !link[2] || !authorMatch?.[1]) return undefined

    const url = link[2]
    const label = link[1]
    const ratingMatch = /^\[(\d+)\]\s*(.*)$/.exec(label)
    const titleAndArtists = (ratingMatch?.[2] ?? label).trim()
    const splitAt = titleAndArtists.lastIndexOf(' - ')
    const title = splitAt === -1 ? titleAndArtists : titleAndArtists.slice(0, splitAt)
    const artists = splitAt === -1 ? '' : titleAndArtists.slice(splitAt + 3)
    const name = url.slice(url.lastIndexOf('/') + 1)

    return {
        name,
        title,
        artists,
        author: authorMatch[1].trim(),
        url,
        rating: ratingMatch?.[1] !== undefined ? Number(ratingMatch[1]) : undefined,
        announcedAt: input.createdTimestamp,
    }
}
