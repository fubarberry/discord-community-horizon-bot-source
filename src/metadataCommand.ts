import { LevelData, Srl, UseItem } from '@sonolus/core'
import {
    AttachmentBuilder,
    CommandInteraction,
    SendableChannels,
    SlashCommandBuilder,
} from 'discord.js'
import { webcrypto } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { unzip } from 'node:zlib'
import { prepareBgmDelivery } from './bgmFile.js'
import { fetchLevelDetails } from './client.js'
import { config } from './config.js'
import { findTrackedLevelName, parseObjectId } from './objectId.js'
import { state } from './state.js'
import { execute, fetchBytes } from './utils.js'

export const metadataCommand = {
    data: new SlashCommandBuilder()
        .setName('metadata')
        .setDescription('Check level metadata')
        .addStringOption((option) =>
            option
                .setName('id')
                .setDescription('Level ID or Coconut/Sonolus chart link')
                .setRequired(false),
        ),

    async execute(interaction: CommandInteraction) {
        if (!interaction.isChatInputCommand()) return
        if (!interaction.channel?.isSendable()) return

        const rawId = interaction.options.getString('id', false)

        let name = ''
        if (rawId) {
            const parsed = parseObjectId(rawId, 'levels', config.serverUrl)
            if (!parsed.ok) {
                await interaction.reply({
                    content: parsed.error,
                    ephemeral: true,
                })
                return
            }

            try {
                const match = findTrackedLevelName(parsed.value.id, parsed.value.name)
                if (match) {
                    name = match
                } else {
                    await interaction.reply({
                        content: `Could not find a level matching ID "${parsed.value.id}".`,
                        ephemeral: true,
                    })
                    return
                }
            } catch (error) {
                console.error(error)
                await interaction.reply({
                    content: 'An error occurred while accessing level data.',
                    ephemeral: true,
                })
                return
            }
        } else {
            const reviewLevelName = state.findReviewLevelByThreadId(interaction.channelId)
            if (reviewLevelName) {
                name = reviewLevelName
            } else {
                await interaction.reply({
                    content:
                        'You must provide a level ID when using this command outside of a review thread.',
                    ephemeral: true,
                })
                return
            }
        }

        await interaction.deferReply()

        const details = await fetchLevelDetails(name)
        if (!details) {
            await interaction.editReply(`Fetching ${name} failed`)
            return
        }

        const { item } = details
        const scoreSystem =
            (item as { scoreSystem?: string }).scoreSystem ??
            (details as { scoreSystem?: string }).scoreSystem

        const bgmDelivery = await prepareBgmDelivery(item.bgm, item.title, item.artists)
        const files: AttachmentBuilder[] = []
        let bgmText = getResourceText('BGM', item.bgm)
        if (bgmDelivery.mode === 'link') {
            bgmText = `BGM: [${bgmDelivery.filename}](<${bgmDelivery.url}>)`
        } else if (bgmDelivery.mode === 'file') {
            files.push(new AttachmentBuilder(bgmDelivery.bytes, { name: bgmDelivery.filename }))
            bgmText = `BGM: ${bgmDelivery.filename}`
        } else if (item.bgm.url) {
            bgmText = `${getResourceText('BGM', item.bgm)}\n${bgmDelivery.reason}`
        }

        await interaction.editReply({
            content: [
                `${item.title} - ${item.artists}`,
                `${config.serverUrl}/levels/${name}`,
                '',
                getUseItemText(item.useSkin, 'Skin', 'skins'),
                getUseItemText(item.useBackground, 'Background', 'backgrounds'),
                getUseItemText(item.useEffect, 'Effect', 'effects'),
                getUseItemText(item.useParticle, 'Particle', 'particles'),
                `Score System: ${scoreSystem ?? 'Not present'}`,
                '',
                getResourceText('Cover', item.cover),
                bgmText,
                getResourceText('Preview', item.preview),
                getResourceText('Data', item.data),
            ].join('\n'),
            files,
        })

        const replyMessage = await interaction.fetchReply()
        void processResource(interaction.channel, replyMessage.id, 'Processing cover...', () =>
            processCover(item.cover),
        )
        void processResource(interaction.channel, replyMessage.id, 'Processing bgm...', () =>
            processBgm(item.bgm),
        )
        void processResource(interaction.channel, replyMessage.id, 'Processing preview...', () =>
            processPreview(item.preview),
        )
        void processResource(interaction.channel, replyMessage.id, 'Processing data...', () =>
            processData(item.data),
        )
    },
}

const getUseItemText = (
    useItem: UseItem<{ name: string; title: string }>,
    title: string,
    type: string,
) => {
    if (useItem.useDefault) return `${title}: None`

    return `${title}: [${useItem.item.title}](<${config.serverUrl}/${type}/${useItem.item.name}>)`
}

const getResourceText = (title: string, srl: Srl | undefined) => {
    if (!srl?.url) return `${title}: None`

    return `${title}: [${srl.hash ?? 'Unknown'}](<${srl.url ?? ''}>)`
}

const processResource = async (
    channel: SendableChannels,
    messageReference: string,
    initialContent: string,
    processor: () => Promise<string>,
) => {
    const message = await channel.send({
        content: initialContent,
        reply: { messageReference },
        flags: 'SuppressEmbeds',
    })

    let content: string
    try {
        content = await processor()
    } catch (error) {
        content = error instanceof Error ? error.message : String(error)
    }

    await message.edit(content)
}

const processCover = async (cover: Srl) => {
    if (!cover.url) return 'No cover'

    const [path, , size] = await downloadResource(cover.url)

    const meta = await probe(path)

    await rm(path).catch(console.error)

    return [`Cover: ${cover.hash ?? 'Unknown'}`, `Size: ${size}`, ...meta].join('\n')
}

const processBgm = async (bgm: Srl) => {
    if (!bgm.url) return 'No bgm'

    const [path, , size] = await downloadResource(bgm.url)

    const meta = await probe(path)

    await rm(path).catch(console.error)

    return [`Bgm: ${bgm.hash ?? 'Unknown'}`, `Size: ${size}`, ...meta].join('\n')
}

const processPreview = async (preview: Srl | undefined) => {
    if (!preview?.url) return 'No preview'

    const [path, , size] = await downloadResource(preview.url)

    const meta = await probe(path)

    await rm(path).catch(console.error)

    return [`Preview: ${preview.hash ?? 'Unknown'}`, `Size: ${size}`, ...meta].join('\n')
}

const processData = async (data: Srl) => {
    if (!data.url) return 'No data'

    const [path, bytes, size] = await downloadResource(data.url)

    let meta: string[]
    try {
        const buffer = await new Promise<Buffer>((resolve, reject) => {
            unzip(bytes, (error, buffer) => {
                if (error) {
                    reject(error)
                    return
                }

                resolve(buffer)
            })
        })
        const levelData = JSON.parse(buffer.toString('utf-8')) as LevelData

        const initialization = levelData.entities[0]
        if (initialization?.archetype !== 'Initialization')
            throw new Error('Invalid level: Initialization not found')

        meta = [
            `Offset: ${levelData.bgmOffset}`,
            `BPM: ${levelData.entities
                .filter((entity) => entity.archetype === '#BPM_CHANGE')
                .map(
                    (entity) =>
                        (
                            entity.data.find((data) => data.name === '#BPM') as
                                | { value: number }
                                | undefined
                        )?.value,
                )
                .join(' ')}`,
        ]
    } catch (error) {
        meta = [error instanceof Error ? error.message : String(error)]
    }

    await rm(path).catch(console.error)

    return [`Data: ${data.hash ?? 'Unknown'}`, `Size: ${size}`, ...meta].join('\n')
}

const downloadResource = async (url: string) => {
    const bytes = await fetchBytes(url)
    if (!bytes) throw new Error(`Fetching ${url} failed`)

    let size = bytes.length
    let unit = 'B'
    if (size >= 1000) {
        size /= 1024
        unit = 'KB'
    }
    if (size >= 1000) {
        size /= 1024
        unit = 'MB'
    }

    await mkdir('./tmp', { recursive: true })
    const path = `./tmp/${webcrypto.randomUUID()}`

    await writeFile(path, bytes)

    return [path, bytes, `${Math.ceil(size * 100) / 100} ${unit}`] as const
}

const probe = async (path: string) => {
    const ffprobe = config.ffprobe ?? 'ffprobe'
    const { success, data } = await execute([
        ffprobe,
        '-v',
        'quiet',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        path,
    ])
    if (!success) return [data]

    const { format, streams } = JSON.parse(data) as {
        format?: {
            format_name: string
            duration?: string
        }
        streams?: {
            codec_type: string
            codec_name: string
            bit_rate?: string
            width?: number
            height?: number
        }[]
    }
    if (!format) return ['Not media file']

    const warnings: string[] = []

    if (format.format_name.toLowerCase().includes('ogg')) {
        warnings.push('WARNING: Audio type is ogg')
    }

    const streamLines = (streams ?? []).map((stream, i) => {
        if (stream.codec_type === 'audio' && stream.codec_name) {
            const codecLower = stream.codec_name.toLowerCase()
            if (
                codecLower.includes('ogg') ||
                codecLower.includes('vorbis') ||
                codecLower.includes('opus')
            ) {
                if (!warnings.includes('WARNING: Audio type is ogg')) {
                    warnings.push('WARNING: Audio type is ogg')
                }
            }

            if (stream.bit_rate) {
                const rate = parseInt(stream.bit_rate, 10)
                if (!isNaN(rate) && rate > 0) {
                    if (rate % 8000 !== 0) {
                        warnings.push('WARNING: Audio bitrate is VBR')
                    }
                }
            }
        }

        return join(
            `Stream #${i + 1}:`,
            stream.codec_type,
            stream.codec_name,
            stream.bit_rate,
            stream.width && stream.height ? `${stream.width}x${stream.height}` : undefined,
        )
    })

    return [join('File:', format.format_name, format.duration), ...streamLines, ...warnings]
}

const join = (...terms: (string | undefined)[]) => terms.filter((term) => !!term).join(' ')
