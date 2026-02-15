import { Client } from 'discord.js'
import { setTimeout } from 'node:timers/promises'
import { fetchRecord, fetchReplays } from './client.js'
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

            await sendToChannels(
                channels,
                formatAnnouncement(record as { rank: number; player: string }, replay),
            )
        }
    }
}

const getRankIcon = (rank: number) => {
    if (rank === 1) return '🥇'
    if (rank === 2) return '🥈'
    if (rank === 3) return '🥉'
    const emojis = ['🎉', '🥳', '🎊']
    return emojis[Math.floor(Math.random() * emojis.length)]
}

const formatAnnouncement = (
    record: { rank: number; player: string },
    replay: { name: string; level: { title: string } },
) => {
    const rank = record.rank
    const levelUrl = `${config.serverUrl}/replays/${replay.name}`

    if (rank <= 3) {
        const levelLink = `[*${replay.level.title}*](${levelUrl})`
        const icon = getRankIcon(rank)
        const hashes = rank === 1 ? '#' : '##'
        const newRecordText = rank === 1 ? '__NEW #' + rank + ' RECORD ON__' : 'NEW #' + rank + ' RECORD ON'

        return `${hashes} ${icon} *${record.player} just placed a ${newRecordText}* ${levelLink}`
    }

    const levelLink = `[${replay.level.title}](${levelUrl})`
    return `## ${getRankIcon(rank)} ${record.player} just placed a NEW #${rank} RECORD ON ${levelLink}`
}
