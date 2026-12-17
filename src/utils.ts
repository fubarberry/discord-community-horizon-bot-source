import { GameplayResult, ReplayData } from '@sonolus/core'
import {
    ChannelType,
    Client,
    ForumChannel,
    Guild,
    GuildMember,
    MessageCreateOptions,
    MessagePayload,
    SendableChannels,
} from 'discord.js'
import { execFile } from 'node:child_process'

declare global {
    // eslint-disable-next-line @typescript-eslint/consistent-type-definitions
    interface Response {
        bytes(): Promise<Uint8Array>
    }
}

export const getChannels = async (client: Client<true>, channels: string[]) => {
    const validChannels: SendableChannels[] = []
    for (const id of channels) {
        let channel = client.channels.cache.get(id)
        channel ??= (await client.channels.fetch(id).catch(() => null)) ?? undefined
        if (channel?.isSendable()) {
            validChannels.push(channel)
        } else {
            console.error(
                `[Channel Error] Level channel "${id}" could not be loaded or bot lacks permission to send messages in it. Please check config and bot permissions in Discord.`,
            )
        }
    }
    return validChannels
}

export const getForumChannels = async (client: Client<true>, channels: string[]) => {
    const validChannels: ForumChannel[] = []
    for (const id of channels) {
        let channel = client.channels.cache.get(id)
        channel ??= (await client.channels.fetch(id).catch(() => null)) ?? undefined
        if (channel?.type === ChannelType.GuildForum) {
            validChannels.push(channel)
        } else {
            console.error(
                `[Channel Error] Review forum channel "${id}" could not be loaded or is not a Guild Forum channel. Please check config and bot permissions in Discord.`,
            )
        }
    }
    return validChannels
}

export const getForumThread = async (channel: ForumChannel, id: string) => {
    try {
        return await channel.threads.fetch(id)
    } catch (error) {
        console.error(error)
    }
}

export const cleanUsername = (name?: string): string => {
    if (!name) return ''
    return name.replace(/^##:?\s*/, '').trim()
}

export const MAX_ANNOUNCEMENT_DESCRIPTION_LENGTH = 600

export const truncateDescription = (
    description: string,
    maxLength = MAX_ANNOUNCEMENT_DESCRIPTION_LENGTH,
    url?: string,
): string => {
    const trimmed = description.trim()
    const chars = Array.from(trimmed)
    if (chars.length <= maxLength) return trimmed

    const notice = url ? `...\n*(Truncated — [read more](${url}))*` : '...'
    const visibleSuffixLength = url ? '...\n(Truncated — read more)'.length : '...'.length
    const budget = Math.max(1, maxLength - visibleSuffixLength)

    let sliced = chars.slice(0, budget).join('')
    const lastBreak = Math.max(sliced.lastIndexOf('\n'), sliced.lastIndexOf(' '))
    if (lastBreak > sliced.length * 0.5) {
        sliced = sliced.slice(0, lastBreak)
    }

    sliced = sliced.trimEnd()
    if ((sliced.match(/```/g)?.length ?? 0) % 2 === 1) {
        sliced += '\n```'
    }

    return `${sliced}${notice}`
}

const userSearchCache = new Map<string, { id?: string; timestamp: number }>()

export const findDiscordUserBySonolusName = async (guild: Guild, sonolusName: string) => {
    const cleaned = cleanUsername(sonolusName)
    const cacheKey = `${guild.id}:${cleaned.toLowerCase().trim()}`
    const cached = userSearchCache.get(cacheKey)
    if (cached && Date.now() - cached.timestamp < 10 * 60 * 1000) {
        return cached.id
    }

    const rawBase = cleaned.split('#')[0] ?? cleaned
    const parsedBase = rawBase.split(/\b(feat|ft|with|&|\(|,)\b/i)[0]?.trim()
    const baseName = parsedBase && parsedBase.length > 0 ? parsedBase : rawBase
    const normalized = baseName.toLowerCase().replace(/[^a-z0-9]/g, '')

    if (!normalized) {
        userSearchCache.set(cacheKey, { id: undefined, timestamp: Date.now() })
        return undefined
    }

    const queries = new Set<string>()
    queries.add(baseName)
    if (normalized.length >= 2 && normalized !== baseName.toLowerCase()) {
        queries.add(normalized)
    }

    const activeQueries = Array.from(queries)
        .filter((q) => q.trim().length > 0)
        .slice(0, 2)

    try {
        const memberMaps = await Promise.all(
            activeQueries.map((q) =>
                guild.members
                    .fetch({ query: q, limit: 50 })
                    .catch(() => new Map<string, GuildMember>()),
            ),
        )

        const allMembers = new Map<string, GuildMember>()
        for (const map of memberMaps) {
            for (const [id, member] of map.entries()) {
                allMembers.set(id, member)
            }
        }

        // Score candidates to find the best match
        let bestMember: GuildMember | undefined = undefined
        let bestScore = 0

        for (const member of allMembers.values()) {
            const username = member.user.username.toLowerCase().replace(/[^a-z0-9]/g, '')
            const globalName = member.user.globalName?.toLowerCase().replace(/[^a-z0-9]/g, '')
            const nickname = member.nickname?.toLowerCase().replace(/[^a-z0-9]/g, '')

            const names = [username, globalName, nickname].filter((n): n is string => !!n)
            let score = 0

            // Tier 1: Exact match
            for (const name of names) {
                if (name === normalized) {
                    score = 3
                    break
                }
            }

            // Tier 2: Substring match
            if (score === 0) {
                for (const name of names) {
                    if (name.length >= 3 && normalized.length >= 3) {
                        if (name.includes(normalized) || normalized.includes(name)) {
                            score = 2
                            break
                        }
                    }
                }
            }

            if (score > bestScore) {
                bestScore = score
                bestMember = member
            }
        }

        const resultId = bestMember?.user.id
        userSearchCache.set(cacheKey, { id: resultId, timestamp: Date.now() })
        if (resultId && bestMember) {
            console.log(
                `[findDiscordUser] Matched "${sonolusName}" -> <@${resultId}> (${bestMember.user.tag})`,
            )
        } else {
            console.log(
                `[findDiscordUser] No Discord member found for "${sonolusName}" (cached for 10m)`,
            )
        }
        return resultId
    } catch (e) {
        console.error('Failed to fetch guild members for fuzzy matching', e)
    }

    userSearchCache.set(cacheKey, { id: undefined, timestamp: Date.now() })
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
        case 'allPerfect':
            return 'AP'
        case 'fullCombo':
            return 'FC'
        default:
            return 'Pass'
    }
}

export type GradeInfo = {
    grade: string
    color: string
}

export const getGradeInfo = (result: GameplayResult, inputs?: ReplayData['inputs']): GradeInfo => {
    if (result.grade === 'fail') {
        return { grade: 'F', color: '#000000' }
    }

    const percentage = result.arcadeScore / 10000

    let perfectPlusCount = 0
    if (inputs) {
        for (let i = 0; i < inputs.judgment.length; i++) {
            if (inputs.judgment[i] === 1 && Math.abs(inputs.accuracy[i] ?? 0) <= 0.02) {
                perfectPlusCount++
            }
        }
    }

    let grade = 'E'
    let color = '#003C7E'

    if (result.perfect === result.totalCount) {
        if (inputs && perfectPlusCount === result.totalCount) {
            grade = 'Z'
            color = '#7700FF'
        } else if (inputs && perfectPlusCount >= result.totalCount * 0.9) {
            grade = 'SS+'
            color = '#AC00FF'
        } else {
            grade = 'SS'
            color = '#FF006B'
        }
    } else if (percentage >= 97.5) {
        grade = 'S+'
        color = '#FF0000'
    } else if (percentage >= 95) {
        grade = 'S'
        color = '#AA0000'
    } else if (percentage >= 92.5) {
        grade = 'A+'
        color = '#FFA600'
    } else if (percentage >= 90) {
        grade = 'A'
        color = '#D48A00'
    } else if (percentage >= 87.5) {
        grade = 'A-'
        color = '#AF7300'
    } else if (percentage >= 85) {
        grade = 'B+'
        color = '#F4FF00'
    } else if (percentage >= 80) {
        grade = 'B'
        color = '#C2CA00'
    } else if (percentage >= 77.5) {
        grade = 'B-'
        color = '#ACB400'
    } else if (percentage >= 75) {
        grade = 'C+'
        color = '#00FF27'
    } else if (percentage >= 70) {
        grade = 'C'
        color = '#01AA1C'
    } else if (percentage >= 67.5) {
        grade = 'C-'
        color = '#008616'
    } else if (percentage >= 65) {
        grade = 'D+'
        color = '#00C0FF'
    } else if (percentage >= 60) {
        grade = 'D'
        color = '#009BCE'
    } else if (percentage >= 57.5) {
        grade = 'D-'
        color = '#007AA1'
    }

    return { grade, color }
}

export const getLetterScore = (result: GameplayResult, inputs?: ReplayData['inputs']): string => {
    const { grade } = getGradeInfo(result, inputs)

    let perfectPlusCount = 0
    if (inputs) {
        for (let i = 0; i < inputs.judgment.length; i++) {
            if (inputs.judgment[i] === 1 && Math.abs(inputs.accuracy[i] ?? 0) <= 0.02) {
                perfectPlusCount++
            }
        }
    }

    if ((grade === 'SS' || grade === 'SS+' || grade === 'Z') && inputs !== undefined) {
        return `${grade} (${perfectPlusCount}/${result.perfect})`
    } else if (grade === 'S+' && inputs !== undefined) {
        return `${grade} (${perfectPlusCount}/${result.totalCount})`
    }

    return grade
}

export const fetchBytes = async (url: string) => {
    try {
        const response = await fetch(url)
        if (!response.ok) return

        return await response.arrayBuffer().then((buf) => new Uint8Array(buf))
    } catch {
        return
    }
}

export const execute = (command: string[]) =>
    new Promise<{ success: boolean; data: string }>((resolve) => {
        const [bin, ...args] = command
        if (!bin) {
            resolve({ success: false, data: 'Empty command' })
            return
        }
        execFile(bin, args, (error, stdout, stderr) => {
            resolve({
                success: !error,
                data: error ? error.message : `${stdout}\n${stderr}`,
            })
        })
    })
