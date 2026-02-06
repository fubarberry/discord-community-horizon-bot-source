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
            if (!record) continue

            await sendToChannels(
                channels,
                `New ${record.rank} Record: ${config.serverUrl}/replays/${replay.name}`,
            )
        }
    }
}
