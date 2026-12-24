import {
    ItemType,
    ServerFileOption,
    ServerForm,
    ServerOption,
    ServerServerItemOption,
    ServerToggleOption,
} from '@sonolus/core'
import {
    Attachment,
    ChatInputCommandInteraction,
    CommandInteraction,
    SlashCommandBuilder,
} from 'discord.js'
import { createHash } from 'node:crypto'
import { getOrRequestSession } from './auth.js'
import { prepareChartFile } from './chartFile.js'
import { collectUploadChartTags, encodeResolvedTagNames, findTagOption } from './chartTags.js'
import {
    createLevel,
    fetchItemDetails,
    fetchLevelItemInfo,
    uploadCreatedLevelFiles,
} from './client.js'
import { config } from './config.js'
import { localize } from './localize.js'
import { parseObjectId, SonolusObjectKind } from './objectId.js'

type DownloadedFile = {
    name: string
    bytes: Buffer
}

type FileRole = 'cover' | 'bgm' | 'preview' | 'data'

const FILE_ROLE_BY_VALIDATION: Record<string, FileRole> = {
    levelCover: 'cover',
    levelBgm: 'bgm',
    levelPreview: 'preview',
    levelData: 'data',
}

const FILE_ROLE_BY_QUERY: Record<string, FileRole> = {
    cover: 'cover',
    bgm: 'bgm',
    preview: 'preview',
    data: 'data',
    leveldata: 'data',
}

const TITLE_QUERIES = ['title']
const ARTISTS_QUERIES = ['artists', 'artist']
const DESCRIPTION_QUERIES = ['description']
const KEYWORDS_QUERIES = ['keywords', 'keyword']
const PRIVATE_QUERIES = ['private']

type CosmeticItemType = Extract<ItemType, 'skin' | 'background' | 'effect' | 'particle'>

type CosmeticRequest = {
    optionName: 'skin' | 'background' | 'sfx' | 'particle'
    itemType: CosmeticItemType
    kind: SonolusObjectKind
    label: string
    raw: string
}

const COSMETIC_FIELDS: Omit<CosmeticRequest, 'raw'>[] = [
    { optionName: 'skin', itemType: 'skin', kind: 'skins', label: 'skin' },
    { optionName: 'background', itemType: 'background', kind: 'backgrounds', label: 'background' },
    { optionName: 'sfx', itemType: 'effect', kind: 'effects', label: 'SFX' },
    { optionName: 'particle', itemType: 'particle', kind: 'particles', label: 'particle' },
]

const downloadAttachment = async (attachment: Attachment): Promise<DownloadedFile | undefined> => {
    try {
        const response = await fetch(attachment.url, {
            signal: AbortSignal.timeout(config.timeout),
        })
        if (!response.ok) {
            console.error(
                `Failed to download attachment ${attachment.name}: ${response.status} ${response.statusText}`,
            )
            return
        }

        return {
            name: attachment.name,
            bytes: Buffer.from(await response.arrayBuffer()),
        }
    } catch (error) {
        console.error(`Error downloading attachment ${attachment.name}:`, error)
        return
    }
}

const sha1 = (bytes: Buffer): string => createHash('sha1').update(bytes).digest('hex')

const fileRoleOf = (option: ServerFileOption): FileRole | undefined => {
    const validationType = option.validation?.type
    if (validationType && FILE_ROLE_BY_VALIDATION[validationType]) {
        return FILE_ROLE_BY_VALIDATION[validationType]
    }
    return FILE_ROLE_BY_QUERY[option.query.toLowerCase()]
}

const optionName = (option: ServerOption): string => localize(option.name)

const matchesQuery = (option: ServerOption, aliases: string[]): boolean => {
    const query = option.query.toLowerCase()
    const name = optionName(option).toLowerCase()
    return aliases.some((alias) => query === alias || name === alias)
}

const isRatingOption = (option: ServerOption): boolean => {
    const query = option.query.toLowerCase()
    const name = optionName(option).toLowerCase()
    if (query === 'rating' || name === 'rating') return true
    return query.includes('rating') && !query.includes('min') && !query.includes('max')
}

const findCreateForm = (creates: ServerForm[] | undefined): ServerForm | undefined => {
    if (!creates || creates.length === 0) return undefined
    return creates.find((form) => form.type === 'create') ?? creates[0]
}

const findFileOption = (form: ServerForm, role: FileRole): ServerFileOption | undefined => {
    return form.options.find((option): option is ServerFileOption => {
        return option.type === 'file' && fileRoleOf(option) === role
    })
}

const findTextOption = (form: ServerForm, aliases: string[]): ServerOption | undefined => {
    return form.options.find(
        (option) =>
            (option.type === 'text' || option.type === 'textArea') && matchesQuery(option, aliases),
    )
}

const findServerItemOption = (
    form: ServerForm,
    itemType: CosmeticItemType,
): ServerServerItemOption | undefined => {
    return form.options.find(
        (option): option is ServerServerItemOption =>
            option.type === 'serverItem' && option.itemType === itemType,
    )
}

const findPrivateOption = (form: ServerForm): ServerToggleOption | undefined => {
    return form.options.find(
        (option): option is ServerToggleOption =>
            option.type === 'toggle' && matchesQuery(option, PRIVATE_QUERIES),
    )
}

const serverAddress = (): string => config.serverUrl.replace(/\/+$/, '')

const serverSlug = (): string => {
    const path = new URL(config.serverUrl).pathname.replace(/\/+$/, '')
    return path.split('/').filter(Boolean).at(-1) ?? ''
}

const candidateItemNames = (parsed: { id: string; name?: string }): string[] => {
    const names: string[] = []
    if (parsed.name) names.push(parsed.name)
    const slug = serverSlug()
    if (slug) names.push(`coconut-${slug}-${parsed.id}`)
    names.push(parsed.id)
    return [...new Set(names)]
}

const encodeServerItem = (name: string): string =>
    JSON.stringify({ address: serverAddress(), name })

const replyLinkedObjectError = async (
    interaction: ChatInputCommandInteraction,
    message: string,
) => {
    try {
        await interaction.deleteReply()
    } catch (error) {
        console.error(error)
    }
    await interaction.followUp({ content: message, ephemeral: true })
}

const resolveLinkedItem = async (
    raw: string,
    kind: SonolusObjectKind,
    label: string,
    sonolusSession: string,
): Promise<{ ok: true; name: string } | { ok: false; error: string }> => {
    const parsed = parseObjectId(raw, kind, config.serverUrl)
    if (!parsed.ok) {
        return { ok: false, error: `Could not resolve the ${label}: ${parsed.error}` }
    }

    for (const candidate of candidateItemNames(parsed.value)) {
        const details = await fetchItemDetails<{ name: string }>(kind, candidate, sonolusSession)
        if (details?.item.name) {
            return { ok: true, name: details.item.name }
        }
    }

    return {
        ok: false,
        error: `Could not resolve the ${label} "${raw}" on this server. The chart was not posted.`,
    }
}

const findRatingOption = (form: ServerForm): ServerOption | undefined => {
    return form.options.find(isRatingOption)
}

const sizeError = (
    label: string,
    size: number,
    minSize?: number,
    maxSize?: number,
): string | undefined => {
    if (minSize !== undefined && size < minSize) {
        return `The ${label} file is too small for this server (minimum ${minSize} bytes).`
    }
    if (maxSize !== undefined && size > maxSize) {
        return `The ${label} file is too large for this server (maximum ${maxSize} bytes).`
    }
    return undefined
}

const isPng = (bytes: Buffer): boolean =>
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47

const isJpeg = (bytes: Buffer): boolean =>
    bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff

const isMp3 = (bytes: Buffer): boolean => {
    if (bytes.length >= 3 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
        return true
    }
    const second = bytes[1]
    return (
        bytes.length >= 2 && bytes[0] === 0xff && second !== undefined && (second & 0xe0) === 0xe0
    )
}

const validateCover = (file: DownloadedFile, option: ServerFileOption): string | undefined => {
    if (file.bytes.byteLength === 0) return 'The attached cover file is empty.'
    const sized = sizeError(
        'cover',
        file.bytes.byteLength,
        option.validation?.minSize,
        option.validation?.maxSize,
    )
    if (sized) return sized
    if (!isPng(file.bytes) && !isJpeg(file.bytes)) {
        return 'The cover must be a PNG or JPG image.'
    }
    return undefined
}

const validateAudio = (
    file: DownloadedFile,
    option: ServerFileOption,
    label: string,
): string | undefined => {
    if (file.bytes.byteLength === 0) return `The attached ${label} file is empty.`
    const sized = sizeError(
        label,
        file.bytes.byteLength,
        option.validation?.minSize,
        option.validation?.maxSize,
    )
    if (sized) return sized
    if (!isMp3(file.bytes)) {
        return `The ${label} must be an MP3 file.`
    }
    return undefined
}

const validateRating = (rating: number, option: ServerOption): string | undefined => {
    if (option.type === 'slider') {
        if (rating < option.min || rating > option.max) {
            return `Rating must be between ${option.min} and ${option.max} on this server.`
        }
        if (option.step > 0) {
            const steps = (rating - option.min) / option.step
            if (Math.abs(steps - Math.round(steps)) > 1e-6) {
                return `Rating must follow the server step of ${option.step}.`
            }
        }
        return undefined
    }

    if (option.type === 'text' || option.type === 'textArea') {
        return undefined
    }

    return `The server rating field uses unsupported type "${option.type}".`
}

const encodeDefault = (option: ServerOption): string | undefined => {
    switch (option.type) {
        case 'text':
        case 'textArea':
        case 'file':
            return option.def
        case 'slider':
            return String(option.def)
        case 'toggle':
            return option.def ? '1' : '0'
        case 'select':
            return option.def
        case 'multi':
            return option.values
                .filter((_, index) => option.def[index])
                .map((value) => value.name)
                .join(',')
        case 'serverItem':
            return option.def ? JSON.stringify(option.def) : ''
        case 'serverItems':
            return JSON.stringify(option.def)
        default:
            return undefined
    }
}

const applyTextLimit = (option: ServerOption, value: string, label: string): string | undefined => {
    if ((option.type === 'text' || option.type === 'textArea') && option.limit > 0) {
        if (value.length > option.limit) {
            return `${label} must be at most ${option.limit} characters on this server.`
        }
    }
    return undefined
}

export const postChartCommand = {
    data: new SlashCommandBuilder()
        .setName('upload-chart')
        .setDescription('Post a new chart to the Sonolus server as the signed-in account')
        .setDefaultMemberPermissions(null)
        .addStringOption((option) =>
            option.setName('title').setDescription('Chart title').setRequired(true),
        )
        .addStringOption((option) =>
            option.setName('artists').setDescription('Chart artists').setRequired(true),
        )
        .addIntegerOption((option) =>
            option.setName('rating').setDescription('Difficulty rating').setRequired(true),
        )
        .addAttachmentOption((option) =>
            option.setName('cover').setDescription('Cover image (PNG or JPG)').setRequired(true),
        )
        .addAttachmentOption((option) =>
            option.setName('bgm').setDescription('Background music (MP3)').setRequired(true),
        )
        .addAttachmentOption((option) =>
            option
                .setName('data')
                .setDescription('Gzip-compressed Sonolus LevelData JSON (usually a .json file)')
                .setRequired(true),
        )
        .addStringOption((option) =>
            option.setName('description').setDescription('Chart description').setRequired(true),
        )
        .addAttachmentOption((option) =>
            option
                .setName('preview')
                .setDescription('Optional preview audio (MP3)')
                .setRequired(false),
        )
        .addStringOption((option) =>
            option
                .setName('keywords')
                .setDescription('Search keywords, excluding the title and artists')
                .setRequired(false),
        )
        .addBooleanOption((option) =>
            option.setName('alt-sounds').setDescription('Alt Sounds').setRequired(false),
        )
        .addBooleanOption((option) =>
            option.setName('vertical-flicks').setDescription('Vertical Flicks').setRequired(false),
        )
        .addBooleanOption((option) =>
            option
                .setName('full-hands-required')
                .setDescription('Full Hands Required')
                .setRequired(false),
        )
        .addBooleanOption((option) =>
            option.setName('meme').setDescription('Meme').setRequired(false),
        )
        .addBooleanOption((option) =>
            option.setName('enstars').setDescription('ES!!').setRequired(false),
        )
        .addStringOption((option) =>
            option
                .setName('speed')
                .setDescription('Speed tag')
                .setRequired(false)
                .addChoices(
                    { name: 'Speed Gimmick', value: 'Speed Gimmick' },
                    { name: 'Custom Speed', value: 'Custom Speed' },
                ),
        )
        .addStringOption((option) =>
            option
                .setName('readability')
                .setDescription('Readability tag')
                .setRequired(false)
                .addChoices(
                    { name: 'Holdbreak', value: 'Holdbreak' },
                    { name: 'Anarchy', value: 'Anarchy' },
                ),
        )
        .addStringOption((option) =>
            option
                .setName('length')
                .setDescription('Length tag')
                .setRequired(false)
                .addChoices(
                    { name: '<1 Minute', value: '<1 Minute' },
                    { name: '>4 Minutes', value: '>4 Minutes' },
                ),
        )
        .addStringOption((option) =>
            option
                .setName('version')
                .setDescription('Version tag')
                .setRequired(false)
                .addChoices(
                    { name: 'Full Version', value: 'Full Version' },
                    { name: 'Cut Version', value: 'Cut Version' },
                    { name: 'Extended Version', value: 'Extended Version' },
                ),
        )
        .addStringOption((option) =>
            option
                .setName('skin')
                .setDescription('Skin ID or Coconut/Sonolus skin link')
                .setRequired(false),
        )
        .addStringOption((option) =>
            option
                .setName('background')
                .setDescription('Background ID or Coconut/Sonolus background link')
                .setRequired(false),
        )
        .addStringOption((option) =>
            option
                .setName('sfx')
                .setDescription('SFX ID or Coconut/Sonolus SFX link')
                .setRequired(false),
        )
        .addStringOption((option) =>
            option
                .setName('particle')
                .setDescription('Particle ID or Coconut/Sonolus particle link')
                .setRequired(false),
        )
        .addBooleanOption((option) =>
            option
                .setName('private')
                .setDescription('Set the chart Private field')
                .setRequired(false),
        ),

    async execute(interaction: CommandInteraction) {
        if (!interaction.isChatInputCommand()) return

        await interaction.deferReply()
        await postChart(interaction)
    },
}

const postChart = async (interaction: ChatInputCommandInteraction) => {
    const title = interaction.options.getString('title', true).trim()
    const artists = interaction.options.getString('artists', true).trim()
    const rating = interaction.options.getInteger('rating', true)
    const coverAttachment = interaction.options.getAttachment('cover', true)
    const bgmAttachment = interaction.options.getAttachment('bgm', true)
    const dataAttachment = interaction.options.getAttachment('data', true)
    const previewAttachment = interaction.options.getAttachment('preview', false)
    const description = interaction.options.getString('description', true).trim()
    const keywords = interaction.options.getString('keywords', false)?.trim()
    const selectedTags = collectUploadChartTags(
        (name) => interaction.options.getBoolean(name, false),
        (name) => interaction.options.getString(name, false),
    )
    const privateValue = interaction.options.getBoolean('private', false)
    const cosmeticRequests: CosmeticRequest[] = []
    for (const field of COSMETIC_FIELDS) {
        const raw = interaction.options.getString(field.optionName, false)?.trim()
        if (!raw) continue
        const parsed = parseObjectId(raw, field.kind, config.serverUrl)
        if (!parsed.ok) {
            await replyLinkedObjectError(
                interaction,
                `Could not resolve the ${field.label}: ${parsed.error}`,
            )
            return
        }
        cosmeticRequests.push({ ...field, raw })
    }

    if (!title || !artists) {
        await interaction.editReply('Title and artists cannot be empty.')
        return
    }
    if (!description) {
        await interaction.editReply('Description cannot be empty.')
        return
    }
    if (!selectedTags.ok) {
        await interaction.editReply(selectedTags.error)
        return
    }

    await interaction.editReply('Downloading attached chart files...')

    const coverFile = await downloadAttachment(coverAttachment)
    const bgmFile = await downloadAttachment(bgmAttachment)
    const dataFile = await downloadAttachment(dataAttachment)
    const previewFile = previewAttachment ? await downloadAttachment(previewAttachment) : undefined

    if (!coverFile || !bgmFile || !dataFile || (previewAttachment && !previewFile)) {
        await interaction.editReply('Failed to download one or more attached files from Discord.')
        return
    }

    const preparedData = prepareChartFile(dataFile.bytes, dataFile.name)
    if (!preparedData.ok) {
        await interaction.editReply(preparedData.error)
        return
    }

    const sonolusSession = await getOrRequestSession(interaction)
    if (!sonolusSession) return

    await interaction.editReply({
        content: 'Authenticated successfully! Reading the server create form...',
        embeds: [],
        files: [],
    })

    try {
        const info = await fetchLevelItemInfo(sonolusSession)
        if (!info) {
            await interaction.editReply('Fetching the server level create form failed.')
            return
        }

        const form = findCreateForm(info.creates)
        if (!form) {
            await interaction.editReply(
                'The signed-in Sonolus account cannot create levels on this server.',
            )
            return
        }

        const titleOption = findTextOption(form, TITLE_QUERIES)
        const artistsOption = findTextOption(form, ARTISTS_QUERIES)
        const ratingOption = findRatingOption(form)
        const coverOption = findFileOption(form, 'cover')
        const bgmOption = findFileOption(form, 'bgm')
        const dataOption = findFileOption(form, 'data')
        const previewOption = findFileOption(form, 'preview')
        const descriptionOption = findTextOption(form, DESCRIPTION_QUERIES)
        const keywordsOption = findTextOption(form, KEYWORDS_QUERIES)
        const tagsOption = findTagOption(form)
        const privateOption = findPrivateOption(form)

        if (privateValue !== null && !privateOption) {
            await interaction.editReply(
                'Private was provided, but the server create form has no private field.',
            )
            return
        }

        const resolvedCosmetics: { query: string; value: string }[] = []
        for (const request of cosmeticRequests) {
            const option = findServerItemOption(form, request.itemType)
            if (!option) {
                await replyLinkedObjectError(
                    interaction,
                    `The server create form has no ${request.label} field, so the chart was not posted.`,
                )
                return
            }

            const resolved = await resolveLinkedItem(
                request.raw,
                request.kind,
                request.label,
                sonolusSession,
            )
            if (!resolved.ok) {
                await replyLinkedObjectError(interaction, resolved.error)
                return
            }
            resolvedCosmetics.push({ query: option.query, value: encodeServerItem(resolved.name) })
        }

        if (!titleOption || !artistsOption || !ratingOption) {
            await interaction.editReply(
                'The server create form is missing a title, artists, or rating field, so the chart was not posted.',
            )
            return
        }
        if (!coverOption || !bgmOption || !dataOption) {
            await interaction.editReply(
                'The server create form is missing a cover, BGM, or chart data field, so the chart was not posted.',
            )
            return
        }
        if (previewFile && !previewOption) {
            await interaction.editReply(
                'A preview file was attached, but the server create form has no preview field.',
            )
            return
        }
        if (!previewFile && previewOption?.required) {
            await interaction.editReply(
                'This server requires a preview file. Attach one with the preview option.',
            )
            return
        }

        const titleLimit = applyTextLimit(titleOption, title, 'Title')
        const artistsLimit = applyTextLimit(artistsOption, artists, 'Artists')
        const ratingError = validateRating(rating, ratingOption)
        const coverError = validateCover(coverFile, coverOption)
        const bgmError = validateAudio(bgmFile, bgmOption, 'BGM')
        const previewError =
            previewFile && previewOption
                ? validateAudio(previewFile, previewOption, 'preview')
                : undefined
        const sizedData = prepareChartFile(dataFile.bytes, dataFile.name, {
            minSize: dataOption.validation?.minSize,
            maxSize: dataOption.validation?.maxSize,
        })

        const firstError =
            titleLimit ??
            artistsLimit ??
            ratingError ??
            coverError ??
            bgmError ??
            previewError ??
            (!sizedData.ok ? sizedData.error : undefined)
        if (firstError) {
            await interaction.editReply(firstError)
            return
        }
        if (!sizedData.ok) {
            await interaction.editReply(sizedData.error)
            return
        }

        if (!descriptionOption) {
            await interaction.editReply(
                'The server create form has no description field, so the chart was not posted.',
            )
            return
        }
        const descriptionLimit = applyTextLimit(descriptionOption, description, 'Description')
        if (descriptionLimit) {
            await interaction.editReply(descriptionLimit)
            return
        }
        if (keywords && keywordsOption) {
            const limitError = applyTextLimit(keywordsOption, keywords, 'Keywords')
            if (limitError) {
                await interaction.editReply(limitError)
                return
            }
        }

        const params = new URLSearchParams()
        params.append('type', form.type)
        params.append(titleOption.query, title)
        params.append(artistsOption.query, artists)
        params.append(ratingOption.query, String(rating))

        const coverHash = sha1(coverFile.bytes)
        const bgmHash = sha1(bgmFile.bytes)
        const dataHash = sha1(sizedData.gzipped)
        params.append(coverOption.query, coverHash)
        params.append(bgmOption.query, bgmHash)
        params.append(dataOption.query, dataHash)

        const files = [
            { hash: coverHash, bytes: coverFile.bytes },
            { hash: bgmHash, bytes: bgmFile.bytes },
            { hash: dataHash, bytes: sizedData.gzipped },
        ]

        if (previewFile && previewOption) {
            const previewHash = sha1(previewFile.bytes)
            params.append(previewOption.query, previewHash)
            files.push({ hash: previewHash, bytes: previewFile.bytes })
        }

        params.append(descriptionOption.query, description)
        if (keywords && keywordsOption) {
            params.append(keywordsOption.query, keywords)
        }
        if (selectedTags.tags.length > 0) {
            if (!tagsOption) {
                await interaction.editReply(
                    'Tags were provided, but the server create form has no tags field.',
                )
                return
            }
            const matched = encodeResolvedTagNames(tagsOption, selectedTags.tags)
            if (!matched.ok) {
                await interaction.editReply(matched.error)
                return
            }
            params.append(tagsOption.query, matched.value)
        }

        for (const cosmetic of resolvedCosmetics) {
            params.append(cosmetic.query, cosmetic.value)
        }
        if (privateValue !== null && privateOption) {
            params.append(privateOption.query, privateValue ? '1' : '0')
        }

        const filled = new Set(params.keys())
        for (const option of form.options) {
            if (filled.has(option.query)) continue

            if (option.type === 'select' && option.required) {
                const select = option
                const fallback = select.def || select.values[0]?.name
                if (!fallback) {
                    await interaction.editReply(
                        `The server create form requires "${optionName(option)}", which this command cannot fill.`,
                    )
                    return
                }
                params.append(option.query, fallback)
                filled.add(option.query)
                continue
            }

            if (!option.required) continue

            const fallback = encodeDefault(option)
            if (fallback === undefined || fallback === '') {
                await interaction.editReply(
                    `The server create form requires "${optionName(option)}", which this command cannot fill.`,
                )
                return
            }
            params.append(option.query, fallback)
            filled.add(option.query)
        }

        await interaction.editReply('Creating the chart on the Sonolus server...')

        const created = await createLevel(params.toString(), sonolusSession)
        const filesToUpload = files.filter((file) => created.hashes.includes(file.hash))
        if (filesToUpload.length > 0) {
            if (!created.key) {
                await interaction.editReply(
                    'The server created the chart, but did not return an upload key.',
                )
                return
            }
            await uploadCreatedLevelFiles(created.key, filesToUpload, sonolusSession)
        }

        const createdName = created.shouldNavigateToItem
        const createdUrl = createdName ? `${config.serverUrl}/levels/${createdName}` : undefined
        await interaction.editReply(
            createdUrl
                ? `Posted **${title}** as a new chart: ${createdUrl}`
                : `Posted **${title}** as a new chart on the Sonolus server.`,
        )
    } catch (error) {
        console.error(error)
        await interaction.editReply(
            `An error occurred: ${error instanceof Error ? error.message : String(error)}`,
        )
    }
}
