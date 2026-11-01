import { ReplayData, ReplayItem } from '@sonolus/core'
import { Client, ColorResolvable, EmbedBuilder } from 'discord.js'
import { setTimeout } from 'node:timers/promises'
import { fetchRecord, fetchReplayData, fetchReplays } from './client.js'
import { config } from './config.js'
import { state } from './state.js'
import { cleanUsername, getChannels, getGradeInfo, sendToChannels } from './utils.js'

export const updateReplays = async (client: Client<true>) => {
    while (true) {
        console.log('[Replays] Checking for replay updates...')
        const channels = await getChannels(client, config.replayChannels)
        if (channels.length === 0) {
            console.warn(
                '[Replays] Warning: No valid replay channels accessible. Skipping replay check.',
            )
        } else {
            const replays = await fetchReplays()
            if (replays) {
                const newReplays = replays
                    .map((replay) => ({
                        id: +replay.name.slice(replay.name.lastIndexOf('-') + 1),
                        replay,
                    }))
                    .filter(({ id }) => id > state.replay)

                if (newReplays.length) {
                    console.log(`[Replays] Found ${newReplays.length} new replay(s) to process.`)
                    state.replay = Math.max(...newReplays.map(({ id }) => id))

                    for (const { replay } of newReplays) {
                        if (replay.subtitle.startsWith('F ')) continue

                        if (!replay.level.tags.some(({ icon }) => icon === 'heartHollow')) continue

                        const record = await fetchRecord(replay)
                        if (!record?.player) continue

                        const replayData = await fetchReplayData(replay)
                        if (!replayData) continue
                        await sendToChannels(channels, {
                            embeds: [createAnnouncementEmbed(record, replay, replayData)],
                        })
                        console.log(`[Replays] Successfully posted replay: ${replay.name}`)
                    }
                }
            }
        }

        console.log(`[Replays] Check complete. Next check in ${config.interval / 1000}s.`)
        await setTimeout(config.interval)
    }
}

export const formatStatLine = (label: string, value: number, maxDigits: number): string => {
    const labelPadded = label.padEnd(9, ' ')
    const valuePadded = String(value).padStart(maxDigits, ' ')
    return ` \`${labelPadded}${valuePadded}\``
}

export const createAnnouncementEmbed = (
    record: { rank?: number; player: string } | undefined,
    replay: ReplayItem,
    data: ReplayData,
    isPersonalBest = true,
) => {
    const player = cleanUsername(record?.player ?? replay.author)
    const rank = record?.rank

    let perfectPlusCount = 0
    for (let i = 0; i < data.inputs.judgment.length; i++) {
        if (data.inputs.judgment[i] === 1 && Math.abs(data.inputs.accuracy[i] ?? 0) <= 0.02) {
            perfectPlusCount++
        }
    }

    let badCount = 0
    for (const entity of data.entities) {
        if (entity.data.find((d) => d.name === 'accuracyDiff')) {
            badCount++
        }
    }

    const gradeInfo = getGradeInfo(data.result, data.inputs)
    const msOffset = ((1000000 - data.result.accuracyScore) / 1000).toFixed(2)

    // Link to the replay, not the level.
    const properReplayUrl = `${config.serverUrl}/replays/${replay.name}`
    const properLevelLink = `[[${replay.level.rating}] ${replay.level.title} - ${replay.level.artists}](${properReplayUrl})`

    const perfectCount = data.result.perfect - perfectPlusCount
    const missCount = Math.max(0, data.result.miss - badCount)

    let headerLine = ''
    let subtextLine = ''
    let statLines: string[] = []

    if (data.result.grade === 'fail') {
        const arcPct = (data.result.arcadeScore / 10000).toFixed(4)
        headerLine = `## ${gradeInfo.grade} ${arcPct}%`
        subtextLine = `-# **╳ Fail** <:accuracy:1524441212428484659> ${msOffset}ms`

        const values = [
            perfectPlusCount,
            perfectCount,
            data.result.great,
            data.result.good,
            badCount,
            missCount,
        ]
        const maxDigits = Math.max(...values.map((v) => String(v).length))

        statLines = [
            formatStatLine('Perfect+', perfectPlusCount, maxDigits),
            formatStatLine('Perfect', perfectCount, maxDigits),
            formatStatLine('Great', data.result.great, maxDigits),
            formatStatLine('Good', data.result.good, maxDigits),
            formatStatLine('Bad', badCount, maxDigits),
            formatStatLine('Miss', missCount, maxDigits),
        ]
    } else if (data.result.perfect === data.result.totalCount) {
        if (perfectPlusCount === data.result.totalCount) {
            headerLine = `# ${gradeInfo.grade}`
            subtextLine = `-# **★ Perfect+ Combo** <:accuracy:1524441212428484659> ${msOffset}ms`
        } else {
            const pPlusPct = ((perfectPlusCount / data.result.totalCount) * 100).toFixed(4)
            headerLine = `## ${gradeInfo.grade} ${pPlusPct}% P+`
            const starSymbol = gradeInfo.grade === 'SS+' ? '✬' : '✯'
            subtextLine = `-# **${starSymbol} Perfect Combo** <:accuracy:1524441212428484659> ${msOffset}ms`
        }

        const values = [perfectPlusCount, perfectCount]
        const maxDigits = Math.max(...values.map((v) => String(v).length))

        statLines = [
            formatStatLine('Perfect+', perfectPlusCount, maxDigits),
            formatStatLine('Perfect', perfectCount, maxDigits),
        ]
    } else if (
        (data.result.grade === 'fullCombo' || data.result.combo === data.result.totalCount) &&
        data.result.good === 0 &&
        data.result.miss === 0 &&
        badCount === 0
    ) {
        const arcPct = (data.result.arcadeScore / 10000).toFixed(4)
        headerLine = `## ${gradeInfo.grade} ${arcPct}%`
        subtextLine = `-# **☆ Perfect Combo** <:accuracy:1524441212428484659> ${msOffset}ms`

        const values = [perfectPlusCount, perfectCount, data.result.great]
        const maxDigits = Math.max(...values.map((v) => String(v).length))

        statLines = [
            formatStatLine('Perfect+', perfectPlusCount, maxDigits),
            formatStatLine('Perfect', perfectCount, maxDigits),
            formatStatLine('Great', data.result.great, maxDigits),
        ]
    } else if (
        (data.result.grade === 'fullCombo' || data.result.combo === data.result.totalCount) &&
        data.result.good > 0 &&
        data.result.miss === 0 &&
        badCount === 0
    ) {
        const arcPct = (data.result.arcadeScore / 10000).toFixed(4)
        headerLine = `## ${gradeInfo.grade} ${arcPct}%`
        subtextLine = `-# **☆ Full Combo** <:accuracy:1524441212428484659> ${msOffset}ms`

        const values = [perfectPlusCount, perfectCount, data.result.great, data.result.good]
        const maxDigits = Math.max(...values.map((v) => String(v).length))

        statLines = [
            formatStatLine('Perfect+', perfectPlusCount, maxDigits),
            formatStatLine('Perfect', perfectCount, maxDigits),
            formatStatLine('Great', data.result.great, maxDigits),
            formatStatLine('Good', data.result.good, maxDigits),
        ]
    } else {
        const arcPct = (data.result.arcadeScore / 10000).toFixed(4)
        headerLine = `## ${gradeInfo.grade} ${arcPct}%`
        subtextLine = `-# **◯ Pass** <:accuracy:1524441212428484659> ${msOffset}ms`

        const values = [
            perfectPlusCount,
            perfectCount,
            data.result.great,
            data.result.good,
            badCount,
            missCount,
        ]
        const maxDigits = Math.max(...values.map((v) => String(v).length))

        statLines = [
            formatStatLine('Perfect+', perfectPlusCount, maxDigits),
            formatStatLine('Perfect', perfectCount, maxDigits),
            formatStatLine('Great', data.result.great, maxDigits),
            formatStatLine('Good', data.result.good, maxDigits),
            formatStatLine('Bad', badCount, maxDigits),
            formatStatLine('Miss', missCount, maxDigits),
        ]
    }

    const authorText = isPersonalBest ? `Personal best by ${player}` : `Replay by ${player}`

    const embed = new EmbedBuilder()
        .setAuthor({ name: authorText })
        .setDescription(
            `### ${properLevelLink}\n${headerLine}\n${subtextLine}\n` + statLines.join('\n'),
        )

    if (replay.level.cover.url) {
        embed.setThumbnail(replay.level.cover.url)
    }

    embed.setColor(gradeInfo.color as ColorResolvable)

    if (rank !== undefined) {
        if (rank === 1) {
            embed.setTitle(`🥇 __*NEW #1 RECORD*__ 🥇`)
        } else if (rank === 2) {
            embed.setTitle(`🥈 __*NEW #2 RECORD*__ 🥈`)
        } else if (rank === 3) {
            embed.setTitle(`🥉 __*NEW #3 RECORD*__ 🥉`)
        } else {
            const emojis = ['🎉', '🥳', '🎊']
            const emoji = emojis[Math.floor(Math.random() * emojis.length)] ?? '🎉'
            embed.setTitle(`${emoji} __*NEW #${rank} RECORD*__ ${emoji}`)
        }
    } else {
        embed.setTitle(`🎬 __*REPLAY RECORD*__ 🎬`)
    }

    return embed
}
