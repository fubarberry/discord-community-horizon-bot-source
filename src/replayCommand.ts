import { ReplayItem } from '@sonolus/core'
import { CommandInteraction, EmbedBuilder, SlashCommandBuilder } from 'discord.js'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fetchRecord, fetchReplayData, fetchReplayDetails, fetchReplaysPage } from './client.js'
import { config } from './config.js'
import { parseObjectId } from './objectId.js'
import { createAnnouncementEmbed } from './replays.js'
import { state } from './state.js'
import { cleanUsername } from './utils.js'

export const resolveSonolusUsername = async (query: string): Promise<string | undefined> => {
    const cleanedQuery = cleanUsername(query)
    if (cleanedQuery.includes('#')) {
        return cleanedQuery
    }

    // 1. Search in linked users database
    const linkedUsers = state.getLinkedUsers()
    const queryLower = cleanedQuery.toLowerCase()
    const match = Object.keys(linkedUsers).find((name) => name.toLowerCase().startsWith(queryLower))
    if (match) return match

    // 2. Scan recent replays list from server (up to 5 pages)
    let cursor: string | undefined
    for (let page = 0; page < 5; page++) {
        const list = await fetchReplaysPage(cursor)
        if (!list?.items.length) break

        for (const item of list.items) {
            const author = cleanUsername(item.author)
            if (author.toLowerCase().startsWith(queryLower)) {
                return author
            }
        }
        cursor = list.cursor
    }

    return undefined
}

export const replayCommand = {
    data: new SlashCommandBuilder()
        .setName('replay')
        .setDescription('Retrieve replay information')
        .addStringOption((option) =>
            option
                .setName('id')
                .setDescription('Replay ID or Coconut/Sonolus replay link')
                .setRequired(false),
        )
        .addStringOption((option) =>
            option
                .setName('sonolus_username')
                .setDescription('Sonolus username')
                .setRequired(false),
        )
        .addUserOption((option) =>
            option.setName('discord_user').setDescription('Discord user').setRequired(false),
        ),

    async execute(interaction: CommandInteraction) {
        if (!interaction.isChatInputCommand()) return

        const rawId = interaction.options.getString('id')
        const sonolusUsername = interaction.options.getString('sonolus_username')
        const discordUser = interaction.options.getUser('discord_user')

        const optionsCount = [rawId, sonolusUsername, discordUser].filter((o) => o !== null).length
        if (optionsCount === 0) {
            await interaction.reply({
                content:
                    'You must specify either a replay ID, a Sonolus username, or a Discord user.',
                ephemeral: true,
            })
            return
        }

        if (optionsCount > 1) {
            await interaction.reply({
                content:
                    'Please specify only one option: either a replay ID, a Sonolus username, or a Discord user.',
                ephemeral: true,
            })
            return
        }

        await interaction.deferReply()

        // 1. ID Option
        if (rawId !== null) {
            const parsed = parseObjectId(rawId, 'replays', config.serverUrl)
            if (!parsed.ok) {
                await interaction.editReply(parsed.error)
                return
            }

            const id = parsed.value.id
            let prefix = ''
            try {
                const levels = readdirSync(join('state', 'levels'))
                const firstLevel = levels[0]
                if (firstLevel) {
                    prefix = firstLevel.slice(0, firstLevel.lastIndexOf('-'))
                }
            } catch (e) {
                console.error('Failed to read level state for prefix detection:', e)
            }

            if (!prefix) {
                prefix = 'coconut-aurora-eclipse' // fallback prefix
            }

            const replayName = parsed.value.name ?? `${prefix}-${id}`
            try {
                const details = await fetchReplayDetails(replayName)
                if (!details) {
                    await interaction.editReply(`Could not find a replay matching ID "${id}".`)
                    return
                }

                const data = await fetchReplayData(details.item)
                if (!data) {
                    await interaction.editReply(`Failed to fetch data for replay ID "${id}".`)
                    return
                }

                const record = await fetchRecord(details.item)
                const embed = createAnnouncementEmbed(record, details.item, data, false)

                await interaction.editReply({ embeds: [embed] })
            } catch (error) {
                console.error(error)
                await interaction.editReply(`An error occurred while fetching replay ID "${id}".`)
            }
            return
        }

        // 2. Discord User Option / Sonolus Username Option
        let targetUsername = ''
        if (discordUser !== null) {
            // Find Sonolus usernames linked to this Discord ID
            const linkedUsers = state.getLinkedUsers()
            const foundUser = Object.entries(linkedUsers).find(
                (entry) => entry[1] === discordUser.id,
            )
            if (!foundUser) {
                await interaction.editReply(
                    `This Discord user has not been linked to a Sonolus username yet. Use \`/link\` first.`,
                )
                return
            }
            targetUsername = foundUser[0]
        } else if (sonolusUsername !== null) {
            const resolved = await resolveSonolusUsername(sonolusUsername)
            if (!resolved) {
                await interaction.editReply(
                    `Could not find a Sonolus user matching query "${sonolusUsername}".`,
                )
                return
            }
            targetUsername = resolved
        }

        try {
            // Fetch matching replays filtering by exact username keyword
            const items: ReplayItem[] = []
            let cursor: string | undefined
            for (let page = 0; page < 15; page++) {
                const list = await fetchReplaysPage(cursor, targetUsername)
                if (!list?.items.length) break
                items.push(...list.items)
                if (!list.cursor) break
                cursor = list.cursor
            }

            if (items.length === 0) {
                await interaction.editReply(`No replays found for user **${targetUsername}**.`)
                return
            }

            // Since keyword query results can be returned ascending (oldest first),
            // sort all retrieved items by their replay ID descending (newest first)
            const sortedItems = [...items].sort((a, b) => {
                const idA = +a.name.slice(a.name.lastIndexOf('-') + 1)
                const idB = +b.name.slice(b.name.lastIndexOf('-') + 1)
                return idB - idA
            })

            // Get 5 most recent replays
            const replays = sortedItems.slice(0, 5)
            const embeds: EmbedBuilder[] = []

            for (const replay of replays) {
                const data = await fetchReplayData(replay)
                if (!data) continue

                const record = await fetchRecord(replay)
                const embed = createAnnouncementEmbed(record, replay, data, false)
                embeds.push(embed)
            }

            if (embeds.length === 0) {
                await interaction.editReply(
                    `Failed to load replay data for user **${targetUsername}**.`,
                )
                return
            }

            await interaction.editReply({ embeds })
        } catch (error) {
            console.error(error)
            await interaction.editReply(
                `An error occurred while fetching replays for user **${targetUsername}**..`,
            )
        }
    },
}
