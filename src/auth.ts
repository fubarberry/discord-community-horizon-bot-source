import { AttachmentBuilder, EmbedBuilder, RepliableInteraction } from 'discord.js'
import { createHash, randomUUID } from 'node:crypto'
import { setTimeout } from 'node:timers/promises'
import { config } from './config.js'
import { state } from './state.js'

export const getOrRequestSession = async (
    interaction: RepliableInteraction,
    forceNew = false,
): Promise<string | null> => {
    const discordId = interaction.user.id
    if (!forceNew) {
        const sonolusSession = state.getSession(discordId)
        if (sonolusSession) {
            return sonolusSession
        }
    }

    const key = randomUUID()
    const hash = createHash('sha1').update(key).digest('hex')

    const url = new URL(config.serverUrl)
    const cleanPath = url.pathname.endsWith('/') ? url.pathname.slice(0, -1) : url.pathname
    const deepLink = `sonolus://external-login/${url.host}${cleanPath}/sonolus/web/authenticate/${hash}`
    const httpLink = `https://open.sonolus.com/external-login/${url.host}${cleanPath}/sonolus/web/authenticate/${hash}`

    const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(
        deepLink,
    )}`

    let qrBuffer: Buffer
    try {
        const qrResponse = await fetch(qrCodeUrl)
        if (!qrResponse.ok) {
            throw new Error(`QR generation failed with status ${qrResponse.status}`)
        }
        qrBuffer = Buffer.from(await qrResponse.arrayBuffer())
    } catch (error) {
        console.error(error)
        await interaction.editReply('Failed to generate authentication QR code. Please try again.')
        return null
    }

    const attachment = new AttachmentBuilder(qrBuffer, { name: 'qrcode.png' })

    const embed = new EmbedBuilder()
        .setTitle('Sonolus External Authentication Required')
        .setDescription(
            'Please tap the direct link above or scan the QR code below using the Sonolus app to authenticate.',
        )
        .setImage('attachment://qrcode.png')
        .setColor(0xffaa00)

    await interaction.editReply({
        content: `🔗 **Direct Link:** [Click here to authenticate](<${httpLink}>)\n\nOr scan the QR code below to authenticate from another device:`,
        embeds: [embed],
        files: [attachment],
    })

    // Poll the authenticate endpoint
    const pollInterval = 2000 // 2 seconds
    const pollTimeout = 120000 // 2 minutes (60 attempts)
    const maxAttempts = pollTimeout / pollInterval

    let authenticated = false
    let sonolusSession = ''
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        await setTimeout(pollInterval)

        try {
            const response = await fetch(`${config.serverUrl}/sonolus/web/authenticate`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ key }),
                signal: AbortSignal.timeout(5000),
            })

            if (response.ok) {
                const data = (await response.json()) as {
                    title: string
                    session: string
                    expiration: number
                }
                if (data.session) {
                    sonolusSession = data.session
                    state.saveSession(discordId, data.title, data.session, data.expiration)
                    authenticated = true
                    break
                }
            }
        } catch {
            // Ignore transient network errors during polling
        }
    }

    if (!authenticated || !sonolusSession) {
        await interaction.editReply({
            content: 'Authentication timed out or was rejected. Please run the command again.',
            embeds: [],
            files: [],
        })
        return null
    }

    return sonolusSession
}
