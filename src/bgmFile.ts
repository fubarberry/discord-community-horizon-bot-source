import { Srl } from '@sonolus/core'
import { config } from './config.js'
import { fetchBytes } from './utils.js'

const DISCORD_ATTACHMENT_LIMIT = 25 * 1024 * 1024

const CONTENT_TYPE_EXTENSIONS: Record<string, string> = {
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/ogg': 'ogg',
    'application/ogg': 'ogg',
    'audio/flac': 'flac',
    'audio/x-flac': 'flac',
    'audio/wav': 'wav',
    'audio/wave': 'wav',
    'audio/x-wav': 'wav',
    'audio/mp4': 'm4a',
    'audio/aac': 'aac',
    'audio/webm': 'webm',
}

export type BgmDelivery =
    | { mode: 'link'; url: string; filename: string }
    | { mode: 'file'; bytes: Buffer; filename: string }
    | { mode: 'unavailable'; reason: string }

const extensionFromUrl = (url: string): string | undefined => {
    try {
        const pathname = new URL(url).pathname
        const match = /\.([A-Za-z0-9]{2,5})$/.exec(pathname)
        return match?.[1]?.toLowerCase()
    } catch {
        return undefined
    }
}

const extensionFromContentType = (contentType: string | null): string | undefined => {
    if (!contentType) return undefined
    const mime = contentType.split(';')[0]?.trim().toLowerCase()
    if (!mime) return undefined
    return CONTENT_TYPE_EXTENSIONS[mime]
}

const extensionFromMagic = (bytes: Buffer): string | undefined => {
    if (bytes.length >= 3 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
        return 'mp3'
    }
    const second = bytes[1]
    if (
        bytes.length >= 2 &&
        bytes[0] === 0xff &&
        second !== undefined &&
        (second & 0xe0) === 0xe0
    ) {
        return 'mp3'
    }
    if (
        bytes.length >= 4 &&
        bytes[0] === 0x4f &&
        bytes[1] === 0x67 &&
        bytes[2] === 0x67 &&
        bytes[3] === 0x53
    ) {
        return 'ogg'
    }
    if (
        bytes.length >= 4 &&
        bytes[0] === 0x66 &&
        bytes[1] === 0x4c &&
        bytes[2] === 0x61 &&
        bytes[3] === 0x43
    ) {
        return 'flac'
    }
    if (
        bytes.length >= 12 &&
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x41 &&
        bytes[10] === 0x56 &&
        bytes[11] === 0x45
    ) {
        return 'wav'
    }
    if (
        bytes.length >= 8 &&
        bytes[4] === 0x66 &&
        bytes[5] === 0x74 &&
        bytes[6] === 0x79 &&
        bytes[7] === 0x70
    ) {
        return 'm4a'
    }
    return undefined
}

export const displayText = (value: string): string => {
    const trimmed = value.trim()
    if (trimmed.startsWith('##LOCALIZE:')) {
        try {
            const parsed = JSON.parse(trimmed.slice('##LOCALIZE:'.length)) as Record<string, string>
            return parsed.en ?? Object.values(parsed)[0] ?? trimmed
        } catch {
            return trimmed
        }
    }
    if (trimmed.startsWith('##:')) return trimmed.slice(3).trim()
    if (trimmed.startsWith('##')) return trimmed.slice(2).trim()
    return trimmed
}

export const sanitizeDiscordFilename = (name: string): string => {
    const cleaned = Array.from(name)
        .map((char) => {
            const code = char.charCodeAt(0)
            if (code < 32 || '\\/:*?"<>|'.includes(char)) {
                return '_'
            }
            return char
        })
        .join('')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^\.+/, '')
    return cleaned.slice(0, 120) || 'download'
}

export const bgmDownloadName = (title: string, artists: string, extension: string): string => {
    const song = displayText(title) || 'Song'
    const artist = displayText(artists) || 'Artist'
    return `${sanitizeDiscordFilename(`${song} - ${artist}`)}.${extension}`
}

export const chartDataDownloadName = (title: string, artists: string): string =>
    bgmDownloadName(title, artists, 'gz')

const fetchContentType = async (url: string): Promise<string | null> => {
    try {
        const response = await fetch(url, {
            method: 'HEAD',
            signal: AbortSignal.timeout(config.timeout),
        })
        if (!response.ok) return null
        return response.headers.get('content-type')
    } catch {
        return null
    }
}

export const prepareBgmDelivery = async (
    bgm: Srl | undefined,
    title: string,
    artists: string,
): Promise<BgmDelivery> => {
    if (!bgm?.url) {
        return { mode: 'unavailable', reason: 'No BGM' }
    }

    const urlExtension = extensionFromUrl(bgm.url)
    if (urlExtension) {
        return {
            mode: 'link',
            url: bgm.url,
            filename: bgmDownloadName(title, artists, urlExtension),
        }
    }

    const contentType = await fetchContentType(bgm.url)
    const headerExtension = extensionFromContentType(contentType)
    const downloaded = await fetchBytes(bgm.url)
    if (!downloaded) {
        if (headerExtension) {
            return {
                mode: 'unavailable',
                reason: `BGM link has no file extension, and downloading it failed.`,
            }
        }
        return { mode: 'unavailable', reason: `Fetching ${bgm.url} failed` }
    }

    const bytes = Buffer.from(downloaded)
    const extension = headerExtension ?? extensionFromMagic(bytes)
    if (!extension) {
        return {
            mode: 'unavailable',
            reason: 'Could not determine a BGM file extension from the server URL, content type, or file contents.',
        }
    }

    if (bytes.byteLength > DISCORD_ATTACHMENT_LIMIT) {
        return {
            mode: 'unavailable',
            reason: `BGM is too large to attach in Discord (${Math.ceil(bytes.byteLength / (1024 * 1024))} MB).`,
        }
    }

    return {
        mode: 'file',
        bytes,
        filename: bgmDownloadName(title, artists, extension),
    }
}

export type BgmFileResult =
    | { ok: true; bytes: Buffer; filename: string }
    | { ok: false; reason: string }

export const prepareBgmFile = async (
    bgm: Srl | undefined,
    title: string,
    artists: string,
): Promise<BgmFileResult> => {
    const delivery = await prepareBgmDelivery(bgm, title, artists)
    if (delivery.mode === 'file') {
        return { ok: true, bytes: delivery.bytes, filename: delivery.filename }
    }
    if (delivery.mode === 'unavailable') {
        return { ok: false, reason: delivery.reason }
    }

    const downloaded = await fetchBytes(delivery.url)
    if (!downloaded) {
        return { ok: false, reason: `Fetching ${delivery.url} failed` }
    }

    const bytes = Buffer.from(downloaded)
    if (bytes.byteLength > DISCORD_ATTACHMENT_LIMIT) {
        return {
            ok: false,
            reason: `BGM is too large to attach in Discord (${Math.ceil(bytes.byteLength / (1024 * 1024))} MB).`,
        }
    }

    return { ok: true, bytes, filename: delivery.filename }
}
