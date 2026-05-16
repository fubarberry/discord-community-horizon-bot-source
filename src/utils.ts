import { ChannelType, Client, ForumChannel, Guild, MessageCreateOptions, MessagePayload, SendableChannels } from 'discord.js'
import { exec } from 'node:child_process'

declare global {
    // eslint-disable-next-line @typescript-eslint/consistent-type-definitions
    interface Response {
        bytes(): Promise<Uint8Array>
    }
}

export const getChannels = (client: Client<true>, channels: string[]) =>
    channels.map((id) => {
        const channel = client.channels.cache.get(id)
        if (!channel?.isSendable()) throw new Error(`Channel ${id} is not sendable`)

        return channel
    })

export const getForumChannels = async (client: Client<true>, channels: string[]) => {
    const fetched = await Promise.all(channels.map(async (id) => {
        let channel = client.channels.cache.get(id)
        channel ??= await client.channels.fetch(id).catch(() => null) ?? undefined
        if (channel?.type !== ChannelType.GuildForum) throw new Error(`Channel ${id} is not a forum`)
        return channel
    }))
    return fetched
}

export const getForumThread = async (channel: ForumChannel, id: string) => {
    try {
        return await channel.threads.fetch(id)
    } catch (error) {
        console.error(error)
    }
}

export const findDiscordUserBySonolusName = async (guild: Guild, sonolusName: string) => {
    const baseName = sonolusName.split('#')[0] ?? sonolusName
    const normalized = baseName.toLowerCase().replace(/[^a-z0-9]/g, '')
    
    if (!normalized) return undefined

    try {
        const members = await guild.members.fetch({ query: baseName, limit: 100 })
        
        for (const member of members.values()) {
            const username = member.user.username.toLowerCase().replace(/[^a-z0-9]/g, '')
            const globalName = member.user.globalName?.toLowerCase().replace(/[^a-z0-9]/g, '')
            const nickname = member.nickname?.toLowerCase().replace(/[^a-z0-9]/g, '')
            
            if (username === normalized || globalName === normalized || nickname === normalized) {
                return member.user.id
            }
        }
    } catch (e) {
        console.error('Failed to fetch guild members for fuzzy matching', e)
    }
    
    return undefined
}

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

export const fetchBytes = async (url: string) => {
    try {
        const response = await fetch(url)
        if (!response.ok) return

        return await response.arrayBuffer().then(buf => new Uint8Array(buf))
    } catch {
        return
    }
}

export const execute = (command: string[]) =>
    new Promise<{ success: boolean; data: string }>((resolve) => {
        exec(command.join(' '), (error, stdout, stderr) => {
            resolve({
                success: !error,
                data: error ? `${error}` : `${stdout}\n${stderr}`,
            })
        })
    })
