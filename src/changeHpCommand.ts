import { LevelData } from '@sonolus/core'
import { CommandInteraction, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js'
import { createHash } from 'node:crypto'
import { gunzipSync, gzipSync } from 'node:zlib'
import { getOrRequestSession } from './auth.js'
import { fetchLevelDetails, submitLevel, uploadLevelFile } from './client.js'
import { config } from './config.js'
import { findTrackedLevelName, parseObjectId } from './objectId.js'
import { state } from './state.js'

export const changeHpCommand = {
    data: new SlashCommandBuilder()
        .setName('change-hp')
        .setDescription('Download a level, edit the health (life) value, and reupload it')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addIntegerOption((option) =>
            option.setName('hp').setDescription('New health/life value').setRequired(true),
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

        const hp = interaction.options.getInteger('hp', true)
        const levelId = interaction.options.getString('level-id', false)

        let levelName = ''
        if (levelId) {
            const parsed = parseObjectId(levelId, 'levels', config.serverUrl)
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
            content: 'Authenticated successfully! Processing level HP change...',
            embeds: [],
            files: [],
        })

        try {
            // 1. Fetch level details with session to get actions
            const details = await fetchLevelDetails(levelName, sonolusSession)
            if (!details) {
                await interaction.editReply(`Fetching level details for "${levelName}" failed.`)
                return
            }

            const editAction = details.actions.find((a) => a.type === 'edit')
            if (!editAction) {
                await interaction.editReply(
                    'Failed to edit level: Your Sonolus account lacks permissions to edit levels on this server.',
                )
                return
            }

            const { item } = details
            if (!item.data.url) {
                await interaction.editReply(`Level "${levelName}" does not have a data URL.`)
                return
            }

            // 2. Download gzipped binary file from SRL
            const dataUrl = item.data.url
            const response = await fetch(dataUrl)
            if (!response.ok) {
                await interaction.editReply(
                    `Failed to download level data from ${dataUrl}. Status: ${response.status}`,
                )
                return
            }

            const arrayBuffer = await response.arrayBuffer()
            const buffer = Buffer.from(arrayBuffer)

            // 3. Decompress the gzip payload to extract the raw JSON text
            let levelData: LevelData
            try {
                const decompressed = gunzipSync(buffer)
                levelData = JSON.parse(decompressed.toString('utf8')) as LevelData
            } catch (error) {
                console.error(error)
                await interaction.editReply('Failed to decompress and parse level data JSON.')
                return
            }

            // 4. Modify the required life parameters in the JSON object
            let modified = false
            if (Array.isArray(levelData.entities)) {
                for (const entity of levelData.entities) {
                    if (Array.isArray(entity.data)) {
                        for (const field of entity.data) {
                            if (field.name === 'life' && 'value' in field) {
                                field.value = hp
                                modified = true
                            }
                        }
                    }
                }
            }

            if (!modified) {
                await interaction.editReply(
                    `Could not find any 'life' field in the level data to modify.`,
                )
                return
            }

            // 5. Re-compress the updated JSON back into a gzip binary block
            const updatedJsonBuffer = Buffer.from(JSON.stringify(levelData), 'utf8')
            const updatedGzipped = gzipSync(updatedJsonBuffer)

            // 6. Calculate the new hash
            const newHash = createHash('sha1').update(updatedGzipped).digest('hex')

            // 7. Prepare serialized form values (partial update of level data)
            const serializedValues = `type=edit&data=${newHash}`

            // 8. Step A: Initialize submit
            const submitResult = await submitLevel(levelName, serializedValues, sonolusSession)

            // 9. Step B: Upload file if requested by the server
            const hashesToUpload = submitResult.hashes
            if (hashesToUpload.includes(newHash)) {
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
                    updatedGzipped,
                    sonolusSession,
                )
                if (!uploadSuccess) {
                    await interaction.editReply(
                        'Level submission initialized, but uploading the level file failed.',
                    )
                    return
                }
            }

            await interaction.editReply(
                `Successfully changed HP value to **${hp}** and updated level **${item.title} (${levelName})**!`,
            )
        } catch (error) {
            console.error(error)
            await interaction.editReply(
                `An error occurred: ${error instanceof Error ? error.message : String(error)}`,
            )
        }
    },
}
