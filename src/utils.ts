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
    const fetched = await Promise.all(
        channels.map(async (id) => {
            let channel = client.channels.cache.get(id)
            channel ??= (await client.channels.fetch(id).catch(() => null)) ?? undefined
            if (channel?.type !== ChannelType.GuildForum)
                throw new Error(`Channel ${id} is not a forum`)
            return channel
        }),
    )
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

    // Generate multiple queries to try fetching the member from Discord's search.
    // e.g. for "Mama Madara", queries might include "Mama Madara", "mamamadara", "Mama", "Madara".
    const queries = new Set<string>()
    queries.add(baseName)
    if (normalized.length >= 2) {
        queries.add(normalized)
    }
    const words = baseName
        .split(/[\s_\-#]+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 2)
    for (const word of words) {
        queries.add(word)
    }

    const activeQueries = Array.from(queries).filter((q) => q.trim().length > 0)

    try {
        const memberMaps = await Promise.all(
            activeQueries.map((q) =>
                guild.members
                    .fetch({ query: q, limit: 100 })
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

            // Tier 2: Substring match (either one contains the other, but make sure they're not too short)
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

        if (bestMember) {
            return bestMember.user.id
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
            if (inputs.judgment[i] === 1 && Math.abs(inputs.accuracy[i] ?? 0) <= 0.020) {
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
            if (inputs.judgment[i] === 1 && Math.abs(inputs.accuracy[i] ?? 0) <= 0.020) {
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
        exec(command.join(' '), (error, stdout, stderr) => {
            resolve({
                success: !error,
                data: error ? `${error}` : `${stdout}\n${stderr}`,
            })
        })
    })
