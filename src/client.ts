import { gunzipSync } from 'node:zlib'
import {
    LevelData,
    LevelItem,
    ReplayData,
    ReplayItem,
    ServerItemDetails,
    ServerItemLeaderboardRecord,
    ServerItemLeaderboardRecordList,
    ServerItemList,
} from '@sonolus/core'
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

export const fetchAllReviewLevels = async () => {
    const items: LevelItem[] = []

    let cursor: string | undefined
    do {
        const list = await sonolusGet<ServerItemList<LevelItem>>(
            '/levels/list?type=filter&status=reviewing' + (cursor ? `&cursor=${cursor}` : ''),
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

export const fetchAllReplaysForLevel = async (levelName: string) => {
    const items: ReplayItem[] = []

    let page = 0
    let pageCount = 1

    while (page < pageCount) {
        const list = await sonolusGet<ServerItemList<ReplayItem> & { pageCount: number }>(
            `/replays/list?page=${page}&keywords=${encodeURIComponent(levelName)}`
        )
        if (!list) break

        items.push(...list.items)
        pageCount = list.pageCount ?? 1
        page++
    }

    return items
}

export const fetchRecord = async (replay: ReplayItem) => {
    const list = await sonolusGet<ServerItemLeaderboardRecordList>(
        `/levels/${replay.level.name}/leaderboards/${config.leaderboard}/records/list?page=0`,
    )
    if (!list) return

    const records = list.records.slice(0, config.top ?? 3)
    const index = records.findIndex(({ name }) => name.endsWith(replay.name.slice(replay.name.lastIndexOf('-') + 1)))
    if (index === -1) return

    return { ...records[index], rank: index + 1 } as Omit<ServerItemLeaderboardRecord, 'rank'> & { rank: number }
}

export const fetchLevelDetails = async (name: string) => {
    return sonolusGet<ServerItemDetails<LevelItem>>(`/levels/${name}`)
}

export const fetchLevelData = async (item: LevelItem) => {
    if (!item.data.url) return

    try {
        const response = await fetch(item.data.url, {
            signal: AbortSignal.timeout(config.timeout),
        })
        if (!response.ok) {
            console.error(`Failed to fetch level data: ${response.status} ${response.statusText} for ${item.data.url}`)
            return
        }

        const buffer = await response.arrayBuffer()
        if (!buffer || buffer.byteLength === 0) {
            console.error(`Empty response body for level data: ${item.data.url}`)
            return
        }

        const decompressed = gunzipSync(Buffer.from(buffer))
        return JSON.parse(decompressed.toString()) as LevelData
    } catch (error) {
        console.error(`Error processing level data for ${item.data.url}:`, error)
    }
}

export const fetchReplayData = async (item: ReplayItem) => {
    if (!item.data.url) return

    try {
        const response = await fetch(item.data.url, {
            signal: AbortSignal.timeout(config.timeout),
        })
        if (!response.ok) {
            console.error(`Failed to fetch replay data: ${response.status} ${response.statusText} for ${item.data.url}`)
            return
        }

        const buffer = await response.arrayBuffer()
        if (!buffer || buffer.byteLength === 0) {
            console.error(`Empty response body for replay data: ${item.data.url}`)
            return
        }

        const decompressed = gunzipSync(Buffer.from(buffer))
        return JSON.parse(decompressed.toString()) as ReplayData
    } catch (error) {
        console.error(`Error processing replay data for ${item.data.url}:`, error)
    }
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
