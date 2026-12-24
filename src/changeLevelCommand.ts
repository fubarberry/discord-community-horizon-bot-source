import { ServerForm, ServerOption } from '@sonolus/core'
import { CommandInteraction, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js'
import { getOrRequestSession } from './auth.js'
import { fetchLevelDetails, submitLevel } from './client.js'
import { config } from './config.js'
import { findTrackedLevelName, parseObjectId } from './objectId.js'
import { state } from './state.js'

const isRatingOption = (option: ServerOption): boolean => {
    const query = option.query.toLowerCase()
    const name = option.name.toLowerCase()
    if (query === 'rating' || name === '#rating' || name === 'rating') return true
    return query.includes('rating') && !query.includes('min') && !query.includes('max')
}

const findRatingTarget = (
    actions: ServerForm[],
): { action: ServerForm; option: ServerOption } | undefined => {
    const editAction = actions.find((action) => action.type === 'edit')
    const editOption = editAction?.options.find(isRatingOption)
    if (editAction && editOption) {
        return { action: editAction, option: editOption }
    }

    for (const action of actions) {
        const option = action.options.find(isRatingOption)
        if (option) return { action, option }
    }

    return undefined
}

const validateRatingValue = (level: number, option: ServerOption): string | undefined => {
    if (option.type === 'slider') {
        if (level < option.min || level > option.max) {
            return `Level must be between ${option.min} and ${option.max} on this server.`
        }
        if (option.step > 0) {
            const steps = (level - option.min) / option.step
            if (Math.abs(steps - Math.round(steps)) > 1e-6) {
                return `Level must follow the server step of ${option.step}.`
            }
        }
        return undefined
    }

    if (option.type === 'text' || option.type === 'textArea') {
        return undefined
    }

    return `The server rating field uses unsupported type "${option.type}".`
}

export const changeLevelCommand = {
    data: new SlashCommandBuilder()
        .setName('change-level')
        .setDescription("Update a chart's difficulty rating (level) on the Sonolus server")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addIntegerOption((option) =>
            option
                .setName('level')
                .setDescription('New difficulty rating / level value')
                .setRequired(true),
        )
        .addStringOption((option) =>
            option
                .setName('level-id')
                .setDescription(
                    'Level ID or Coconut/Sonolus chart link (not required inside a review thread)',
                )
                .setRequired(false),
        ),

    async execute(interaction: CommandInteraction) {
        if (!interaction.isChatInputCommand()) return

        if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
            await interaction.reply({
                content: 'You do not have permission to run this command. Administrators only.',
                ephemeral: true,
            })
            return
        }

        await interaction.deferReply()

        const level = interaction.options.getInteger('level', true)
        const rawLevelId = interaction.options.getString('level-id', false)

        let levelName = ''
        if (rawLevelId) {
            const parsed = parseObjectId(rawLevelId, 'levels', config.serverUrl)
            if (!parsed.ok) {
                await interaction.editReply(parsed.error)
                return
            }

            try {
                const match = findTrackedLevelName(parsed.value.id, parsed.value.name)
                if (match) {
                    levelName = match
                } else {
                    await interaction.editReply(
                        `Could not find a level matching ID "${parsed.value.id}".`,
                    )
                    return
                }
            } catch (error) {
                console.error(error)
                await interaction.editReply('An error occurred while accessing level data.')
                return
            }
        } else {
            const reviewLevelName = state.findReviewLevelByThreadId(interaction.channelId)
            if (reviewLevelName) {
                levelName = reviewLevelName
            } else {
                await interaction.editReply(
                    'You must provide a level ID when using this command outside of a review thread.',
                )
                return
            }
        }

        const sonolusSession = await getOrRequestSession(interaction)
        if (!sonolusSession) return

        await interaction.editReply({
            content: 'Authenticated successfully! Processing level rating change...',
            embeds: [],
            files: [],
        })

        try {
            const details = await fetchLevelDetails(levelName, sonolusSession)
            if (!details) {
                await interaction.editReply(`Fetching level details for "${levelName}" failed.`)
                return
            }

            const editAction = details.actions.find((action) => action.type === 'edit')
            if (!editAction && details.actions.length === 0) {
                await interaction.editReply(
                    'Failed to edit level: Your Sonolus account lacks permissions to edit levels on this server.',
                )
                return
            }

            const target = findRatingTarget(details.actions)
            if (!target) {
                await interaction.editReply(
                    'The server did not expose a rating/level field on this chart, so the level was not changed.',
                )
                return
            }

            const validationError = validateRatingValue(level, target.option)
            if (validationError) {
                await interaction.editReply(validationError)
                return
            }

            const { item } = details
            if (item.rating === level) {
                await interaction.editReply(
                    `Level **${item.title} (${levelName})** is already rated **${level}**.`,
                )
                return
            }

            const params = new URLSearchParams()
            params.append('type', target.action.type)
            params.append(target.option.query, String(level))
            await submitLevel(levelName, params.toString(), sonolusSession)

            const updated = await fetchLevelDetails(levelName, sonolusSession)
            const confirmed = updated?.item.rating
            if (confirmed !== undefined && confirmed !== level) {
                await interaction.editReply(
                    `Submitted a level change for **${item.title} (${levelName})**, but the server still reports rating **${confirmed}**.`,
                )
                return
            }

            await interaction.editReply(
                `Successfully changed level from **${item.rating}** to **${level}** for **${item.title} (${levelName})**.`,
            )
        } catch (error) {
            console.error(error)
            await interaction.editReply(
                `An error occurred: ${error instanceof Error ? error.message : String(error)}`,
            )
        }
    },
}
