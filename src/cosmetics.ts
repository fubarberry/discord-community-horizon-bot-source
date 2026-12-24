import { AttachmentBuilder, Client, EmbedBuilder, SendableChannels } from 'discord.js'
import {
    fetchAllReviewBackgrounds,
    fetchAllReviewEffects,
    fetchAllReviewParticles,
    fetchAllReviewSkins,
    fetchBackgroundDetails,
    fetchBackgrounds,
    fetchEffectDetails,
    fetchEffects,
    fetchParticleDetails,
    fetchParticles,
    fetchSkinDetails,
    fetchSkins,
} from './client.js'
import { config } from './config.js'
import { localize } from './localize.js'
import { runPeriodic } from './periodic.js'
import { CosmeticReviewType, state } from './state.js'
import { cleanUsername, getChannels, sendToChannels, truncateDescription } from './utils.js'

const imageExtension = (bytes: Buffer): string => {
    if (
        bytes.length >= 8 &&
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47
    ) {
        return 'png'
    }
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
        return 'jpg'
    }
    if (
        bytes.length >= 6 &&
        bytes[0] === 0x47 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x38
    ) {
        return 'gif'
    }
    if (
        bytes.length >= 12 &&
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
    ) {
        return 'webp'
    }
    return 'png'
}

const attachImage = async (
    url: string,
    basename: string,
    files: AttachmentBuilder[],
): Promise<string | undefined> => {
    try {
        const imageBuffer = await prepareImage(url)
        if (imageBuffer) {
            const name = `${basename}.${imageExtension(imageBuffer)}`
            files.push(new AttachmentBuilder(imageBuffer, { name }))
            return `attachment://${name}`
        }
    } catch (e) {
        console.error(`Failed to fetch image buffer for ${basename}, falling back to url`, e)
    }
    return url
}

const prepareImage = async (url: string) => {
    try {
        const response = await fetch(url, { signal: AbortSignal.timeout(config.timeout) })
        if (!response.ok) return null
        const arrayBuffer = await response.arrayBuffer()
        return Buffer.from(arrayBuffer)
    } catch (e: unknown) {
        const err = e as { cause?: { code?: string; message?: string } }
        const cause = err.cause
        if (
            cause &&
            (cause.code === 'EAI_AGAIN' ||
                cause.code === 'ENOTFOUND' ||
                cause.code === 'ECONNREFUSED' ||
                cause.code === 'ETIMEDOUT' ||
                cause.code === 'ECONNRESET')
        ) {
            console.warn(`Error fetching image ${url}: ${cause.message ?? cause.code}`)
        } else {
            console.error(`Error fetching image ${url}:`, e)
        }
        return null
    }
}

const extractKeywords = (description: string) => {
    const keywordsRegex = /\s*#KEYWORDS\s*[\r\n]+\s*##:\s*([^\r\n]*)/i
    const match = keywordsRegex.exec(description)
    if (match?.[1] !== undefined) {
        const rawKeywords = match[1].trim()
        const keywordsList = rawKeywords.split(/\s+/).filter(Boolean).join(', ')
        const cleanedDescription = description.replace(keywordsRegex, '').trim()
        return { cleanedDescription, keywords: keywordsList }
    }
    return { cleanedDescription: description.trim(), keywords: '' }
}

const formatTags = (tags: { title?: string; icon?: string }[]) => {
    return tags
        .filter(
            (t) =>
                t.icon !== 'heartHollow' &&
                t.icon !== 'comment' &&
                !t.title?.includes('TIME_RELATIVE'),
        )
        .map(({ title }) => localize(title ?? ''))
        .filter(Boolean)
        .join(', ')
}

const processBackgrounds = async (channels: SendableChannels[]) => {
    const backgrounds = await fetchBackgrounds()
    if (!backgrounds) return

    const newBackgrounds = backgrounds.filter((b) => !state.hasBackground(b.name))
    if (newBackgrounds.length > 0) {
        console.log(`[Cosmetics] Found ${newBackgrounds.length} new background(s) to post.`)
    }

    for (const bg of backgrounds) {
        if (state.hasBackground(bg.name)) continue

        try {
            console.log(`[Cosmetics] Processing new background: ${bg.name} (${bg.title})`)
            state.addBackground(bg.name)

            const details = await fetchBackgroundDetails(bg.name)
            const item = details?.item ?? bg

            const embed = new EmbedBuilder().setColor(0x9b59b6)
            const files: AttachmentBuilder[] = []

            const tagList = formatTags(item.tags)
            const bgUrl = `${config.serverUrl}/backgrounds/${item.name}`
            const bgLink = `[${item.title}](${bgUrl})`

            const { cleanedDescription, keywords } = extractKeywords(details?.description ?? '')
            const truncatedDescription = truncateDescription(cleanedDescription, undefined, bgUrl)

            let descriptionText = `### ${bgLink}\nBy: ***${cleanUsername(item.author)}***\n`
            if (item.subtitle && item.subtitle !== item.title) {
                descriptionText += `*${item.subtitle}*\n`
            }
            if (truncatedDescription) {
                descriptionText += `\n${truncatedDescription}`
            }

            embed.setTitle(`🎉 *NEW BACKGROUND RELEASE* 🎉`)
            embed.setDescription(descriptionText)
            if (keywords) {
                embed.addFields({ name: 'Keywords', value: keywords })
            }
            if (tagList) {
                embed.addFields({ name: 'Tags', value: tagList })
            }

            let thumbnail: string | undefined
            if (item.thumbnail.url) {
                thumbnail = await attachImage(item.thumbnail.url, 'thumbnail', files)
                if (thumbnail) embed.setThumbnail(thumbnail)
            }
            const imageUrl = item.image.url !== '' ? item.image.url : item.thumbnail.url
            if (imageUrl && imageUrl !== item.thumbnail.url) {
                const image = await attachImage(imageUrl, 'background', files)
                if (image) embed.setImage(image)
            } else if (thumbnail) {
                embed.setImage(thumbnail)
            } else if (imageUrl) {
                const image = await attachImage(imageUrl, 'background', files)
                if (image) embed.setImage(image)
            }

            await sendToChannels(channels, { embeds: [embed], files })
            console.log(`[Cosmetics] Successfully posted background: ${item.name}`)
        } catch (error) {
            console.error(`Failed to process background ${bg.name}:`, error)
        }
    }
}

const processSkins = async (channels: SendableChannels[]) => {
    const skins = await fetchSkins()
    if (!skins) return

    const newSkins = skins.filter((s) => !state.hasSkin(s.name))
    if (newSkins.length > 0) {
        console.log(`[Cosmetics] Found ${newSkins.length} new skin(s) to post.`)
    }

    for (const skin of skins) {
        if (state.hasSkin(skin.name)) continue

        try {
            console.log(`[Cosmetics] Processing new skin: ${skin.name} (${skin.title})`)
            state.addSkin(skin.name)

            const details = await fetchSkinDetails(skin.name)
            const item = details?.item ?? skin

            const embed = new EmbedBuilder().setColor(0xe67e22)
            const files: AttachmentBuilder[] = []

            const tagList = formatTags(item.tags)
            const skinUrl = `${config.serverUrl}/skins/${item.name}`
            const skinLink = `[${item.title}](${skinUrl})`

            const { cleanedDescription, keywords } = extractKeywords(details?.description ?? '')
            const truncatedDescription = truncateDescription(cleanedDescription, undefined, skinUrl)

            let descriptionText = `### ${skinLink}\nBy: ***${cleanUsername(item.author)}***\n`
            if (item.subtitle && item.subtitle !== item.title) {
                descriptionText += `*${item.subtitle}*\n`
            }
            if (truncatedDescription) {
                descriptionText += `\n${truncatedDescription}`
            }

            embed.setTitle(`🎉 *NEW SKIN RELEASE* 🎉`)
            embed.setDescription(descriptionText)
            if (keywords) {
                embed.addFields({ name: 'Keywords', value: keywords })
            }
            if (tagList) {
                embed.addFields({ name: 'Tags', value: tagList })
            }

            const imageUrl = item.thumbnail.url !== '' ? item.thumbnail.url : item.texture.url
            if (imageUrl) {
                try {
                    const imageBuffer = await prepareImage(imageUrl)
                    if (imageBuffer) {
                        const attachment = new AttachmentBuilder(imageBuffer, {
                            name: 'skin.png',
                        })
                        files.push(attachment)
                        embed.setImage('attachment://skin.png')
                    } else {
                        embed.setImage(imageUrl)
                    }
                } catch (e) {
                    console.error('Failed to fetch image buffer for skin, falling back to url', e)
                    embed.setImage(imageUrl)
                }
            }

            await sendToChannels(channels, { embeds: [embed], files })
            console.log(`[Cosmetics] Successfully posted skin: ${item.name}`)
        } catch (error) {
            console.error(`Failed to process skin ${skin.name}:`, error)
        }
    }
}

const processEffects = async (channels: SendableChannels[]) => {
    const effects = await fetchEffects()
    if (!effects) return

    const newEffects = effects.filter((e) => !state.hasEffect(e.name))
    if (newEffects.length > 0) {
        console.log(`[Cosmetics] Found ${newEffects.length} new SFX pack(s) to post.`)
    }

    for (const effect of effects) {
        if (state.hasEffect(effect.name)) continue

        try {
            console.log(`[Cosmetics] Processing new SFX pack: ${effect.name} (${effect.title})`)
            state.addEffect(effect.name)

            const details = await fetchEffectDetails(effect.name)
            const item = details?.item ?? effect

            const embed = new EmbedBuilder().setColor(0x2ecc71)
            const files: AttachmentBuilder[] = []

            const tagList = formatTags(item.tags)
            const effectUrl = `${config.serverUrl}/effects/${item.name}`
            const effectLink = `[${item.title}](${effectUrl})`

            const { cleanedDescription, keywords } = extractKeywords(details?.description ?? '')
            const truncatedDescription = truncateDescription(
                cleanedDescription,
                undefined,
                effectUrl,
            )

            let descriptionText = `### ${effectLink}\nBy: ***${cleanUsername(item.author)}***\n`
            if (item.subtitle && item.subtitle !== item.title) {
                descriptionText += `*${item.subtitle}*\n`
            }
            if (truncatedDescription) {
                descriptionText += `\n${truncatedDescription}`
            }

            embed.setTitle(`🎉 *NEW SFX RELEASE* 🎉`)
            embed.setDescription(descriptionText)
            if (keywords) {
                embed.addFields({ name: 'Keywords', value: keywords })
            }
            if (tagList) {
                embed.addFields({ name: 'Tags', value: tagList })
            }

            const imageUrl = item.thumbnail.url
            if (imageUrl) {
                try {
                    const imageBuffer = await prepareImage(imageUrl)
                    if (imageBuffer) {
                        const attachment = new AttachmentBuilder(imageBuffer, {
                            name: 'sfx.png',
                        })
                        files.push(attachment)
                        embed.setImage('attachment://sfx.png')
                    } else {
                        embed.setImage(imageUrl)
                    }
                } catch (e) {
                    console.error('Failed to fetch image buffer for SFX, falling back to url', e)
                    embed.setImage(imageUrl)
                }
            }

            await sendToChannels(channels, { embeds: [embed], files })
            console.log(`[Cosmetics] Successfully posted SFX: ${item.name}`)
        } catch (error) {
            console.error(`Failed to process SFX ${effect.name}:`, error)
        }
    }
}

const processParticles = async (channels: SendableChannels[]) => {
    const particles = await fetchParticles()
    if (!particles) return

    const newParticles = particles.filter((p) => !state.hasParticle(p.name))
    if (newParticles.length > 0) {
        console.log(`[Cosmetics] Found ${newParticles.length} new particle(s) to post.`)
    }

    for (const particle of particles) {
        if (state.hasParticle(particle.name)) continue

        try {
            console.log(
                `[Cosmetics] Processing new particles: ${particle.name} (${particle.title})`,
            )
            state.addParticle(particle.name)

            const details = await fetchParticleDetails(particle.name)
            const item = details?.item ?? particle

            const embed = new EmbedBuilder().setColor(0x3498db)
            const files: AttachmentBuilder[] = []

            const tagList = formatTags(item.tags)
            const particleUrl = `${config.serverUrl}/particles/${item.name}`
            const particleLink = `[${item.title}](${particleUrl})`

            const { cleanedDescription, keywords } = extractKeywords(details?.description ?? '')
            const truncatedDescription = truncateDescription(
                cleanedDescription,
                undefined,
                particleUrl,
            )

            let descriptionText = `### ${particleLink}\nBy: ***${cleanUsername(item.author)}***\n`
            if (item.subtitle && item.subtitle !== item.title) {
                descriptionText += `*${item.subtitle}*\n`
            }
            if (truncatedDescription) {
                descriptionText += `\n${truncatedDescription}`
            }

            embed.setTitle(`🎉 *NEW PARTICLES RELEASE* 🎉`)
            embed.setDescription(descriptionText)
            if (keywords) {
                embed.addFields({ name: 'Keywords', value: keywords })
            }
            if (tagList) {
                embed.addFields({ name: 'Tags', value: tagList })
            }

            const imageUrl = item.thumbnail.url !== '' ? item.thumbnail.url : item.texture.url
            if (imageUrl) {
                try {
                    const imageBuffer = await prepareImage(imageUrl)
                    if (imageBuffer) {
                        const attachment = new AttachmentBuilder(imageBuffer, {
                            name: 'particle.png',
                        })
                        files.push(attachment)
                        embed.setImage('attachment://particle.png')
                    } else {
                        embed.setImage(imageUrl)
                    }
                } catch (e) {
                    console.error(
                        'Failed to fetch image buffer for particles, falling back to url',
                        e,
                    )
                    embed.setImage(imageUrl)
                }
            }

            await sendToChannels(channels, { embeds: [embed], files })
            console.log(`[Cosmetics] Successfully posted particles: ${item.name}`)
        } catch (error) {
            console.error(`Failed to process particles ${particle.name}:`, error)
        }
    }
}

type ReviewCosmeticItem = {
    name: string
    title: string
    author: string
    thumbnail?: { url?: string | null }
    image?: { url?: string | null }
}

type ReviewCosmeticConfig = {
    type: CosmeticReviewType
    label: string
    urlPath: string
    fetchReviewItems: () => Promise<ReviewCosmeticItem[] | undefined>
}

const reviewCosmeticConfigs: ReviewCosmeticConfig[] = [
    {
        type: 'backgrounds',
        label: 'Background',
        urlPath: 'backgrounds',
        fetchReviewItems: fetchAllReviewBackgrounds,
    },
    {
        type: 'skins',
        label: 'Skin',
        urlPath: 'skins',
        fetchReviewItems: fetchAllReviewSkins,
    },
    {
        type: 'effects',
        label: 'SFX',
        urlPath: 'effects',
        fetchReviewItems: fetchAllReviewEffects,
    },
    {
        type: 'particles',
        label: 'Particles',
        urlPath: 'particles',
        fetchReviewItems: fetchAllReviewParticles,
    },
]

const processReviewCosmetics = async (channels: SendableChannels[]) => {
    for (const { type, label, urlPath, fetchReviewItems } of reviewCosmeticConfigs) {
        const items = await fetchReviewItems()
        if (!items) continue

        const currentNames = new Set(items.map((item) => item.name))
        for (const trackedName of state.getReviewCosmetics(type)) {
            if (!currentNames.has(trackedName)) {
                state.removeReviewCosmetic(type, trackedName)
            }
        }

        const newItems = items.filter((item) => !state.hasReviewCosmetic(type, item.name))
        if (newItems.length > 0) {
            console.log(
                `[Cosmetics] Found ${newItems.length} new ${label} submission(s) in review.`,
            )
        }

        for (const item of newItems) {
            try {
                console.log(`[Cosmetics] Processing review ${label}: ${item.name} (${item.title})`)
                state.addReviewCosmetic(type, item.name)

                const itemUrl = `${config.serverUrl}/${urlPath}/${item.name}`
                const title = item.title || item.name
                const author = cleanUsername(item.author) || 'Unknown'
                const message = `🔍 New **${label}** available for review: **[${title}](<${itemUrl}>)** by **${author}**`

                const files: AttachmentBuilder[] = []
                const embed = new EmbedBuilder().setColor(0xffaa00)
                const thumbnailUrl = item.thumbnail?.url ?? undefined
                let thumbnail: string | undefined
                if (thumbnailUrl) {
                    thumbnail = await attachImage(thumbnailUrl, 'thumbnail', files)
                    if (thumbnail) embed.setThumbnail(thumbnail)
                }
                if (type === 'backgrounds') {
                    const imageUrl = item.image?.url ?? undefined
                    if (imageUrl && imageUrl !== thumbnailUrl) {
                        const image = await attachImage(imageUrl, 'background', files)
                        if (image) embed.setImage(image)
                    } else if (thumbnail) {
                        embed.setImage(thumbnail)
                    }
                } else if (thumbnail) {
                    embed.setImage(thumbnail)
                }

                await sendToChannels(channels, {
                    content: message,
                    embeds: thumbnail || files.length > 0 ? [embed] : [],
                    files,
                })
                console.log(`[Cosmetics] Successfully posted review ${label}: ${item.name}`)
            } catch (error) {
                console.error(`Failed to process review ${label} ${item.name}:`, error)
            }
        }
    }
}

export const updateCosmetics = async (client: Client<true>) => {
    await runPeriodic('cosmetics', config.interval, async () => {
        console.log('[Cosmetics] Checking for cosmetic releases and review submissions...')
        const channels = await getChannels(client, config.cosmeticChannels ?? [])
        if (channels.length === 0) {
            console.warn(
                '[Cosmetics] Warning: No valid cosmetic channels accessible. Skipping cosmetics check.',
            )
        } else {
            await processBackgrounds(channels)
            await processSkins(channels)
            await processEffects(channels)
            await processParticles(channels)
            await processReviewCosmetics(channels)
        }

        console.log(`[Cosmetics] Check complete. Next check in ${config.interval / 1000}s.`)
    })
}
