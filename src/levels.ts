import { Client } from 'discord.js'
import { setTimeout } from 'node:timers/promises'
import { fetchLevels } from './client.js'
import { config } from './config.js'
import { state } from './state.js'
import { getChannels, sendToChannels } from './utils.js'

export const updateLevels = async (client: Client<true>) => {
    const channels = getChannels(client, config.levelChannels)

    while (true) {
        await setTimeout(config.interval)

        const levels = await fetchLevels()
        if (!levels) continue

        for (const { name } of levels) {
            if (state.hasLevel(name)) continue
            state.addLevel(name)

            await sendToChannels(channels, `New Level: ${config.serverUrl}/levels/${name}`)
        }
    }
}
