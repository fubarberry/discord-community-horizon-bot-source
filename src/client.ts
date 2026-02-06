import { LevelItem, ReplayItem, ServerItemLeaderboardDetails, ServerItemList } from '@sonolus/core'
import { config } from './config.js'

export const fetchLevels = async () => {
    const list = await sonolusGet<ServerItemList<LevelItem>>('/levels/list')
    if (!list) return

    return list.items
}

export const fetchAllLevels = async () => {
    const items: LevelItem[] = []

    let cursor: string | undefined
    do {
        const list = await sonolusGet<ServerItemList<LevelItem>>(
            '/levels/list' + (cursor ? `?cursor=${cursor}` : ''),
        )
        if (!list) return

        items.push(...list.items)
        cursor = list.cursor
    } while (cursor)

    return items
}

export const fetchReplays = async () => {
    const list = await sonolusGet<ServerItemList<ReplayItem>>('/replays/list')
    if (!list) return

    return list.items
}

export const fetchRecord = async (replay: ReplayItem) => {
    const details = await sonolusGet<ServerItemLeaderboardDetails>(
        `/levels/${replay.level.name}/leaderboards/${config.leaderboard}`,
    )
    if (!details) return

    return details.topRecords.find(({ name }) =>
        name.endsWith(replay.name.slice(replay.name.lastIndexOf('-') + 1)),
    )
}

const sonolusGet = async <T>(path: string) => {
    try {
        const response = await fetch(`${config.serverUrl}/sonolus${path}`, {
            signal: AbortSignal.timeout(config.timeout),
        })
        if (!response.ok) {
            console.error(response)
            return
        }

        return (await response.json()) as T
    } catch (error) {
        console.error(error)
    }
}
