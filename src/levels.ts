import { LevelData, LevelItem, ServerItemDetails } from '@sonolus/core'
import { AttachmentBuilder, Client, EmbedBuilder } from 'discord.js'
import { chartReviewEditorLine } from './chartEditorLink.js'
import { DEFAULT_CHART_RELEASES_CHANNEL } from './chartOfMonthLogic.js'
import { recordChartAnnouncement } from './chartOfMonthState.js'
import { fetchAllReviewLevels, fetchLevelData, fetchLevelDetails, fetchLevels } from './client.js'
import { config } from './config.js'
import { fixLevelTags } from './fixTagsCommand.js'
import { localize } from './localize.js'
import { runPeriodic } from './periodic.js'
import { state } from './state.js'
import {
    cleanUsername,
    findDiscordUserBySonolusName,
    getChannels,
    getForumChannels,
    getForumThread,
    sendToChannels,
    truncateDescription,
} from './utils.js'

const prepareCover = async (url: string) => {
    try {
        const response = await fetch(url, { signal: AbortSignal.timeout(config.timeout) })
        if (!response.ok) return null
        const arrayBuffer = await response.arrayBuffer()
        return Buffer.from(arrayBuffer)
    } catch (e: unknown) {
        const err = e as { cause?: { code?: string; message?: string } }
        const cause = err.cause
        if (
            cause &&
            (cause.code === 'EAI_AGAIN' ||
                cause.code === 'ENOTFOUND' ||
                cause.code === 'ECONNREFUSED' ||
                cause.code === 'ETIMEDOUT' ||
                cause.code === 'ECONNRESET')
        ) {
            console.warn(`Error fetching image ${url}: ${cause.message ?? cause.code}`)
        } else {
            console.error(`Error fetching image ${url}:`, e)
        }
        return null
    }
}

export const updateLevels = async (client: Client<true>) => {
    await runPeriodic('levels', config.interval, async () => {
        console.log('[Levels] Checking for level updates...')
        const channels = await getChannels(client, config.levelChannels)
        if (channels.length === 0) {
            console.warn(
                '[Levels] Warning: No valid level channels accessible. Skipping level post check.',
            )
        } else {
            const levels = await fetchLevels()
            if (levels) {
                const newLevels = levels.filter((l) => !state.hasLevel(l.name))
                if (newLevels.length > 0) {
                    console.log(`[Levels] Found ${newLevels.length} new level(s) to post.`)
                }

                for (const level of levels) {
                    if (state.hasLevel(level.name)) continue

                    try {
                        console.log(`[Levels] Processing new level: ${level.name} (${level.title})`)
                        state.addLevel(level.name)

                        let details: ServerItemDetails<LevelItem> | undefined
                        try {
                            const fixResult = await fixLevelTags(level.name)
                            if (fixResult.details) {
                                details = fixResult.details
                            }
                            if (fixResult.tags) {
                                level.tags = fixResult.tags
                                if (details?.item) {
                                    details.item.tags = fixResult.tags
                                }
                            }
                            if (fixResult.status === 'Updated') {
                                console.log(
                                    `[Levels] Standardized tags for ${level.name}: [${fixResult.originalTags.join(', ')}] -> [${fixResult.newTags.join(', ')}]`,
                                )
                            } else if (fixResult.status === 'Failed') {
                                console.warn(
                                    `[Levels] Tag standardization failed for ${level.name}: ${fixResult.error ?? 'Unknown error'}`,
                                )
                            }
                        } catch (e) {
                            console.error(
                                `[Levels] Failed to auto-standardize tags for ${level.name}:`,
                                e,
                            )
                        }

                        if (!details) {
                            details = await fetchLevelDetails(level.name)
                            if (details?.item.tags && level.tags.length === 0) {
                                level.tags = details.item.tags
                            }
                        }

                        const embed = new EmbedBuilder().setColor(0x00faff)
                        const files: AttachmentBuilder[] = []

                        const levelData = await fetchLevelData(level)

                        const { maxCombo, duration } = calculateStats(levelData)

                        const tagList = level.tags
                            .slice(3)
                            .map(({ title }) => localize(title ?? ''))
                            .join(', ')

                        const levelUrl = `${config.serverUrl}/levels/${level.name}`
                        const levelLink = `[${level.rating}] ${level.title} - ${level.artists}` // Formatting as per request: [Rating] Title - Artist

                        const { cleanedDescription, keywords } = extractKeywords(
                            details?.description ?? '',
                        )
                        const truncatedDescription = truncateDescription(
                            cleanedDescription,
                            undefined,
                            levelUrl,
                        )
                        const showLength = !truncatedDescription.toLowerCase().includes('length')
                        const showCombo = !truncatedDescription.toLowerCase().includes('combo')

                        let descriptionText =
                            `### [${levelLink}](${levelUrl})\n` +
                            `By: ***${cleanUsername(level.author)}***\n`

                        if (showLength) {
                            descriptionText += `Length: ${formatDuration(duration)}\n`
                        }
                        if (showCombo) {
                            descriptionText += `Max Combo: ${maxCombo}\n`
                        }

                        if (truncatedDescription) {
                            descriptionText += `\n${truncatedDescription}`
                        }

                        embed.setTitle(`🎉 *NEW CHART RELEASE* 🎉`)
                        embed.setDescription(descriptionText)
                        if (keywords) {
                            embed.addFields({ name: 'Keywords', value: keywords })
                        }
                        embed.addFields({ name: 'Tags', value: tagList })

                        if (level.cover.url) {
                            try {
                                const imageBuffer = await prepareCover(level.cover.url)
                                if (imageBuffer) {
                                    const attachment = new AttachmentBuilder(imageBuffer, {
                                        name: 'cover.png',
                                    })
                                    files.push(attachment)
                                    embed.setImage('attachment://cover.png')
                                } else {
                                    embed.setImage(level.cover.url)
                                }
                            } catch (e) {
                                console.error(
                                    'Failed to fetch image buffer, falling back to original url',
                                    e,
                                )
                                embed.setImage(level.cover.url)
                            }
                        }

                        await sendToChannels(channels, { embeds: [embed], files })
                        const chartReleasesChannel =
                            config.chartOfMonth?.chartReleasesChannel ??
                            DEFAULT_CHART_RELEASES_CHANNEL
                        if (channels.some((channel) => channel.id === chartReleasesChannel)) {
                            recordChartAnnouncement({
                                name: level.name,
                                title: level.title,
                                artists: level.artists,
                                author: cleanUsername(level.author),
                                url: levelUrl,
                                rating: level.rating,
                                announcedAt: Date.now(),
                            })
                        }
                        console.log(`[Levels] Successfully posted level: ${level.name}`)
                    } catch (error) {
                        console.error(`Failed to process level ${level.name}:`, error)
                    }
                }
            }
        }
        console.log(`[Levels] Check complete. Next check in ${config.interval / 1000}s.`)
    })
}

export const updateReviewLevels = async (client: Client<true>) => {
    await runPeriodic('review-levels', config.interval, async () => {
        console.log('[ReviewLevels] Checking for review level updates...')
        const channels = await getForumChannels(client, config.reviewChannels)
        if (channels.length === 0) {
            console.warn(
                '[ReviewLevels] Warning: No valid review forum channels accessible. Skipping check.',
            )
        } else {
            const levels = await fetchAllReviewLevels()
            if (levels) {
                // Sync state: mark review levels that are no longer in reviewing queue as inactive and archive their threads
                const currentLevelNames = new Set(levels.map((l) => l.name))
                for (const trackedName of state.getReviewLevels()) {
                    const currentState = state.getReviewLevelState(trackedName)
                    if (currentState.active !== false && !currentLevelNames.has(trackedName)) {
                        currentState.active = false
                        state.setReviewLevelState(trackedName, currentState)

                        for (const channel of channels) {
                            const threadId = currentState.threads[channel.id]
                            if (threadId) {
                                try {
                                    const thread = await getForumThread(channel, threadId)
                                    if (thread && !thread.archived) {
                                        await thread.setArchived(true)
                                    }
                                } catch (e) {
                                    console.error(
                                        `Failed to archive thread ${threadId} for level ${trackedName}:`,
                                        e,
                                    )
                                }
                            }
                        }
                    }
                }

                for (const level of levels) {
                    const hash = level.data.hash ?? ''
                    const currentState = state.getReviewLevelState(level.name)
                    const isNew = !currentState.hash
                    const isReupload = !isNew && !currentState.active

                    if (state.hasReviewLevel(level.name, hash)) continue

                    const details = await fetchLevelDetails(level.name)
                    const levelData = await fetchLevelData(level)

                    const { maxCombo, duration } = calculateStats(levelData)

                    const tagList = level.tags
                        .slice(3)
                        .map(({ title }) => localize(title ?? ''))
                        .join(', ')

                    const levelUrl = `${config.serverUrl}/levels/${level.name}`
                    const levelLink = `[${level.rating}] ${level.title} - ${level.artists}` // Formatting as per request: [Rating] Title - Artist

                    const { cleanedDescription, keywords } = extractKeywords(
                        details?.description ?? '',
                    )
                    const showLength = !cleanedDescription.toLowerCase().includes('length')
                    const showCombo = !cleanedDescription.toLowerCase().includes('combo')

                    let descriptionText =
                        `### [${levelLink}](${levelUrl})\n` +
                        `By: ***${cleanUsername(level.author)}***\n`

                    if (showLength) {
                        descriptionText += `Length: ${formatDuration(duration)}\n`
                    }
                    if (showCombo) {
                        descriptionText += `Max Combo: ${maxCombo}\n`
                    }

                    const editorLine = chartReviewEditorLine(level.name)
                    if (editorLine) {
                        descriptionText += `${editorLine}\n`
                    }

                    if (cleanedDescription) {
                        descriptionText += `\n${cleanedDescription}`
                    }

                    const title = isNew
                        ? `🔍 *NEW CHART IN REVIEW* 🔍`
                        : isReupload
                          ? `🔄 *CHART REUPLOADED* 🔄`
                          : `🔄 *CHART UPDATED* 🔄`
                    const color = isNew ? 0xffaa00 : isReupload ? 0xffaa00 : 0x00ffaa

                    const embed = new EmbedBuilder()
                        .setTitle(title)
                        .setColor(color)
                        .setDescription(descriptionText)

                    if (keywords) {
                        embed.addFields({ name: 'Keywords', value: keywords })
                    }
                    embed.addFields({ name: 'Tags', value: tagList })

                    const files: AttachmentBuilder[] = []
                    if (level.cover.url) {
                        try {
                            const imageBuffer = await prepareCover(level.cover.url)
                            if (imageBuffer) {
                                const attachment = new AttachmentBuilder(imageBuffer, {
                                    name: 'cover.png',
                                })
                                files.push(attachment)
                                embed.setImage('attachment://cover.png')
                            } else {
                                embed.setImage(level.cover.url)
                            }
                        } catch (e) {
                            console.error(
                                'Failed to fetch image buffer, falling back to original url',
                                e,
                            )
                            embed.setImage(level.cover.url)
                        }
                    }

                    const authorName = cleanUsername(level.author)
                    for (const channel of channels) {
                        try {
                            let discordId =
                                state.getUserLink(authorName) ??
                                state.getUserLink(authorName.split('#')[0] ?? authorName) ??
                                state.getUserLink(level.author) ??
                                state.getUserLink(level.author.split('#')[0] ?? level.author)
                            if (!discordId) {
                                discordId = await findDiscordUserBySonolusName(
                                    channel.guild,
                                    authorName,
                                )
                                if (discordId) {
                                    // Auto-link for future
                                    state.setUserLink(authorName, discordId)
                                }
                            }

                            let messageContent = ''
                            if (discordId) {
                                messageContent = `Level by <@${discordId}>`
                            } else {
                                messageContent = `*Unlinked User: Please use \`/link\` to link your Discord account to your Sonolus username (${authorName}) to be notified!*`
                            }

                            const threadId = currentState.threads[channel.id]
                            if (threadId) {
                                const thread = await getForumThread(channel, threadId)
                                if (thread) {
                                    if (thread.archived) {
                                        await thread.setArchived(false)
                                        await thread.send({ content: 'Level re-uploaded/updated.' })
                                    }
                                    await thread.send({
                                        content: messageContent,
                                        embeds: [embed],
                                        files,
                                    })
                                    continue
                                }
                            }

                            const threadName = `${level.title} - ${level.artists}`.slice(0, 100)
                            let initialMessageContent = messageContent
                            if (config.chartReviewRole && config.chartReviewRole !== '...') {
                                initialMessageContent =
                                    `<@&${config.chartReviewRole}> ${initialMessageContent}`.trim()
                            }
                            const thread = await channel.threads.create({
                                name: threadName,
                                message: { content: initialMessageContent, embeds: [embed], files },
                            })
                            currentState.threads[channel.id] = thread.id
                        } catch (e) {
                            console.error('Failed to post to review forum thread:', e)
                        }
                    }

                    currentState.hash = hash
                    currentState.active = true
                    state.setReviewLevelState(level.name, currentState)
                }
            }
        }
        console.log(`[ReviewLevels] Check complete. Next check in ${config.interval / 1000}s.`)
    })
}

const calculateStats = (data?: LevelData) => {
    if (!data) return { maxCombo: 0, duration: 0 }

    // Max Combo: Count notes
    // Note archetypes usually contain 'Note' in their name, excluding 'Ignored', 'Hider', and 'Skip'
    const maxCombo = data.entities.filter(
        (e) =>
            (e.archetype.includes('Note') &&
                !e.archetype.includes('Ignored') &&
                !e.archetype.includes('Hider') &&
                !e.archetype.includes('Skip')) ||
            e.archetype === 'HoldTick', // Some engines might name it differently, but 'HoldTickNote' is common
    ).length

    // Duration: Find last entity beat and convert to time
    // Data[0] is usually beat.
    // We need to process #BPM_CHANGE to convert beat to time.

    // Sort entities by beat (assuming data[0].value is beat)
    // We need to be careful about data structure. data is array of {name, value} or {name, ref}.
    // Based on test_level_data.ts, data[0] is #BEAT with value.

    // 1. Find last beat
    let lastBeat = 0
    for (const e of data.entities) {
        const beatData = e.data.find((d) => d.name === '#BEAT')
        if (beatData) {
            const beat = getValue(beatData)
            if (beat !== undefined && beat > lastBeat) lastBeat = beat
        }
    }

    // 2. Calculate time from beats using BPM changes
    const bpmChanges = data.entities
        .filter((e) => e.archetype === '#BPM_CHANGE' || e.archetype === 'Initialization')
        .map((e) => {
            const beat = getValue(e.data.find((d) => d.name === '#BEAT')) ?? 0
            const bpm = getValue(e.data.find((d) => d.name === '#BPM')) ?? 120
            return { beat, bpm }
        })
        .sort((a, b) => a.beat - b.beat)

    // Verify Initialization exists, if not add default at 0
    if (bpmChanges.length === 0 || bpmChanges[0]?.beat !== 0) {
        bpmChanges.unshift({ beat: 0, bpm: 120 })
    }

    let time = 0
    let currentBeat = 0
    // We ensured bpmChanges has at least one element above
    const firstBpmChange = bpmChanges[0]
    let currentBpm = firstBpmChange ? firstBpmChange.bpm : 120

    for (const change of bpmChanges) {
        if (change.beat > currentBeat) {
            time += (change.beat - currentBeat) * (60 / currentBpm)
            currentBeat = change.beat
        }
        currentBpm = change.bpm
    }

    if (lastBeat > currentBeat) {
        time += (lastBeat - currentBeat) * (60 / currentBpm)
    }

    time += data.bgmOffset || 0

    return { maxCombo, duration: time }
}

const getValue = (data?: { name: string; value: number } | { name: string; ref: string }) => {
    if (data && 'value' in data) return data.value
    return undefined
}

const formatDuration = (seconds: number) => {
    const m = Math.floor(seconds / 60)
    const s = Math.floor(seconds % 60)
    return `${m}:${s.toString().padStart(2, '0')}~`
}

const extractKeywords = (description: string) => {
    const keywordsRegex = /\s*#KEYWORDS\s*[\r\n]+\s*##:\s*([^\r\n]*)/i
    const match = keywordsRegex.exec(description)
    if (match?.[1] !== undefined) {
        const rawKeywords = match[1].trim()
        const keywordsList = rawKeywords.split(/\s+/).filter(Boolean).join(', ')
        const cleanedDescription = description.replace(keywordsRegex, '').trim()
        return { cleanedDescription, keywords: keywordsList }
    }
    return { cleanedDescription: description, keywords: '' }
}
