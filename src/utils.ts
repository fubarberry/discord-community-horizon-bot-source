import { Client, MessageCreateOptions, MessagePayload, SendableChannels } from 'discord.js'

export const getChannels = (client: Client<true>, channels: string[]) =>
    channels.map((id) => {
        const channel = client.channels.cache.get(id)
        if (!channel?.isSendable()) throw new Error(`Channel ${id} is not sendable`)

        return channel
    })

export const sendToChannels = async (
    channels: SendableChannels[],
    message: string | MessagePayload | MessageCreateOptions,
) => {
    for (const channel of channels) {
        try {
            await channel.send(message)
        } catch (error) {
            console.error(error)
        }
    }
}

export const mapGrade = (grade: string) => {
    switch (grade) {
        case 'allPerfect': return 'AP'
        case 'fullCombo': return 'FC'
        default: return 'Pass'
    }
}
