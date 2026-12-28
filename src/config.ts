import { readFileSync } from 'node:fs'

export const config = JSON.parse(readFileSync('./config.json', 'utf8')) as {
    token: string
    levelChannels: string[]
    reviewChannels: string[]
    replayChannels: string[]
    cosmeticChannels?: string[]
    chartReviewRole?: string
    serverUrl: string
    leaderboard: string
    interval: number
    timeout: number
    top?: number
    ffprobe?: string
    apiKey?: string
    easyPollApiKey?: string
    tagGroups?: string[][]
    tagSubstitutions?: Record<string, string>
    chartOfMonth?: {
        announcementsChannel?: string
        chartReleasesChannel?: string
        excludedAuthors?: string[]
    }
}
