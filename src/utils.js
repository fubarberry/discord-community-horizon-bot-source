export const getChannels = (client, channels) =>
    channels.map((id) => {
        const channel = client.channels.cache.get(id)
        if (!channel?.isSendable()) throw new Error(`Channel ${id} is not sendable`)
        return channel
    })
export const sendToChannels = async (channels, message) => {
    for (const channel of channels) {
        try {
            await channel.send(message)
        } catch (error) {
            console.error(error)
        }
    }
}
export const mapGrade = (grade) => {
    switch (grade) {
        case 'allPerfect':
            return 'AP'
        case 'fullCombo':
            return 'FC'
        default:
            return 'Pass'
    }
}
