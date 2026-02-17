import { ReplayData, ReplayItem } from '@sonolus/core'
import { Client, EmbedBuilder } from 'discord.js'
import { setTimeout } from 'node:timers/promises'
import { fetchRecord, fetchReplayData, fetchReplays } from './client.js'
import { config } from './config.js'
import { state } from './state.js'
import { getChannels, sendToChannels } from './utils.js'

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
            if (!record || !record.player) continue

            const replayData = await fetchReplayData(replay)
            if (!replayData) continue

            await sendToChannels(
                channels,
                { embeds: [createAnnouncementEmbed(record as { rank: number; player: string }, replay, replayData)] },
            )
        }
    }
}

const createAnnouncementEmbed = (
    record: { rank: number; player: string },
    replay: ReplayItem,
    data: ReplayData
) => {
    const rank = record.rank

    // Correction: `replay.level` object has `name`. Use that.
    const properLevelUrl = `${config.serverUrl}/levels/${replay.level.name || replay.name}` // fallback
    const properLevelLink = `[${replay.level.title} - ${replay.level.artists}](${properLevelUrl})`

    const embed = new EmbedBuilder()
        .setDescription(
            `### ${properLevelLink}\n` +
            `By: ***${record.player}***\n\n` +
            `${mapGrade(data.result.grade)} ${data.result.arcadeScore} ${data.result.accuracyScore} | ${data.result.perfect} / ${data.result.great} / ${data.result.good} / ${data.result.miss}`
        )

    if (replay.level.cover.url) {
        embed.setThumbnail(replay.level.cover.url)
    }

    if (rank === 1) {
        embed.setTitle(`🥇 *__NEW #1 RECORD__* 🥇`)
        embed.setColor(0xde9900)
    } else if (rank === 2) {
        embed.setTitle(`🥈 *NEW #2 RECORD* 🥈`)
        embed.setColor(0xa7a7a7)
    } else if (rank === 3) {
        embed.setTitle(`🥉 *NEW #3 RECORD* 🥉`)
        embed.setColor(0xab5000)
    } else {
        const emojis = ['🎉', '🥳', '🎊']
        const emoji = emojis[Math.floor(Math.random() * emojis.length)]
        embed.setTitle(`${emoji} NEW #${rank} RECORD ${emoji}`)
    }

    return embed
}

const mapGrade = (grade: string) => {
    switch (grade) {
        case 'allPerfect': return 'AP'
        case 'fullCombo': return 'FC'
        default: return grade.toUpperCase()
    }
}
