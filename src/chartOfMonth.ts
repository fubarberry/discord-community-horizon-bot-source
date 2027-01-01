import { Client } from 'discord.js'
import {
    answerName,
    buildLinkMessages,
    buildPollBody,
    ChartNomination,
    chartOfMonthSequencePlan,
    compareVotingMonths,
    DEFAULT_ANNOUNCEMENTS_CHANNEL,
    DEFAULT_CHART_RELEASES_CHANNEL,
    DEFAULT_EXCLUDED_AUTHORS,
    dueVotingMonths,
    nominationCutoff,
    nominationWindowStart,
    parseChartAnnouncement,
    pollQuestion,
    selectNominations,
    VotingMonth,
    votingMonthForManualTrigger,
    votingTypeForCount,
} from './chartOfMonthLogic.js'
import {
    getChartOfMonthState,
    getMonthRecord,
    mergeAnnouncements,
    setMonthRecord,
} from './chartOfMonthState.js'
import { config } from './config.js'
import { createEasyPoll, findGuildPollByQuestion } from './easypoll.js'
import { runPeriodic } from './periodic.js'
import { getChannels } from './utils.js'

export type ChartOfMonthRunResult = {
    votingMonth?: VotingMonth
    question?: string
    outcome:
        | 'posted'
        | 'already_posted'
        | 'recovered'
        | 'skipped'
        | 'overflow'
        | 'missing_key'
        | 'error'
        | 'nothing_due'
    chartsFound: number
    chartLabels: string[]
    linkMessagePosted: boolean
    pollId?: string
    error?: string
    automaticWillNotBackfill: boolean
}

const announcementsChannelId = () =>
    config.chartOfMonth?.announcementsChannel ?? DEFAULT_ANNOUNCEMENTS_CHANNEL

const chartReleasesChannelId = () =>
    config.chartOfMonth?.chartReleasesChannel ?? DEFAULT_CHART_RELEASES_CHANNEL

const excludedAuthors = () => config.chartOfMonth?.excludedAuthors ?? DEFAULT_EXCLUDED_AUTHORS

const readEasyPollApiKey = (): string | undefined => {
    const value = config.easyPollApiKey?.trim()
    if (!value || value === '...') return undefined
    return value
}

const errorText = (error: unknown): string =>
    error instanceof Error ? error.message : String(error)

let runChain: Promise<unknown> = Promise.resolve()

const withChartOfMonthLock = async <T>(fn: () => Promise<T>): Promise<T> => {
    const run = runChain.then(fn, fn)
    runChain = run.then(
        () => undefined,
        () => undefined,
    )
    return run
}

const emptyResult = (
    outcome: ChartOfMonthRunResult['outcome'],
    extra: Partial<ChartOfMonthRunResult> = {},
): ChartOfMonthRunResult => ({
    outcome,
    chartsFound: 0,
    chartLabels: [],
    linkMessagePosted: false,
    automaticWillNotBackfill: false,
    ...extra,
})

const fetchChannelAnnouncements = async (
    client: Client<true>,
    windowStart: Date,
): Promise<ChartNomination[]> => {
    const channels = await getChannels(client, [chartReleasesChannelId()])
    const channel = channels[0]
    if (!channel?.isTextBased() || channel.isDMBased()) {
        throw new Error(`Chart releases channel ${chartReleasesChannelId()} is not readable`)
    }

    const nominations: ChartNomination[] = []
    let before: string | undefined
    const botId = client.user.id

    for (let page = 0; page < 50; page++) {
        const batch = await channel.messages.fetch({
            limit: 100,
            ...(before ? { before } : {}),
        })
        if (batch.size === 0) break

        let reachedStart = false
        for (const message of batch.values()) {
            if (message.createdTimestamp < windowStart.getTime()) {
                reachedStart = true
                continue
            }
            const parsed = parseChartAnnouncement({
                embeds: message.embeds.map((embed) => ({
                    title: embed.title,
                    description: embed.description,
                })),
                createdTimestamp: message.createdTimestamp,
                authorIsBot: message.author.id === botId,
            })
            if (parsed) nominations.push(parsed)
        }

        const oldest = batch.last()
        if (!oldest || reachedStart || oldest.createdTimestamp < windowStart.getTime()) break
        before = oldest.id
    }

    return nominations
}

const postLinkMessages = async (client: Client<true>, messages: string[]): Promise<string[]> => {
    const channels = await getChannels(client, [announcementsChannelId()])
    const channel = channels[0]
    if (!channel) {
        throw new Error(`Announcements channel ${announcementsChannelId()} is not available`)
    }

    const ids: string[] = []
    for (const content of messages) {
        const sent = await channel.send({ content })
        ids.push(sent.id)
    }
    return ids
}

const collectNominations = async (
    client: Client<true>,
    votingMonth: VotingMonth,
    now: Date,
): Promise<ChartNomination[]> => {
    const windowStart = nominationWindowStart(votingMonth)
    const cutoff = nominationCutoff(votingMonth, now)
    const history = await fetchChannelAnnouncements(client, windowStart)
    if (history.length > 0) mergeAnnouncements(history)
    return selectNominations(
        [...getChartOfMonthState().announcements, ...history],
        votingMonth,
        cutoff,
        excludedAuthors(),
    )
}

const runVotingMonthSequence = async (
    client: Client<true>,
    now: Date,
    votingMonth: VotingMonth,
    override = false,
): Promise<ChartOfMonthRunResult> => {
    const question = pollQuestion(votingMonth)
    const automaticWillNotBackfill =
        compareVotingMonths(getChartOfMonthState().firstEligible, votingMonth) > 0
    const base = {
        votingMonth,
        question,
        automaticWillNotBackfill,
    }

    const existing = getMonthRecord(votingMonth)
    const plan = chartOfMonthSequencePlan({
        status: existing?.status,
        hasAnnouncementMessages: (existing?.announcementMessageIds?.length ?? 0) > 0,
        override,
    })
    if (plan.blockedAsAlreadyPosted) {
        let chartsFound = 0
        let chartLabels: string[] = []
        try {
            const nominations = await collectNominations(client, votingMonth, now)
            chartsFound = nominations.length
            chartLabels = nominations.map((nomination) => answerName(nomination))
        } catch (error) {
            console.error('[ChartOfMonth] Failed to read chart release announcements:', error)
        }
        return emptyResult('already_posted', {
            ...base,
            chartsFound,
            chartLabels,
            linkMessagePosted: (existing?.announcementMessageIds?.length ?? 0) > 0,
            pollId: existing?.pollId,
        })
    }

    const apiKey = readEasyPollApiKey()
    if (!apiKey) {
        const error =
            'config.easyPollApiKey is not set. Skipping poll creation until the key is configured.'
        console.error(`[ChartOfMonth] ${error}`)
        return emptyResult('missing_key', { ...base, error })
    }

    let nominations: ChartNomination[]
    try {
        nominations = await collectNominations(client, votingMonth, now)
    } catch (error) {
        console.error('[ChartOfMonth] Failed to read chart release announcements:', error)
        return emptyResult('error', {
            ...base,
            error: `Failed to read chart release announcements: ${errorText(error)}`,
        })
    }

    const chartLabels = nominations.map((nomination) => answerName(nomination))
    const votingType = votingTypeForCount(nominations.length)
    const counted = {
        ...base,
        chartsFound: nominations.length,
        chartLabels,
    }

    if (votingType === 'none') {
        console.log(`[ChartOfMonth] No eligible charts for ${question}. Not opening a poll.`)
        setMonthRecord(votingMonth, {
            status: 'skipped',
            updatedAt: new Date().toISOString(),
        })
        return emptyResult('skipped', counted)
    }

    if (votingType === 'overflow') {
        const error = `${nominations.length} eligible charts for ${question}. EasyPoll select menus allow at most 25 answers, so no poll was created.`
        console.error(`[ChartOfMonth] ${error}`)
        setMonthRecord(votingMonth, {
            status: 'overflow',
            updatedAt: new Date().toISOString(),
        })
        return emptyResult('overflow', { ...counted, error })
    }

    const announcements = await getChannels(client, [announcementsChannelId()])
    const announcementChannel = announcements[0]
    if (
        !announcementChannel ||
        !('guildId' in announcementChannel) ||
        !announcementChannel.guildId
    ) {
        const error = 'Could not resolve the announcements channel guild.'
        console.error(`[ChartOfMonth] ${error}`)
        return emptyResult('error', { ...counted, error })
    }

    let announcementMessageIds = plan.postLinkMessages
        ? []
        : (existing?.announcementMessageIds ?? [])
    let linkMessagePosted = announcementMessageIds.length > 0

    try {
        if (plan.postLinkMessages) {
            setMonthRecord(votingMonth, {
                status: 'creating',
                pollId: existing?.pollId,
                question,
                updatedAt: new Date().toISOString(),
            })
            const linkMessages = buildLinkMessages(votingMonth, nominations, votingType)
            announcementMessageIds = await postLinkMessages(client, linkMessages)
            linkMessagePosted = announcementMessageIds.length > 0
            setMonthRecord(votingMonth, {
                status: 'creating',
                pollId: existing?.pollId,
                question,
                announcementMessageIds,
                updatedAt: new Date().toISOString(),
            })
        }
    } catch (error) {
        console.error('[ChartOfMonth] Failed to post the chart link message:', error)
        return emptyResult('error', {
            ...counted,
            linkMessagePosted,
            error: `Failed to post the chart link message: ${errorText(error)}`,
        })
    }

    const recovered = plan.recoverExistingPoll
        ? await findGuildPollByQuestion(
              apiKey,
              announcementChannel.guildId,
              announcementsChannelId(),
              question,
              config.timeout,
          ).catch((error: unknown) => {
              console.warn('[ChartOfMonth] Could not check for an existing EasyPoll:', error)
              return undefined
          })
        : undefined

    if (recovered) {
        console.log(`[ChartOfMonth] Found existing poll ${recovered.id} for ${question}.`)
        setMonthRecord(votingMonth, {
            status: 'posted',
            pollId: recovered.id,
            question,
            announcementMessageIds,
            updatedAt: new Date().toISOString(),
        })
        return emptyResult('recovered', {
            ...counted,
            linkMessagePosted,
            pollId: recovered.id,
        })
    }

    const body = buildPollBody({
        guildId: announcementChannel.guildId,
        channelId: announcementsChannelId(),
        votingMonth,
        nominations,
        votingType,
        now,
    })

    try {
        const created = await createEasyPoll(apiKey, body, config.timeout)
        setMonthRecord(votingMonth, {
            status: 'posted',
            pollId: created.id,
            question,
            announcementMessageIds,
            updatedAt: new Date().toISOString(),
        })
        console.log(`[ChartOfMonth] Created poll ${created.id} for ${question}.`)
        if (created.failed) {
            console.error(
                `[ChartOfMonth] EasyPoll reported a publish failure for ${created.id}: ${created.failed}`,
            )
            return emptyResult('error', {
                ...counted,
                linkMessagePosted,
                pollId: created.id,
                error: `EasyPoll reported a publish failure for ${created.id}: ${created.failed}`,
            })
        }
        return emptyResult('posted', {
            ...counted,
            linkMessagePosted,
            pollId: created.id,
        })
    } catch (error) {
        console.error(`[ChartOfMonth] Failed to create the EasyPoll for ${question}:`, error)
        return emptyResult('error', {
            ...counted,
            linkMessagePosted,
            error: `Failed to create the EasyPoll for ${question}: ${errorText(error)}`,
        })
    }
}

const createPollForMonth = async (client: Client<true>, now: Date) => {
    const state = getChartOfMonthState()
    const due = dueVotingMonths(now, state.firstEligible)
    const votingMonth = due.find((month) => {
        const record = getMonthRecord(month)
        return !record || record.status === 'creating'
    })
    if (!votingMonth) return

    const existing = getMonthRecord(votingMonth)
    if (
        existing?.status === 'posted' ||
        existing?.status === 'skipped' ||
        existing?.status === 'overflow'
    ) {
        return
    }

    await runVotingMonthSequence(client, now, votingMonth)
}

export const runChartOfMonthManually = async (
    client: Client<true>,
    now = new Date(),
    override = false,
): Promise<ChartOfMonthRunResult> =>
    withChartOfMonthLock(async () => {
        const votingMonth = votingMonthForManualTrigger(now)
        try {
            return await runVotingMonthSequence(client, now, votingMonth, override)
        } catch (error) {
            console.error('[ChartOfMonth] Manual run failed:', error)
            return emptyResult('error', {
                votingMonth,
                question: pollQuestion(votingMonth),
                error: errorText(error),
            })
        }
    })

export const updateChartOfMonth = async (client: Client<true>) => {
    await runPeriodic('chart-of-month', config.interval, async () => {
        console.log('[ChartOfMonth] Checking whether the monthly poll is due...')
        try {
            await withChartOfMonthLock(async () => {
                await createPollForMonth(client, new Date())
            })
        } catch (error) {
            console.error('[ChartOfMonth] Check failed:', error)
        }
        console.log(`[ChartOfMonth] Check complete. Next check in ${config.interval / 1000}s.`)
    })
}
