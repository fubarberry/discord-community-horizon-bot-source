import { Message } from 'discord.js'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { config } from './config.js'
import { parseObjectId } from './objectId.js'
import { state } from './state.js'

export const REVIEWABLE_KINDS = ['levels', 'skins', 'backgrounds', 'effects', 'particles'] as const

export type ReviewableKind = (typeof REVIEWABLE_KINDS)[number]

export type MatchedSubmission = {
    kind: ReviewableKind
    name: string
}

export type MatchSubmissionResult =
    | { ok: true; value: MatchedSubmission }
    | { ok: false; error: string }

const KIND_LABEL: Record<ReviewableKind, string> = {
    levels: 'chart',
    skins: 'skin',
    backgrounds: 'background',
    effects: 'SFX',
    particles: 'particle',
}

const ITEM_NAME_PATTERN = /\b([A-Za-z0-9._-]+-\d+)\b/g
const URL_PATTERN = /https?:\/\/[^\s<>\]]+|sonolus:\/\/[^\s<>\]]+/gi

const isReviewableKind = (kind: string | undefined): kind is ReviewableKind => {
    return REVIEWABLE_KINDS.some((reviewable) => reviewable === kind)
}

const uniqueSubmissions = (items: MatchedSubmission[]): MatchedSubmission[] => {
    const seen = new Set<string>()
    const unique: MatchedSubmission[] = []
    for (const item of items) {
        const key = `${item.kind}:${item.name}`
        if (seen.has(key)) continue
        seen.add(key)
        unique.push(item)
    }
    return unique
}

const collectMessageText = (message: Message): string => {
    const parts = [message.content]
    for (const embed of message.embeds) {
        if (embed.url) parts.push(embed.url)
        if (embed.title) parts.push(embed.title)
        if (embed.description) parts.push(embed.description)
        if (embed.author?.url) parts.push(embed.author.url)
        if (embed.author?.name) parts.push(embed.author.name)
        if (embed.footer?.text) parts.push(embed.footer.text)
        for (const field of embed.fields) {
            parts.push(field.name, field.value)
        }
    }
    return parts.filter(Boolean).join('\n')
}

const findTrackedName = (
    kind: ReviewableKind,
    id: string,
    fullName?: string,
): string | undefined => {
    if (fullName) {
        if (kind === 'levels') {
            if (
                existsSync(join('state', 'levels', fullName)) ||
                existsSync(join('state', 'review_levels', fullName))
            ) {
                return fullName
            }
        } else if (
            existsSync(join('state', kind, fullName)) ||
            existsSync(join('state', `review_${kind}`, fullName))
        ) {
            return fullName
        }
        return fullName
    }

    const dirs =
        kind === 'levels'
            ? [join('state', 'levels'), join('state', 'review_levels')]
            : [join('state', kind), join('state', `review_${kind}`)]
    const suffix = `-${id}`
    for (const dir of dirs) {
        if (!existsSync(dir)) continue
        const match = readdirSync(dir).find((name) => name === id || name.endsWith(suffix))
        if (match) return match
    }
    return undefined
}

const matchFromText = (text: string): MatchedSubmission[] => {
    const matches: MatchedSubmission[] = []
    // Names taken from kind-qualified URLs. The same Coconut name can exist as
    // both a chart and a cosmetic, so a later bare-name lookup must not add
    // other kinds for an item the URL already identified.
    const namesFromUrls = new Set<string>()
    let remainingText = text

    for (const raw of text.match(URL_PATTERN) ?? []) {
        const parsed = parseObjectId(raw.replace(/[),.;]+$/, ''), undefined, config.serverUrl)
        if (!parsed.ok || !isReviewableKind(parsed.value.kind)) continue
        const name =
            parsed.value.name ??
            findTrackedName(parsed.value.kind, parsed.value.id, parsed.value.name)
        if (name) {
            matches.push({ kind: parsed.value.kind, name })
            namesFromUrls.add(name)
            remainingText = remainingText.split(raw).join(' ')
        }
    }

    for (const match of remainingText.matchAll(ITEM_NAME_PATTERN)) {
        const itemName = match[1]
        if (!itemName || namesFromUrls.has(itemName)) continue
        for (const kind of REVIEWABLE_KINDS) {
            const tracked = findTrackedName(
                kind,
                itemName.slice(itemName.lastIndexOf('-') + 1),
                itemName,
            )
            if (tracked === itemName) {
                const dirs =
                    kind === 'levels'
                        ? [join('state', 'levels'), join('state', 'review_levels')]
                        : [join('state', kind), join('state', `review_${kind}`)]
                if (dirs.some((dir) => existsSync(join(dir, itemName)))) {
                    matches.push({ kind, name: itemName })
                }
            }
        }
    }

    return uniqueSubmissions(matches)
}

const matchFromReviewThread = (message: Message): MatchedSubmission | undefined => {
    const levelName = state.findReviewLevelByThreadId(message.channelId)
    if (levelName) {
        return { kind: 'levels', name: levelName }
    }
    return undefined
}

export const matchSubmissionFromMessage = (message: Message): MatchSubmissionResult => {
    const fromMessage = matchFromText(collectMessageText(message))
    if (fromMessage.length === 1 && fromMessage[0]) {
        return { ok: true, value: fromMessage[0] }
    }
    if (fromMessage.length > 1) {
        const labels = fromMessage.map((item) => `${KIND_LABEL[item.kind]} ${item.name}`).join(', ')
        return {
            ok: false,
            error: `This message refers to more than one submission (${labels}). Right-click a message that identifies a single chart or cosmetic.`,
        }
    }

    const fromThread = matchFromReviewThread(message)
    if (fromThread) {
        return { ok: true, value: fromThread }
    }

    return {
        ok: false,
        error: 'Could not identify a chart or cosmetic submission from this message. Right-click the announcement, review post, or a message inside the chart review thread.',
    }
}
