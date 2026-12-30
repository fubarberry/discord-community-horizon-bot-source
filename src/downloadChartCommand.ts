import { LevelItem, ServerItemDetails, Srl } from '@sonolus/core'
import { AttachmentBuilder, CommandInteraction, SlashCommandBuilder } from 'discord.js'
import { chartDataDownloadName, prepareBgmFile } from './bgmFile.js'
import { fetchLevelDetails } from './client.js'
import { config } from './config.js'
import { findTrackedLevelName, parseObjectId } from './objectId.js'
import { fetchBytes } from './utils.js'

const DISCORD_ATTACHMENT_LIMIT = 25 * 1024 * 1024
const GZIP_MAGIC_0 = 0x1f
const GZIP_MAGIC_1 = 0x8b

const serverSlug = (): string => {
    const path = new URL(config.serverUrl).pathname.replace(/\/+$/, '')
    return path.split('/').filter(Boolean).at(-1) ?? ''
}

const candidateLevelNames = (parsed: { id: string; name?: string }): string[] => {
    const names: string[] = []
    if (parsed.name) names.push(parsed.name)

    try {
        const tracked = findTrackedLevelName(parsed.id, parsed.name)
        if (tracked) names.push(tracked)
    } catch {
        // Live lookup can still succeed when local level state is missing.
    }

    const slug = serverSlug()
    if (slug) names.push(`coconut-${slug}-${parsed.id}`)
    names.push(parsed.id)
    return [...new Set(names)]
}

const resolveLevelDetails = async (parsed: {
    id: string
    name?: string
}): Promise<ServerItemDetails<LevelItem> | undefined> => {
    for (const name of candidateLevelNames(parsed)) {
        const details = await fetchLevelDetails(name)
        if (details?.item) return details
    }
    return undefined
}

const isGzip = (bytes: Buffer): boolean =>
    bytes.length >= 2 && bytes[0] === GZIP_MAGIC_0 && bytes[1] === GZIP_MAGIC_1

const prepareChartDataFile = async (
    data: Srl | undefined,
    title: string,
    artists: string,
): Promise<{ ok: true; bytes: Buffer; filename: string } | { ok: false; reason: string }> => {
    if (!data?.url) {
        return { ok: false, reason: 'No chart data' }
    }

    const downloaded = await fetchBytes(data.url)
    if (!downloaded) {
        return { ok: false, reason: `Fetching ${data.url} failed` }
    }

    const bytes = Buffer.from(downloaded)
    if (bytes.byteLength === 0) {
        return { ok: false, reason: 'Chart data is empty' }
    }
    if (!isGzip(bytes)) {
        return { ok: false, reason: 'Chart data is not a gzip file' }
    }
    if (bytes.byteLength > DISCORD_ATTACHMENT_LIMIT) {
        return {
            ok: false,
            reason: `Chart data is too large to attach in Discord (${Math.ceil(bytes.byteLength / (1024 * 1024))} MB).`,
        }
    }

    return {
        ok: true,
        bytes,
        filename: chartDataDownloadName(title, artists),
    }
}

export const downloadChartCommand = {
    data: new SlashCommandBuilder()
        .setName('download-chart')
        .setDescription('Download a chart data file and its BGM')
        .addStringOption((option) =>
            option
                .setName('id')
                .setDescription('Chart ID or Coconut/Sonolus chart link')
                .setRequired(true),
        ),

    async execute(interaction: CommandInteraction) {
        if (!interaction.isChatInputCommand()) return

        const rawId = interaction.options.getString('id', true)
        const parsed = parseObjectId(rawId, 'levels', config.serverUrl)
        if (!parsed.ok) {
            await interaction.reply({
                content: parsed.error,
                ephemeral: true,
            })
            return
        }

        await interaction.deferReply()

        const details = await resolveLevelDetails(parsed.value)
        if (!details) {
            await interaction.editReply(`Could not find a level matching ID "${parsed.value.id}".`)
            return
        }

        const { item } = details
        const [chartFile, bgmFile] = await Promise.all([
            prepareChartDataFile(item.data, item.title, item.artists),
            prepareBgmFile(item.bgm, item.title, item.artists),
        ])

        if (!chartFile.ok) {
            await interaction.editReply(chartFile.reason)
            return
        }
        if (!bgmFile.ok) {
            await interaction.editReply(bgmFile.reason)
            return
        }

        await interaction.editReply({
            content: [
                `${item.title} - ${item.artists}`,
                `${config.serverUrl}/levels/${item.name}`,
                '',
                `Chart: ${chartFile.filename}`,
                `BGM: ${bgmFile.filename}`,
            ].join('\n'),
            files: [
                new AttachmentBuilder(chartFile.bytes, { name: chartFile.filename }),
                new AttachmentBuilder(bgmFile.bytes, { name: bgmFile.filename }),
            ],
        })
    },
}
