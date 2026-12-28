import { EasyPollCreateBody } from './chartOfMonthLogic.js'

export const EASYPOLL_API_BASE = 'https://easypoll.com/api/v1'
export const EASYPOLL_API_KEY_ENV = 'EASYPOLL_API_KEY'

export type EasyPollCreated = {
    id: string
    messageId: string | null
    question: string | null
    failed: string | null
}

export type EasyPollListed = {
    id: string
    question: string | null
    channelId: string
    createdAt: string
}

type FetchLike = typeof fetch

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export const readEasyPollApiKey = (): string | undefined => {
    const value = process.env[EASYPOLL_API_KEY_ENV]?.trim()
    if (!value) return undefined
    return value
}

const requestJson = async <T>(
    apiKey: string,
    path: string,
    init: RequestInit,
    fetchImpl: FetchLike,
    timeoutMs: number,
): Promise<T> => {
    let attempt = 0
    while (true) {
        const response = await fetchImpl(`${EASYPOLL_API_BASE}${path}`, {
            ...init,
            headers: {
                Accept: 'application/json',
                Authorization: `Bearer ${apiKey}`,
                ...(init.body ? { 'Content-Type': 'application/json' } : {}),
            },
            signal: AbortSignal.timeout(timeoutMs),
        })

        if (response.status === 429 && attempt < 3) {
            const retryAfter = Number(response.headers.get('retry-after') ?? '1')
            const waitMs = Number.isFinite(retryAfter) ? Math.max(1, retryAfter) * 1000 : 1000
            attempt += 1
            await sleep(waitMs)
            continue
        }

        const text = await response.text()
        if (!response.ok) {
            throw new Error(
                `EasyPoll ${init.method ?? 'GET'} ${path} failed (${response.status}): ${text}`,
            )
        }
        return JSON.parse(text) as T
    }
}

export const createEasyPoll = async (
    apiKey: string,
    body: EasyPollCreateBody,
    timeoutMs: number,
    fetchImpl: FetchLike = fetch,
): Promise<EasyPollCreated> => {
    const created = await requestJson<EasyPollCreated>(
        apiKey,
        '/polls',
        { method: 'POST', body: JSON.stringify(body) },
        fetchImpl,
        timeoutMs,
    )
    if (!created.id) throw new Error('EasyPoll create response did not include a poll id')
    return created
}

export const findGuildPollByQuestion = async (
    apiKey: string,
    guildId: string,
    channelId: string,
    question: string,
    timeoutMs: number,
    fetchImpl: FetchLike = fetch,
): Promise<EasyPollListed | undefined> => {
    const params = new URLSearchParams({
        search: question,
        channelId,
        limit: '25',
        sort: 'createdAt',
        order: 'desc',
    })
    const page = await requestJson<{ data: EasyPollListed[] }>(
        apiKey,
        `/guilds/${guildId}/polls?${params.toString()}`,
        { method: 'GET' },
        fetchImpl,
        timeoutMs,
    )
    return page.data.find((poll) => poll.question === question && poll.channelId === channelId)
}
