import { Client } from 'discord.js'
import {
    buildLinkMessages,
    buildPollBody,
    ChartNomination,
    DEFAULT_ANNOUNCEMENTS_CHANNEL,
    DEFAULT_CHART_RELEASES_CHANNEL,
    DEFAULT_EXCLUDED_AUTHORS,
    dueVotingMonths,
    nominationCutoff,
    nominationWindowStart,
    parseChartAnnouncement,
    pollQuestion,
    selectNominations,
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

    const apiKey = readEasyPollApiKey()
    if (!apiKey) {
        console.error(
            '[ChartOfMonth] config.easyPollApiKey is not set. Skipping poll creation until the key is configured.',
        )
        return
    }

    const windowStart = nominationWindowStart(votingMonth)
    const cutoff = nominationCutoff(votingMonth, now)

    let history: ChartNomination[] = []
    try {
        history = await fetchChannelAnnouncements(client, windowStart)
        if (history.length > 0) mergeAnnouncements(history)
    } catch (error) {
        console.error('[ChartOfMonth] Failed to read chart release announcements:', error)
        return
    }

    const nominations = selectNominations(
        [...getChartOfMonthState().announcements, ...history],
        votingMonth,
        cutoff,
        excludedAuthors(),
    )
    const votingType = votingTypeForCount(nominations.length)

    if (votingType === 'none') {
        console.log(
            `[ChartOfMonth] No eligible charts for ${pollQuestion(votingMonth)}. Not opening a poll.`,
        )
        setMonthRecord(votingMonth, {
            status: 'skipped',
            updatedAt: new Date().toISOString(),
        })
        return
    }

    if (votingType === 'overflow') {
        console.error(
            `[ChartOfMonth] ${nominations.length} eligible charts for ${pollQuestion(votingMonth)}. EasyPoll select menus allow at most 25 answers, so no poll was created.`,
        )
        setMonthRecord(votingMonth, {
            status: 'overflow',
            updatedAt: new Date().toISOString(),
        })
        return
    }

    const announcements = await getChannels(client, [announcementsChannelId()])
    const announcementChannel = announcements[0]
    if (
        !announcementChannel ||
        !('guildId' in announcementChannel) ||
        !announcementChannel.guildId
    ) {
        console.error('[ChartOfMonth] Could not resolve the announcements channel guild.')
        return
    }

    const question = pollQuestion(votingMonth)
    let announcementMessageIds = existing?.announcementMessageIds ?? []

    if (announcementMessageIds.length === 0) {
        setMonthRecord(votingMonth, {
            status: 'creating',
            question,
            updatedAt: new Date().toISOString(),
        })
        const linkMessages = buildLinkMessages(votingMonth, nominations, votingType)
        announcementMessageIds = await postLinkMessages(client, linkMessages)
        setMonthRecord(votingMonth, {
            status: 'creating',
            question,
            announcementMessageIds,
            updatedAt: new Date().toISOString(),
        })
    }

    const recovered = await findGuildPollByQuestion(
        apiKey,
        announcementChannel.guildId,
        announcementsChannelId(),
        question,
        config.timeout,
    ).catch((error: unknown) => {
        console.warn('[ChartOfMonth] Could not check for an existing EasyPoll:', error)
        return undefined
    })

    if (recovered) {
        console.log(`[ChartOfMonth] Found existing poll ${recovered.id} for ${question}.`)
        setMonthRecord(votingMonth, {
            status: 'posted',
            pollId: recovered.id,
            question,
            announcementMessageIds,
            updatedAt: new Date().toISOString(),
        })
        return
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
        }
    } catch (error) {
        console.error(`[ChartOfMonth] Failed to create the EasyPoll for ${question}:`, error)
    }
}

export const updateChartOfMonth = async (client: Client<true>) => {
    await runPeriodic('chart-of-month', config.interval, async () => {
        console.log('[ChartOfMonth] Checking whether the monthly poll is due...')
        try {
            await createPollForMonth(client, new Date())
        } catch (error) {
            console.error('[ChartOfMonth] Check failed:', error)
        }
        console.log(`[ChartOfMonth] Check complete. Next check in ${config.interval / 1000}s.`)
    })
}
