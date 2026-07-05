import { ReplayData, ReplayItem } from '@sonolus/core'
import { Client, ColorResolvable, EmbedBuilder } from 'discord.js'
import { setTimeout } from 'node:timers/promises'
import { fetchRecord, fetchReplayData, fetchReplays } from './client.js'
import { config } from './config.js'
import { state } from './state.js'
import { getChannels, getGradeInfo, sendToChannels } from './utils.js'

export const updateReplays = async (client: Client<true>) => {
    const channels = getChannels(client, config.replayChannels)

    while (true) {
        await setTimeout(config.interval)

        const replays = await fetchReplays()
        if (!replays) continue

        const newReplays = replays
            .map((replay) => ({
                id: +replay.name.slice(replay.name.lastIndexOf('-') + 1),
                replay,
            }))
            .filter(({ id }) => id > state.replay)
        if (!newReplays.length) continue

        state.replay = Math.max(...newReplays.map(({ id }) => id))

        for (const { replay } of newReplays) {
            if (replay.subtitle.startsWith('F ')) continue

            if (!replay.level.tags.some(({ icon }) => icon === 'heartHollow')) continue

            const record = await fetchRecord(replay)
            if (!record?.player) continue

            const replayData = await fetchReplayData(replay)
            if (!replayData) continue

            await sendToChannels(channels, {
                embeds: [
                    createAnnouncementEmbed(
                        record as { rank: number; player: string },
                        replay,
                        replayData,
                    ),
                ],
            })
        }
    }
}

export const formatStatLine = (label: string, value: number): string => {
    const totalWidth = 12
    const valueStr = String(value)
    const spacesNeeded = totalWidth - label.length - valueStr.length
    const spaces = ' '.repeat(spacesNeeded > 0 ? spacesNeeded : 1)
    return ` \`${label}${spaces}${valueStr}\``
}

export const createAnnouncementEmbed = (
    record: { rank?: number; player: string } | undefined,
    replay: ReplayItem,
    data: ReplayData,
) => {
    const player = record?.player ?? replay.author
    const rank = record?.rank

    let perfectPlusCount = 0
    for (let i = 0; i < data.inputs.judgment.length; i++) {
        if (data.inputs.judgment[i] === 1 && Math.abs(data.inputs.accuracy[i] ?? 0) <= 0.020) {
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

    // Correction: Link to the replay, not the level.
    const properReplayUrl = `${config.serverUrl}/replays/${replay.name}`
    const properLevelLink = `[[${replay.level.rating}] ${replay.level.title} - ${replay.level.artists}](${properReplayUrl})`

    const embed = new EmbedBuilder()
        .setAuthor({ name: `Personal best by ${player}` })
        .setDescription(
            `### ${properLevelLink}\n` +
                `## ${gradeInfo.grade} ${(data.result.arcadeScore / 10000).toFixed(4)}% (Acc: ${(data.result.accuracyScore / 10000).toFixed(4)}%)\n` +
                `${formatStatLine('Perfect+', perfectPlusCount)}\n` +
                `${formatStatLine('Perfect', data.result.perfect - perfectPlusCount)}\n` +
                `${formatStatLine('Great', data.result.great)}\n` +
                `${formatStatLine('Good', data.result.good)}\n` +
                `${formatStatLine('Bad', badCount)}\n` +
                formatStatLine('Miss', Math.max(0, data.result.miss - badCount)),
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
