import { AttachmentBuilder, Client, EmbedBuilder, SendableChannels } from 'discord.js'
import { setTimeout } from 'node:timers/promises'
import {
    fetchBackgroundDetails,
    fetchBackgrounds,
    fetchEffectDetails,
    fetchEffects,
    fetchSkinDetails,
    fetchSkins,
} from './client.js'
import { config } from './config.js'
import { localize } from './localize.js'
import { state } from './state.js'
import { cleanUsername, getChannels, sendToChannels } from './utils.js'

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

            let descriptionText = `### ${bgLink}\nBy: ***${cleanUsername(item.author)}***\n`
            if (item.subtitle && item.subtitle !== item.title) {
                descriptionText += `*${item.subtitle}*\n`
            }
            if (cleanedDescription) {
                descriptionText += `\n${cleanedDescription}`
            }

            embed.setTitle(`🎉 *NEW BACKGROUND RELEASE* 🎉`)
            embed.setDescription(descriptionText)
            if (keywords) {
                embed.addFields({ name: 'Keywords', value: keywords })
            }
            if (tagList) {
                embed.addFields({ name: 'Tags', value: tagList })
            }

            const imageUrl = item.image.url !== '' ? item.image.url : item.thumbnail.url
            if (imageUrl) {
                try {
                    const imageBuffer = await prepareImage(imageUrl)
                    if (imageBuffer) {
                        const attachment = new AttachmentBuilder(imageBuffer, {
                            name: 'background.png',
                        })
                        files.push(attachment)
                        embed.setImage('attachment://background.png')
                    } else {
                        embed.setImage(imageUrl)
                    }
                } catch (e) {
                    console.error(
                        'Failed to fetch image buffer for background, falling back to url',
                        e,
                    )
                    embed.setImage(imageUrl)
                }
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

            let descriptionText = `### ${skinLink}\nBy: ***${cleanUsername(item.author)}***\n`
            if (item.subtitle && item.subtitle !== item.title) {
                descriptionText += `*${item.subtitle}*\n`
            }
            if (cleanedDescription) {
                descriptionText += `\n${cleanedDescription}`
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

            let descriptionText = `### ${effectLink}\nBy: ***${cleanUsername(item.author)}***\n`
            if (item.subtitle && item.subtitle !== item.title) {
                descriptionText += `*${item.subtitle}*\n`
            }
            if (cleanedDescription) {
                descriptionText += `\n${cleanedDescription}`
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

export const updateCosmetics = async (client: Client<true>) => {
    while (true) {
        console.log('[Cosmetics] Checking for background, skin, and SFX updates...')
        const channels = await getChannels(client, config.cosmeticChannels ?? [])
        if (channels.length === 0) {
            console.warn(
                '[Cosmetics] Warning: No valid cosmetic channels accessible. Skipping cosmetics check.',
            )
        } else {
            await processBackgrounds(channels)
            await processSkins(channels)
            await processEffects(channels)
        }

        console.log(`[Cosmetics] Check complete. Next check in ${config.interval / 1000}s.`)
        await setTimeout(config.interval)
    }
}
