import { readdirSync } from 'node:fs'
import { join } from 'node:path'

export const SONOLUS_OBJECT_KINDS = [
    'levels',
    'replays',
    'skins',
    'backgrounds',
    'effects',
    'particles',
] as const

export type SonolusObjectKind = (typeof SONOLUS_OBJECT_KINDS)[number]

export type ParsedObjectId = {
    id: string
    name?: string
    kind?: SonolusObjectKind
}

export type ParseObjectIdResult = { ok: true; value: ParsedObjectId } | { ok: false; error: string }

const KIND_LABEL: Record<SonolusObjectKind, string> = {
    levels: 'level',
    replays: 'replay',
    skins: 'skin',
    backgrounds: 'background',
    effects: 'effect',
    particles: 'particle',
}

const ITEM_NAME_PATTERN = /^[A-Za-z0-9._-]+-(\d+)$/
const NUMERIC_ID_PATTERN = /^\d+$/
const RANGE_PATTERN = /^(\d+)\s*-\s*(\d+)$/

const kindFromSegment = (segment: string): SonolusObjectKind | undefined => {
    return SONOLUS_OBJECT_KINDS.find((kind) => kind === segment)
}

const unwrapInput = (input: string): string => {
    let value = input.trim()
    if (value.startsWith('<') && value.endsWith('>')) {
        value = value.slice(1, -1).trim()
    }
    const markdown = /^\[[^\]]*]\((.+)\)$/.exec(value)
    if (markdown?.[1]) {
        value = markdown[1].trim()
    }
    return value
}

const looksLikeLink = (value: string): boolean => {
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(value)) return true
    if (value.includes('/levels/') || value.includes('/replays/')) return true
    if (value.includes('/skins/') || value.includes('/backgrounds/')) return true
    if (value.includes('/effects/') || value.includes('/particles/')) return true
    if (/^[a-z0-9.-]+\.[a-z]{2,}\//i.test(value)) return true
    return false
}

const toUrl = (value: string): URL | undefined => {
    const candidates = [value]
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(value) && value.includes('/')) {
        candidates.push(`https://${value}`)
    }

    for (const candidate of candidates) {
        try {
            const normalized = candidate.replace(/^sonolus:\/\//i, 'https://')
            return new URL(normalized)
        } catch {
            // Try the next candidate.
        }
    }
    return undefined
}

const extractIdFromName = (name: string): string | undefined => {
    if (NUMERIC_ID_PATTERN.test(name)) return name
    return ITEM_NAME_PATTERN.exec(name)?.[1]
}

const serverIdentity = (serverUrl: string) => {
    const url = new URL(serverUrl)
    const path = url.pathname.replace(/\/+$/, '')
    const slug = path.split('/').filter(Boolean).at(-1) ?? ''
    return { host: url.host.toLowerCase(), path: path.toLowerCase(), slug: slug.toLowerCase() }
}

const linkMatchesServer = (url: URL, serverUrl: string): boolean => {
    const server = serverIdentity(serverUrl)
    const host = url.host.toLowerCase()
    const path = url.pathname.replace(/\/+$/, '').toLowerCase()

    if (host === server.host) {
        return server.path === '' || path === server.path || path.startsWith(`${server.path}/`)
    }

    if (host === 'open.sonolus.com') {
        return (
            path === `/${server.slug}` ||
            path.startsWith(`/${server.slug}/`) ||
            path === `${server.host}${server.path}` ||
            path.startsWith(`${server.host}${server.path}/`)
        )
    }

    // Short Sonolus deep links: sonolus://aurora-eclipse/levels/...
    if (host === server.slug) {
        return true
    }

    return false
}

const parseLink = (
    value: string,
    expectedKind: SonolusObjectKind | undefined,
    serverUrl: string | undefined,
): ParseObjectIdResult => {
    const url = toUrl(value)
    if (!url) {
        return {
            ok: false,
            error: `Could not read an ID from "${value}". Paste a numeric ID or a Coconut/Sonolus link.`,
        }
    }

    if (serverUrl && !linkMatchesServer(url, serverUrl)) {
        return {
            ok: false,
            error: `That link is not for this bot's Sonolus server. Paste an ID or a link from the configured server.`,
        }
    }

    const segments = url.pathname.split('/').filter(Boolean)
    const sonolusIndex = segments.findIndex((segment) => segment.toLowerCase() === 'sonolus')
    const searchFrom = sonolusIndex >= 0 ? sonolusIndex + 1 : 0

    let kind: SonolusObjectKind | undefined
    let itemName: string | undefined
    for (let i = searchFrom; i < segments.length; i++) {
        const segment = segments[i]
        if (!segment) continue
        const matchedKind = kindFromSegment(segment.toLowerCase())
        if (!matchedKind) continue
        const next = segments[i + 1]
        if (!next || next.toLowerCase() === 'list' || next.toLowerCase() === 'info') {
            return {
                ok: false,
                error: `That link does not include a ${KIND_LABEL[matchedKind]} ID.`,
            }
        }
        kind = matchedKind
        itemName = decodeURIComponent(next)
        break
    }

    if (!kind || !itemName) {
        return {
            ok: false,
            error: `Could not read an ID from "${value}". Paste a numeric ID or a Coconut/Sonolus object link.`,
        }
    }

    if (expectedKind && kind !== expectedKind) {
        return {
            ok: false,
            error: `That link is for a ${KIND_LABEL[kind]}, but this field needs a ${KIND_LABEL[expectedKind]} ID.`,
        }
    }

    const id = extractIdFromName(itemName)
    if (!id) {
        return {
            ok: false,
            error: `Could not extract a usable ID from "${itemName}".`,
        }
    }

    return { ok: true, value: { id, name: itemName, kind } }
}

export const parseObjectId = (
    input: string,
    expectedKind?: SonolusObjectKind,
    serverUrl?: string,
): ParseObjectIdResult => {
    const value = unwrapInput(input)
    if (!value) {
        return { ok: false, error: 'No ID or link was provided.' }
    }

    if (looksLikeLink(value)) {
        return parseLink(value, expectedKind, serverUrl)
    }

    if (NUMERIC_ID_PATTERN.test(value)) {
        return { ok: true, value: { id: value, kind: expectedKind } }
    }

    const nameId = extractIdFromName(value)
    if (nameId) {
        return { ok: true, value: { id: nameId, name: value, kind: expectedKind } }
    }

    return {
        ok: false,
        error: `Could not read an ID from "${value}". Paste a numeric ID or a Coconut/Sonolus link.`,
    }
}

export const parseLevelIdSelection = (
    input: string,
    serverUrl?: string,
): { ok: true; ids: Set<number> } | { ok: false; error: string } => {
    const ids = new Set<number>()
    const parts = input
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)

    if (parts.length === 0) {
        return { ok: false, error: 'No level ID or link was provided.' }
    }

    for (const part of parts) {
        const range = RANGE_PATTERN.exec(part)
        if (range?.[1] && range[2]) {
            const start = Number.parseInt(range[1], 10)
            const end = Number.parseInt(range[2], 10)
            const min = Math.min(start, end)
            const max = Math.max(start, end)
            for (let i = min; i <= max; i++) {
                ids.add(i)
            }
            continue
        }

        const parsed = parseObjectId(part, 'levels', serverUrl)
        if (!parsed.ok) {
            return parsed
        }

        const numericId = Number.parseInt(parsed.value.id, 10)
        if (!Number.isFinite(numericId) || numericId < 1) {
            return {
                ok: false,
                error: `Could not read a usable level ID from "${part}".`,
            }
        }
        ids.add(numericId)
    }

    if (ids.size === 0) {
        return {
            ok: false,
            error: `Invalid level ID format "${input}". Example formats: 5, 1-50, or a chart link.`,
        }
    }

    return { ok: true, ids }
}

export const findTrackedLevelName = (id: string, fullName?: string): string | undefined => {
    const levels = readdirSync(join('state', 'levels'))
    if (fullName) {
        const exact = levels.find((name) => name === fullName)
        if (exact) return exact
    }
    const suffix = `-${id}`
    return levels.find((name) => name.endsWith(suffix))
}
