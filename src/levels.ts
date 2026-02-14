import { Client, EmbedBuilder } from 'discord.js'
import { setTimeout } from 'node:timers/promises'
import { fetchLevelDetails, fetchLevels } from './client.js'
import { config } from './config.js'
import { state } from './state.js'
import { localize } from './localize.js'
import { getChannels, sendToChannels } from './utils.js'

export const updateLevels = async (client: Client<true>) => {
    const channels = getChannels(client, config.levelChannels)

    while (true) {
        await setTimeout(config.interval)

        const levels = await fetchLevels()
        if (!levels) continue

        for (const { name, rating, title, artists, author, tags, cover } of levels) {
            if (state.hasLevel(name)) continue
            state.addLevel(name)

            const details = await fetchLevelDetails(name)
            const tagList = tags
                .slice(3)
                .map(({ title }) => localize(title))
                .join(', ')

            const embed = new EmbedBuilder()
                .setTitle(`[${rating}] ${title} - ${artists}`)
                .setURL(`${config.serverUrl}/levels/${name}`)
                .setAuthor({ name: `By ${author}` })
                .setDescription(details?.description || null)
                .setColor(0x0099ff)
                .addFields({ name: 'Tags', value: tagList })

            if (cover.url) {
                embed.setThumbnail(cover.url)
            }

            await sendToChannels(channels, { embeds: [embed] })
        }
    }
}
