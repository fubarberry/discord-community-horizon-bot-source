import {
    AttachmentBuilder,
    CommandInteraction,
    PermissionFlagsBits,
    SlashCommandBuilder,
} from 'discord.js'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { getOrRequestSession } from './auth.js'
import { fetchLevelDetails, submitLevel, uploadLevelFile } from './client.js'
import { config } from './config.js'
import { findTrackedLevelName, parseObjectId } from './objectId.js'
import { state } from './state.js'
import { execute } from './utils.js'

export const fixBitrateCommand = {
    data: new SlashCommandBuilder()
        .setName('fixbitrate')
        .setDescription('Convert level audio to CBR (192k or 320k) and reupload to server')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addStringOption((option) =>
            option
                .setName('id')
                .setDescription(
                    'Level ID or Coconut/Sonolus chart link (not required inside a review thread)',
                )
                .setRequired(false),
        )
        .addStringOption((option) =>
            option
                .setName('bitrate')
                .setDescription('Target audio bitrate encoding (default: 192k)')
                .setRequired(false)
                .addChoices({ name: '192k', value: '192k' }, { name: '320k', value: '320k' }),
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

        const rawId = interaction.options.getString('id', false)
        const rawBitrate = interaction.options.getString('bitrate', false)
        const targetBitrate = rawBitrate === '320k' ? '320k' : '192k'

        let levelName = ''
        if (rawId) {
            const parsed = parseObjectId(rawId, 'levels', config.serverUrl)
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
            content: `Authenticated successfully! Processing audio bitrate conversion (${targetBitrate} CBR) for level **${levelName}**...`,
            embeds: [],
            files: [],
        })

        const inputPath = path.join('tmp', `input_${randomUUID()}.mp3`)
        const outputPath = path.join('tmp', `output_${randomUUID()}.mp3`)

        try {
            // 1. Fetch level details to obtain current level item and edit action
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
            if (!item.bgm.url) {
                await interaction.editReply(
                    `Level "${levelName}" does not have an audio file (bgm).`,
                )
                return
            }

            // 2. Download original audio file
            await interaction.editReply(
                `Downloading audio file for level **${item.title}** (\`${levelName}\`)...`,
            )
            const bgmResponse = await fetch(item.bgm.url)
            if (!bgmResponse.ok) {
                await interaction.editReply(
                    `Failed to download level audio from ${item.bgm.url}. Status: ${bgmResponse.status}`,
                )
                return
            }

            const bgmArrayBuffer = await bgmResponse.arrayBuffer()
            const bgmBuffer = Buffer.from(bgmArrayBuffer)

            await mkdir('tmp', { recursive: true })
            await writeFile(inputPath, bgmBuffer)

            // 3. Convert audio to CBR using throttled ffmpeg settings and chosen bitrate
            await interaction.editReply(
                `Converting audio to ${targetBitrate} CBR for **${item.title}**... This may take a while to complete.`,
            )

            const { success, data } = await execute([
                'nice',
                '-n',
                '19',
                'ffmpeg',
                '-y',
                '-i',
                inputPath,
                '-threads',
                '1',
                '-b:a',
                targetBitrate,
                outputPath,
            ])

            if (!success || !existsSync(outputPath)) {
                console.error('ffmpeg conversion error:', data)
                await interaction.editReply(`Audio conversion failed: ${data}`)
                return
            }

            const outputBuffer = await readFile(outputPath)
            if (outputBuffer.byteLength === 0) {
                await interaction.editReply(
                    'Audio conversion failed: converted output file is empty.',
                )
                return
            }

            // 4. Calculate SHA-1 hash of the converted audio
            const newHash = createHash('sha1').update(outputBuffer).digest('hex')

            // 5. Submit updated level metadata and reupload converted audio file to Sonolus server
            await interaction.editReply(`Uploading converted CBR audio file to server...`)
            const serializedValues = `type=edit&bgm=${newHash}`
            const submitResult = await submitLevel(levelName, serializedValues, sonolusSession)

            if (submitResult.hashes.includes(newHash)) {
                if (!submitResult.key) {
                    await interaction.editReply(
                        'Failed to initialize submission on server: upload key missing.',
                    )
                    return
                }

                const uploadSuccess = await uploadLevelFile(
                    levelName,
                    submitResult.key,
                    newHash,
                    outputBuffer,
                    sonolusSession,
                )

                if (!uploadSuccess) {
                    await interaction.editReply(
                        'Level submission initialized, but uploading converted audio file failed.',
                    )
                    return
                }
            }

            // 6. Send completion message in channel with converted audio file attached
            const attachmentName = `${levelName}_cbr.mp3`
            const attachment = new AttachmentBuilder(outputBuffer, { name: attachmentName })

            await interaction.editReply({
                content: `🎵 **Audio Bitrate Fix Complete!**\nLevel: **${item.title}** (\`${levelName}\`)\nAudio file has been successfully converted to ${targetBitrate} CBR and updated on the server.\nAttached below is the converted audio file.`,
                embeds: [],
                files: [attachment],
            })
        } catch (error) {
            console.error(`Error in fixbitrate command for ${levelName}:`, error)
            await interaction.editReply(
                `An error occurred during bitrate fix: ${error instanceof Error ? error.message : String(error)}`,
            )
        } finally {
            await rm(inputPath).catch(() => null)
            await rm(outputPath).catch(() => null)
        }
    },
}
