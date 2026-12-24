import { ServerFileOption, ServerForm, ServerOption } from '@sonolus/core'
import { CommandInteraction, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js'
import { createHash } from 'node:crypto'
import { getOrRequestSession } from './auth.js'
import { prepareChartFile } from './chartFile.js'
import { fetchLevelDetails, submitLevel, uploadLevelFile } from './client.js'
import { config } from './config.js'
import { findTrackedLevelName, parseObjectId } from './objectId.js'
import { state } from './state.js'

const isLevelDataFileOption = (option: ServerOption): option is ServerFileOption => {
    if (option.type !== 'file') return false
    if (option.validation?.type === 'levelData') return true
    const query = option.query.toLowerCase()
    return query === 'data' || query === 'leveldata'
}

const findChartDataTarget = (
    actions: ServerForm[],
): { action: ServerForm; option: ServerFileOption } | undefined => {
    const editAction = actions.find((action) => action.type === 'edit')
    const editOption = editAction?.options.find(isLevelDataFileOption)
    if (editAction && editOption) {
        return { action: editAction, option: editOption }
    }

    for (const action of actions) {
        const option = action.options.find(isLevelDataFileOption)
        if (option) return { action, option }
    }

    return undefined
}

const downloadAttachment = async (url: string): Promise<Buffer | undefined> => {
    try {
        const response = await fetch(url, { signal: AbortSignal.timeout(config.timeout) })
        if (!response.ok) {
            console.error(
                `Failed to download chart attachment: ${response.status} ${response.statusText}`,
            )
            return
        }

        const arrayBuffer = await response.arrayBuffer()
        return Buffer.from(arrayBuffer)
    } catch (error) {
        console.error('Error downloading chart attachment:', error)
        return
    }
}

export const changeChartCommand = {
    data: new SlashCommandBuilder()
        .setName('change-chart')
        .setDescription('Replace a level chart with an attached Sonolus LevelData file')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addAttachmentOption((option) =>
            option
                .setName('chart')
                .setDescription('Gzip-compressed Sonolus LevelData JSON (usually a .json file)')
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

        const attachment = interaction.options.getAttachment('chart', true)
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

        if (attachment.size === 0) {
            await interaction.editReply('The attached chart file is empty.')
            return
        }

        await interaction.editReply(`Downloading attached chart file **${attachment.name}**...`)

        const downloaded = await downloadAttachment(attachment.url)
        if (!downloaded) {
            await interaction.editReply('Failed to download the attached chart file from Discord.')
            return
        }

        const prepared = prepareChartFile(downloaded, attachment.name)
        if (!prepared.ok) {
            await interaction.editReply(prepared.error)
            return
        }

        const sonolusSession = await getOrRequestSession(interaction)
        if (!sonolusSession) return

        await interaction.editReply({
            content: 'Authenticated successfully! Uploading chart data...',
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

            const target = findChartDataTarget(details.actions)
            if (!target) {
                await interaction.editReply(
                    'The server did not expose a chart data field on this level, so the chart was not changed.',
                )
                return
            }

            const sized = prepareChartFile(downloaded, attachment.name, {
                minSize: target.option.validation?.minSize,
                maxSize: target.option.validation?.maxSize,
            })
            if (!sized.ok) {
                await interaction.editReply(sized.error)
                return
            }

            const { item } = details
            const newHash = createHash('sha1').update(sized.gzipped).digest('hex')
            if (item.data.hash === newHash) {
                await interaction.editReply(
                    `Level **${item.title} (${levelName})** already uses this chart file.`,
                )
                return
            }

            const params = new URLSearchParams()
            params.append('type', target.action.type)
            params.append(target.option.query, newHash)
            const submitResult = await submitLevel(levelName, params.toString(), sonolusSession)

            if (submitResult.hashes.includes(newHash)) {
                if (!submitResult.key) {
                    await interaction.editReply(
                        'Failed to initialize submission on the server: upload key missing.',
                    )
                    return
                }

                const uploadSuccess = await uploadLevelFile(
                    levelName,
                    submitResult.key,
                    newHash,
                    sized.gzipped,
                    sonolusSession,
                )
                if (!uploadSuccess) {
                    await interaction.editReply(
                        'Level submission initialized, but uploading the chart file failed.',
                    )
                    return
                }
            }

            await interaction.editReply(
                `Successfully replaced the chart data for **${item.title} (${levelName})**.`,
            )
        } catch (error) {
            console.error(error)
            await interaction.editReply(
                `An error occurred: ${error instanceof Error ? error.message : String(error)}`,
            )
        }
    },
}
