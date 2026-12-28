import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import {
    ChartNomination,
    firstEligibleVotingMonth,
    VotingMonth,
    votingMonthKey,
} from './chartOfMonthLogic.js'

export type ChartOfMonthRecord = {
    status: 'creating' | 'posted' | 'skipped' | 'overflow'
    pollId?: string
    announcementMessageIds?: string[]
    question?: string
    updatedAt: string
}

export type ChartOfMonthState = {
    activatedAt: string
    firstEligible: VotingMonth
    announcements: ChartNomination[]
    months: Record<string, ChartOfMonthRecord>
}

const STATE_PATH = './state/chart-of-month.json'

const emptyState = (now: Date): ChartOfMonthState => ({
    activatedAt: now.toISOString(),
    firstEligible: firstEligibleVotingMonth(now),
    announcements: [],
    months: {},
})

const readState = (): ChartOfMonthState => {
    if (!existsSync('./state')) mkdirSync('./state')
    if (!existsSync(STATE_PATH)) {
        const created = emptyState(new Date())
        writeFileSync(STATE_PATH, JSON.stringify(created, null, 2))
        return created
    }

    try {
        const parsed = JSON.parse(readFileSync(STATE_PATH, 'utf8')) as Partial<ChartOfMonthState>
        const activatedAt = parsed.activatedAt ?? new Date().toISOString()
        return {
            activatedAt,
            firstEligible: parsed.firstEligible ?? firstEligibleVotingMonth(new Date(activatedAt)),
            announcements: parsed.announcements ?? [],
            months: parsed.months ?? {},
        }
    } catch {
        const created = emptyState(new Date())
        writeFileSync(STATE_PATH, JSON.stringify(created, null, 2))
        return created
    }
}

const chartOfMonthState = readState()

const save = () => {
    if (!existsSync('./state')) mkdirSync('./state')
    writeFileSync(STATE_PATH, JSON.stringify(chartOfMonthState, null, 2))
}

export const getChartOfMonthState = (): ChartOfMonthState => chartOfMonthState

export const getMonthRecord = (votingMonth: VotingMonth): ChartOfMonthRecord | undefined =>
    chartOfMonthState.months[votingMonthKey(votingMonth)]

export const setMonthRecord = (votingMonth: VotingMonth, record: ChartOfMonthRecord) => {
    chartOfMonthState.months[votingMonthKey(votingMonth)] = record
    save()
}

export const recordChartAnnouncement = (nomination: ChartNomination) => {
    const existing = chartOfMonthState.announcements.findIndex(
        (item) => item.name === nomination.name && item.url === nomination.url,
    )
    if (existing >= 0) {
        chartOfMonthState.announcements[existing] = nomination
    } else {
        chartOfMonthState.announcements.push(nomination)
    }
    save()
}

export const mergeAnnouncements = (nominations: ChartNomination[]) => {
    for (const nomination of nominations) {
        const existing = chartOfMonthState.announcements.find(
            (item) => item.url === nomination.url || item.name === nomination.name,
        )
        if (!existing) chartOfMonthState.announcements.push(nomination)
    }
    save()
}
