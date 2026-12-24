import { LevelData } from '@sonolus/core'
import { gunzipSync } from 'node:zlib'

export type ChartFileResult = { ok: true; gzipped: Buffer } | { ok: false; error: string }

export type ChartFileSizeLimit = {
    minSize?: number
    maxSize?: number
}

const GZIP_MAGIC_0 = 0x1f
const GZIP_MAGIC_1 = 0x8b

const extensionOf = (filename?: string): string => {
    if (!filename) return ''
    const base = filename.split(/[/\\]/).pop() ?? filename
    const dot = base.lastIndexOf('.')
    return dot >= 0 ? base.slice(dot + 1).toLowerCase() : ''
}

const isGzip = (bytes: Buffer): boolean =>
    bytes.length >= 2 && bytes[0] === GZIP_MAGIC_0 && bytes[1] === GZIP_MAGIC_1

const looksLikeSus = (text: string): boolean => {
    const trimmed = text.trimStart()
    if (!trimmed.startsWith('#')) return false
    return /#(?:TITLE|BPM|REQUEST|MEASUREBS|MEASUREHS|TICKS_PER_BEAT)\b/i.test(text)
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

const describeWrongChartSource = (
    filename: string | undefined,
    json: unknown,
): string | undefined => {
    const extension = extensionOf(filename)
    if (extension === 'sus' || extension === 'usc') {
        return `The attached file is a .${extension} chart. Convert it to Sonolus LevelData JSON first, then attach that file.`
    }

    if (isRecord(json) && ('usc' in json || ('objects' in json && !('entities' in json)))) {
        return 'The attached file looks like a USC chart, not Sonolus LevelData. Convert it to LevelData JSON first.'
    }

    return undefined
}

const parseLevelData = (
    text: string,
): { ok: true; data: LevelData } | { ok: false; error: string } => {
    let parsed: unknown
    try {
        parsed = JSON.parse(text) as unknown
    } catch {
        return {
            ok: false,
            error: 'The attached file is not valid Sonolus LevelData JSON.',
        }
    }

    const wrongSource = describeWrongChartSource(undefined, parsed)
    if (wrongSource) {
        return { ok: false, error: wrongSource }
    }

    if (
        !isRecord(parsed) ||
        typeof parsed.bgmOffset !== 'number' ||
        !Array.isArray(parsed.entities)
    ) {
        return {
            ok: false,
            error: 'The attached file is not Sonolus LevelData. It must be JSON with numeric bgmOffset and an entities array.',
        }
    }

    const firstEntity: unknown = parsed.entities[0]
    if (!isRecord(firstEntity) || firstEntity.archetype !== 'Initialization') {
        return {
            ok: false,
            error: 'The attached LevelData is missing an Initialization entity, so it is not a playable chart file.',
        }
    }

    return { ok: true, data: parsed as LevelData }
}

const sizeError = (size: number, limit?: ChartFileSizeLimit): string | undefined => {
    if (limit?.minSize !== undefined && size < limit.minSize) {
        return `The chart file is too small for this server (minimum ${limit.minSize} bytes).`
    }
    if (limit?.maxSize !== undefined && size > limit.maxSize) {
        return `The chart file is too large for this server (maximum ${limit.maxSize} bytes).`
    }
    return undefined
}

export const prepareChartFile = (
    bytes: Buffer,
    filename?: string,
    sizeLimit?: ChartFileSizeLimit,
): ChartFileResult => {
    if (bytes.byteLength === 0) {
        return { ok: false, error: 'The attached chart file is empty.' }
    }

    const extension = extensionOf(filename)
    if (extension === 'sus' || extension === 'usc') {
        return {
            ok: false,
            error: `The attached file is a .${extension} chart. Convert it to Sonolus LevelData JSON first, then attach that file.`,
        }
    }

    const limitError = sizeError(bytes.byteLength, sizeLimit)
    if (limitError) {
        return { ok: false, error: limitError }
    }

    if (!isGzip(bytes)) {
        const text = bytes.toString('utf8')
        if (looksLikeSus(text)) {
            return {
                ok: false,
                error: 'The attached file looks like a SUS chart. Convert it to gzip-compressed Sonolus LevelData JSON first, then attach that file.',
            }
        }
        return {
            ok: false,
            error: 'The attached file must be gzip-compressed Sonolus LevelData JSON. Uncompressed JSON, SUS, and USC files are not accepted.',
        }
    }

    let jsonText: string
    try {
        jsonText = gunzipSync(bytes).toString('utf8')
    } catch {
        return {
            ok: false,
            error: 'The attached file looks gzip-compressed, but it could not be decompressed as Sonolus LevelData.',
        }
    }

    const parsed = parseLevelData(jsonText)
    if (!parsed.ok) return parsed

    return { ok: true, gzipped: bytes }
}
