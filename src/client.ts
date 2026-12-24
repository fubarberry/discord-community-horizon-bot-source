import {
    BackgroundItem,
    EffectItem,
    LevelData,
    LevelItem,
    ParticleItem,
    ReplayData,
    ReplayItem,
    ServerCreateItemResponse,
    ServerItemDetails,
    ServerItemInfo,
    ServerItemLeaderboardRecord,
    ServerItemLeaderboardRecordList,
    ServerItemList,
    SkinItem,
} from '@sonolus/core'
import { gunzipSync } from 'node:zlib'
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

export const fetchBackgrounds = async () => {
    const list = await sonolusGet<ServerItemList<BackgroundItem>>('/backgrounds/list')
    if (!list) return

    return list.items
}

export const fetchAllBackgrounds = async () => {
    const items: BackgroundItem[] = []

    let cursor: string | undefined
    do {
        const list = await sonolusGet<ServerItemList<BackgroundItem>>(
            '/backgrounds/list' + (cursor ? `?cursor=${cursor}` : ''),
        )
        if (!list) return

        items.push(...list.items)
        cursor = list.cursor
    } while (cursor)

    return items
}

export const fetchSkins = async () => {
    const list = await sonolusGet<ServerItemList<SkinItem>>('/skins/list')
    if (!list) return

    return list.items
}

export const fetchAllSkins = async () => {
    const items: SkinItem[] = []

    let cursor: string | undefined
    do {
        const list = await sonolusGet<ServerItemList<SkinItem>>(
            '/skins/list' + (cursor ? `?cursor=${cursor}` : ''),
        )
        if (!list) return

        items.push(...list.items)
        cursor = list.cursor
    } while (cursor)

    return items
}

export const fetchEffects = async () => {
    const list = await sonolusGet<ServerItemList<EffectItem>>('/effects/list')
    if (!list) return

    return list.items
}

export const fetchAllEffects = async () => {
    const items: EffectItem[] = []

    let cursor: string | undefined
    do {
        const list = await sonolusGet<ServerItemList<EffectItem>>(
            '/effects/list' + (cursor ? `?cursor=${cursor}` : ''),
        )
        if (!list) return

        items.push(...list.items)
        cursor = list.cursor
    } while (cursor)

    return items
}

export const fetchParticles = async () => {
    const list = await sonolusGet<ServerItemList<ParticleItem>>('/particles/list')
    if (!list) return

    return list.items
}

export const fetchAllParticles = async () => {
    const items: ParticleItem[] = []

    let cursor: string | undefined
    do {
        const list = await sonolusGet<ServerItemList<ParticleItem>>(
            '/particles/list' + (cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''),
        )
        if (!list) return

        items.push(...list.items)
        cursor = list.cursor
    } while (cursor)

    return items
}

const fetchAllReviewItems = async <T>(resource: string) => {
    const items: T[] = []

    let cursor: string | undefined
    do {
        const list = await sonolusGet<ServerItemList<T>>(
            `/${resource}/list?type=filter&status=reviewing` +
                (cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''),
        )
        if (!list) return

        items.push(...list.items)
        cursor = list.cursor
    } while (cursor)

    return items
}

export const fetchAllReviewLevels = () => fetchAllReviewItems<LevelItem>('levels')

export const fetchAllReviewBackgrounds = () => fetchAllReviewItems<BackgroundItem>('backgrounds')

export const fetchAllReviewSkins = () => fetchAllReviewItems<SkinItem>('skins')

export const fetchAllReviewEffects = () => fetchAllReviewItems<EffectItem>('effects')

export const fetchAllReviewParticles = () => fetchAllReviewItems<ParticleItem>('particles')

export const fetchReplays = async () => {
    const list = await sonolusGet<ServerItemList<ReplayItem>>('/replays/list')
    if (!list) return

    return list.items
}

export const fetchReplaysPage = async (cursor?: string, keywords?: string) => {
    const params = [
        cursor ? `cursor=${encodeURIComponent(cursor)}` : '',
        keywords ? `keywords=${encodeURIComponent(keywords)}` : '',
    ]
        .filter(Boolean)
        .join('&')
    return sonolusGet<ServerItemList<ReplayItem>>('/replays/list' + (params ? `?${params}` : ''))
}

export const fetchAllReplaysForLevel = async (levelName: string) => {
    const items: ReplayItem[] = []

    let page = 0
    let pageCount = 1

    while (page < pageCount) {
        const list = await sonolusGet<ServerItemList<ReplayItem> & { pageCount: number }>(
            `/replays/list?page=${page}&keywords=${encodeURIComponent(levelName)}`,
        )
        if (!list) break

        items.push(...list.items)
        pageCount = list.pageCount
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
    const index = records.findIndex(({ name }) =>
        name.endsWith(replay.name.slice(replay.name.lastIndexOf('-') + 1)),
    )
    if (index === -1) return

    return { ...records[index], rank: index + 1 } as Omit<ServerItemLeaderboardRecord, 'rank'> & {
        rank: number
    }
}

export const fetchLevelDetails = async (name: string, sonolusSession?: string) => {
    return sonolusGet<ServerItemDetails<LevelItem>>(`/levels/${name}`, sonolusSession)
}

export const fetchLevelItemInfo = async (sonolusSession?: string) => {
    return sonolusGet<ServerItemInfo>('/levels/info', sonolusSession)
}

export const fetchBackgroundDetails = async (name: string, sonolusSession?: string) => {
    return sonolusGet<ServerItemDetails<BackgroundItem>>(`/backgrounds/${name}`, sonolusSession)
}

export const fetchSkinDetails = async (name: string, sonolusSession?: string) => {
    return sonolusGet<ServerItemDetails<SkinItem>>(`/skins/${name}`, sonolusSession)
}

export const fetchEffectDetails = async (name: string, sonolusSession?: string) => {
    return sonolusGet<ServerItemDetails<EffectItem>>(`/effects/${name}`, sonolusSession)
}

export const fetchParticleDetails = async (name: string, sonolusSession?: string) => {
    return sonolusGet<ServerItemDetails<ParticleItem>>(`/particles/${name}`, sonolusSession)
}

export const fetchItemDetails = async <T>(kind: string, name: string, sonolusSession?: string) => {
    return sonolusGet<ServerItemDetails<T>>(`/${kind}/${name}`, sonolusSession)
}

export const fetchReplayDetails = async (name: string, sonolusSession?: string) => {
    return sonolusGet<ServerItemDetails<ReplayItem>>(`/replays/${name}`, sonolusSession)
}

export const fetchLevelData = async (item: LevelItem) => {
    if (!item.data.url) return

    try {
        const response = await fetch(item.data.url, {
            signal: AbortSignal.timeout(config.timeout),
        })
        if (!response.ok) {
            console.error(
                `Failed to fetch level data: ${response.status} ${response.statusText} for ${item.data.url}`,
            )
            return
        }

        const buffer = await response.arrayBuffer()
        if (buffer.byteLength === 0) {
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
            console.error(
                `Failed to fetch replay data: ${response.status} ${response.statusText} for ${item.data.url}`,
            )
            return
        }

        const buffer = await response.arrayBuffer()
        if (buffer.byteLength === 0) {
            console.error(`Empty response body for replay data: ${item.data.url}`)
            return
        }

        const decompressed = gunzipSync(Buffer.from(buffer))
        return JSON.parse(decompressed.toString()) as ReplayData
    } catch (error) {
        console.error(`Error processing replay data for ${item.data.url}:`, error)
    }
}

const sonolusGet = async <T>(path: string, sonolusSession?: string) => {
    try {
        const headers: Record<string, string> = {}
        if (config.apiKey) {
            headers.Authorization = `Bearer ${config.apiKey}`
        }
        if (sonolusSession) {
            headers['Sonolus-Session'] = sonolusSession
        }

        const response = await fetch(`${config.serverUrl}/sonolus${path}`, {
            headers,
            signal: AbortSignal.timeout(config.timeout),
        })
        if (!response.ok) {
            console.error(response)
            return
        }

        return (await response.json()) as T
    } catch (error: unknown) {
        const err = error as {
            cause?: { code?: string; message?: string }
            name?: string
            message?: string
        }
        const cause = err.cause
        if (
            cause &&
            (cause.code === 'EAI_AGAIN' ||
                cause.code === 'ENOTFOUND' ||
                cause.code === 'ECONNREFUSED' ||
                cause.code === 'ETIMEDOUT' ||
                cause.code === 'ECONNRESET')
        ) {
            console.warn(
                `Failed to fetch from Sonolus API (${path}): ${cause.message ?? cause.code}`,
            )
        } else if (err.name === 'TimeoutError' || err.message?.includes('timeout')) {
            console.warn(`Timeout error fetching from Sonolus API (${path})`)
        } else {
            console.error(`Error fetching from Sonolus API (${path}):`, error)
        }
    }
}

export const submitLevel = async (
    name: string,
    values: string,
    sonolusSession?: string,
    actionPath?: string,
) => {
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
    }
    if (config.apiKey) {
        headers.Authorization = `Bearer ${config.apiKey}`
    }
    if (sonolusSession) {
        headers['Sonolus-Session'] = sonolusSession
    }

    const endpoint = actionPath
        ? actionPath.startsWith('/sonolus')
            ? `${config.serverUrl}${actionPath}`
            : `${config.serverUrl}/sonolus${actionPath.startsWith('/') ? '' : '/'}${actionPath}`
        : `${config.serverUrl}/sonolus/levels/${name}/submit`

    const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ values }),
        signal: AbortSignal.timeout(config.timeout),
    })

    if (!response.ok) {
        let detail = ''
        try {
            const text = await response.text()
            try {
                const parsed = JSON.parse(text) as { message?: string }
                detail = parsed.message ? `: ${parsed.message}` : `: ${text}`
            } catch {
                detail = `: ${text}`
            }
        } catch {
            // Ignore
        }

        if (response.status === 401 || response.status === 403 || response.status === 400) {
            throw new Error(
                `Server rejected the request (${response.status} ${response.statusText}${detail}).`,
            )
        }
        throw new Error(
            `Failed to submit level metadata: ${response.status} ${response.statusText}${detail}`,
        )
    }

    const result = await response.json()
    return result as { key: string; hashes: string[] }
}

export const uploadLevelFile = async (
    name: string,
    uploadKey: string,
    hash: string,
    gzippedBytes: Buffer,
    sonolusSession?: string,
) => {
    const headers: Record<string, string> = {
        'Sonolus-Upload-Key': uploadKey,
    }
    if (config.apiKey) {
        headers.Authorization = `Bearer ${config.apiKey}`
    }
    if (sonolusSession) {
        headers['Sonolus-Session'] = sonolusSession
    }

    const formData = new FormData()
    const blob = new Blob([gzippedBytes], { type: 'application/octet-stream' })
    formData.append('files', blob, hash)

    const response = await fetch(`${config.serverUrl}/sonolus/levels/${name}/upload`, {
        method: 'POST',
        headers,
        body: formData,
        signal: AbortSignal.timeout(config.timeout),
    })

    if (!response.ok) {
        let detail = ''
        try {
            const text = await response.text()
            detail = `: ${text}`
        } catch {
            // Ignore
        }

        if (response.status === 401 || response.status === 403 || response.status === 400) {
            throw new Error(
                `Server rejected the request (${response.status} ${response.statusText}${detail}). This usually means your account lacks administrative permissions or your session is invalid.`,
            )
        }
        throw new Error(
            `Failed to upload level file: ${response.status} ${response.statusText}${detail}`,
        )
    }

    return true
}

const sonolusAuthHeaders = (sonolusSession?: string): Record<string, string> => {
    const headers: Record<string, string> = {}
    if (config.apiKey) {
        headers.Authorization = `Bearer ${config.apiKey}`
    }
    if (sonolusSession) {
        headers['Sonolus-Session'] = sonolusSession
    }
    return headers
}

const readSonolusErrorDetail = async (response: Response): Promise<string> => {
    try {
        const text = await response.text()
        try {
            const parsed = JSON.parse(text) as { message?: string }
            return parsed.message ? `: ${parsed.message}` : `: ${text}`
        } catch {
            return `: ${text}`
        }
    } catch {
        return ''
    }
}

const throwSonolusMutationError = async (response: Response, action: string): Promise<never> => {
    const detail = await readSonolusErrorDetail(response)
    if (response.status === 401 || response.status === 403 || response.status === 400) {
        throw new Error(
            `Server rejected the request (${response.status} ${response.statusText}${detail}).`,
        )
    }
    throw new Error(`Failed to ${action}: ${response.status} ${response.statusText}${detail}`)
}

export const createLevel = async (values: string, sonolusSession?: string) => {
    const headers = {
        ...sonolusAuthHeaders(sonolusSession),
        'Content-Type': 'application/json',
    }

    const response = await fetch(`${config.serverUrl}/sonolus/levels/create`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ values }),
        signal: AbortSignal.timeout(Math.max(config.timeout, 60000)),
    })

    if (!response.ok) {
        await throwSonolusMutationError(response, 'create level')
    }

    return (await response.json()) as ServerCreateItemResponse
}

export const submitItemAction = async (
    kind: string,
    name: string,
    values: string,
    sonolusSession?: string,
) => {
    const headers = {
        ...sonolusAuthHeaders(sonolusSession),
        'Content-Type': 'application/json',
    }

    const response = await fetch(`${config.serverUrl}/sonolus/${kind}/${name}/submit`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ values }),
        signal: AbortSignal.timeout(config.timeout),
    })

    if (!response.ok) {
        await throwSonolusMutationError(response, `submit ${kind} action`)
    }

    return (await response.json()) as {
        key: string
        hashes: string[]
        shouldUpdateItem?: boolean
        shouldRemoveItem?: boolean
        shouldNavigateToItem?: string
    }
}

export const uploadCreatedLevelFiles = async (
    uploadKey: string,
    files: { hash: string; bytes: Buffer }[],
    sonolusSession?: string,
) => {
    const headers = {
        ...sonolusAuthHeaders(sonolusSession),
        'Sonolus-Upload-Key': uploadKey,
    }

    const formData = new FormData()
    for (const file of files) {
        const blob = new Blob([file.bytes], { type: 'application/octet-stream' })
        formData.append('files', blob, file.hash)
    }

    const response = await fetch(`${config.serverUrl}/sonolus/levels/upload`, {
        method: 'POST',
        headers,
        body: formData,
        signal: AbortSignal.timeout(Math.max(config.timeout, 60000)),
    })

    if (!response.ok) {
        await throwSonolusMutationError(response, 'upload created level files')
    }

    return true
}
