import { Tag } from '@sonolus/core'
import {
    AttachmentBuilder,
    CommandInteraction,
    PermissionFlagsBits,
    SlashCommandBuilder,
} from 'discord.js'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { getOrRequestSession } from './auth.js'
import { fetchLevelDetails, submitLevel } from './client.js'
import { config } from './config.js'
import { localize } from './localize.js'
import { state } from './state.js'

// Tag group definition in strict priority/ordering sequence
type TagGroup = {
    name: string
    tags: {
        raw: string
        localized: string
        aliases: string[]
    }[]
}

const DEFAULT_TAG_GROUPS: string[][] = [
    ['Vanilla', 'Chocolate'],
    ['Solo'],
    ['Full Hands Required'],
    ['Vertical Flicks'],
    ['Custom Speed', 'Speed Gimmick'],
    ['Holdbreak'],
    ['Anarchy'],
    ['Meme'],
    ['<1 Minute', '>4 Minutes'],
    ['#FULL_VERSION', '#CUT_VERSION', '#EXTENDED_VERSION'],
    ['OP Frenzy'],
]

const DEFAULT_SUBSTITUTIONS: Record<string, string> = {
    cutversion: '#CUT_VERSION',
    'cut version': '#CUT_VERSION',
    fullversion: '#FULL_VERSION',
    'full version': '#FULL_VERSION',
    extendedversion: '#EXTENDED_VERSION',
    'extended version': '#EXTENDED_VERSION',
    tag_solo: 'Solo',
    'tag solo': 'Solo',
}

export const getTagGroupsConfig = (): TagGroup[] => {
    const rawGroups =
        config.tagGroups && config.tagGroups.length > 0 ? config.tagGroups : DEFAULT_TAG_GROUPS

    const customSubs = config.tagSubstitutions ?? {}
    const combinedSubs: Record<string, string> = {
        ...DEFAULT_SUBSTITUTIONS,
    }

    for (const [k, v] of Object.entries(customSubs)) {
        combinedSubs[k.toLowerCase().trim()] = v
    }

    return rawGroups.map((group) => ({
        name: group.map((t) => localize(t)).join(' / '),
        tags: group.map((tagTitle) => {
            const rawLower = tagTitle.toLowerCase().trim()
            const locLower = localize(tagTitle).toLowerCase().trim()
            const aliases = new Set<string>()
            aliases.add(rawLower)
            aliases.add(locLower)
            aliases.add(rawLower.replace(/\s+/g, ''))
            aliases.add(locLower.replace(/\s+/g, ''))

            for (const [alias, canon] of Object.entries(combinedSubs)) {
                if (
                    canon.toLowerCase().trim() === rawLower ||
                    canon.toLowerCase().trim() === locLower
                ) {
                    aliases.add(alias)
                    aliases.add(alias.replace(/\s+/g, ''))
                }
            }

            return {
                raw: tagTitle,
                localized: localize(tagTitle),
                aliases: Array.from(aliases),
            }
        }),
    }))
}

type TagMatch = {
    groupIndex: number
    tagIndex: number
    canonicalRaw: string
    canonicalLocalized: string
}

// Helper to normalize tag title for comparison
const matchTagInGroups = (title: string, tagGroups: TagGroup[]): TagMatch | null => {
    const loc = localize(title).toLowerCase().trim()
    const rawLower = title.toLowerCase().trim()

    for (let gIdx = 0; gIdx < tagGroups.length; gIdx++) {
        const group = tagGroups[gIdx]
        if (!group) continue
        for (let tIdx = 0; tIdx < group.tags.length; tIdx++) {
            const tagDef = group.tags[tIdx]
            if (!tagDef) continue
            if (
                tagDef.aliases.includes(loc) ||
                tagDef.aliases.includes(rawLower) ||
                tagDef.raw.toLowerCase() === rawLower ||
                tagDef.localized.toLowerCase() === loc
            ) {
                return {
                    groupIndex: gIdx,
                    tagIndex: tIdx,
                    canonicalRaw: tagDef.raw,
                    canonicalLocalized: tagDef.localized,
                }
            }
        }
    }

    return null
}

export type ProcessedTagResult = {
    newTags: Tag[]
    newTitles: string[]
    originalTitles: string[]
    hasChanges: boolean
}

/**
 * Standardize tags:
 * 1. Filter out system metadata tags (first 3 tags: heartHollow, comment, ##TIME_RELATIVE)
 * 2. Resolve conflicts within slash-separated groups: keep only the latter tag in group order
 * 3. Sort standard tags in the designated order (Groups 1 through 11)
 * 4. Append non-standard tags at the end
 */
export const standardizeTags = (rawTags: Tag[]): ProcessedTagResult => {
    const tagGroups = getTagGroupsConfig()

    // Separate user level tags from system tags (system tags usually are first 3 or have system icons/titles)
    const userTags = rawTags.filter((t) => {
        if (!t.title) return false
        if (t.icon === 'heartHollow' || t.icon === 'comment') return false
        if (t.title.startsWith('##TIME_RELATIVE')) return false
        return true
    })

    const originalTitles = userTags.map((t) => localize(t.title ?? ''))

    // Map each user tag to group information if recognized
    type TagInfo = {
        originalTag: Tag
        match: TagMatch | null
    }

    const tagInfos: TagInfo[] = userTags.map((t) => ({
        originalTag: t,
        match: matchTagInGroups(t.title ?? '', tagGroups),
    }))

    // Group matching tags by groupIndex
    const groupMatches = new Map<number, TagInfo[]>()
    const nonStandardTags: TagInfo[] = []

    for (const info of tagInfos) {
        if (info.match) {
            const existing = groupMatches.get(info.match.groupIndex) ?? []
            existing.push(info)
            groupMatches.set(info.match.groupIndex, existing)
        } else {
            nonStandardTags.push(info)
        }
    }

    const finalTags: Tag[] = []
    const finalTitles: string[] = []

    // 1. Process groups 0..N in order
    for (let gIdx = 0; gIdx < tagGroups.length; gIdx++) {
        const matches = groupMatches.get(gIdx)
        if (!matches || matches.length === 0) continue

        // If multiple tags from the same slash group are present, pick the one with highest tagIndex (latter in sequence)
        let selected = matches[0]
        if (!selected?.match) continue

        let maxTagIndex = selected.match.tagIndex
        for (let i = 1; i < matches.length; i++) {
            const item = matches[i]
            if (item?.match && item.match.tagIndex > maxTagIndex) {
                selected = item
                maxTagIndex = item.match.tagIndex
            }
        }

        if (!selected.match) continue

        const canonicalTitle = selected.match.canonicalRaw
        const canonicalLoc = selected.match.canonicalLocalized

        // Build tag object preserving icon if present
        finalTags.push({
            title: canonicalTitle,
            ...(selected.originalTag.icon ? { icon: selected.originalTag.icon } : {}),
        })
        finalTitles.push(canonicalLoc)
    }

    // 2. Append non-standard tags
    for (const info of nonStandardTags) {
        finalTags.push(info.originalTag)
        finalTitles.push(localize(info.originalTag.title ?? ''))
    }

    // Check if tags changed (either in list/titles or in ordering)
    const hasChanges =
        originalTitles.length !== finalTitles.length ||
        originalTitles.some((t, i) => t !== finalTitles[i])

    return {
        newTags: finalTags,
        newTitles: finalTitles,
        originalTitles,
        hasChanges,
    }
}

/**
 * Parse single IDs, ranges (e.g. "1-50"), or comma-separated lists of IDs/ranges.
 */

export const parseLevelIdRanges = (input: string): Set<number> => {
    const ids = new Set<number>()
    const parts = input.split(',').map((p) => p.trim())

    for (const part of parts) {
        if (!part) continue
        if (part.includes('-')) {
            const [startStr = '', endStr = ''] = part.split('-').map((s) => s.trim())
            const start = parseInt(startStr, 10)
            const end = parseInt(endStr, 10)
            if (!isNaN(start) && !isNaN(end)) {
                const min = Math.min(start, end)
                const max = Math.max(start, end)
                for (let i = min; i <= max; i++) {
                    ids.add(i)
                }
            }
        } else {
            const val = parseInt(part, 10)
            if (!isNaN(val)) {
                ids.add(val)
            }
        }
    }

    return ids
}

export const fixTagsCommand = {
    data: new SlashCommandBuilder()
        .setName('fixtags')
        .setDescription(
            'Standardize level tags to a specified order and remove redundant/conflicting tags',
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addStringOption((option) =>
            option
                .setName('id')
                .setDescription('Level ID or range (e.g. 5 or 1-50)')
                .setRequired(false),
        ),

    async execute(interaction: CommandInteraction) {
        if (!interaction.isChatInputCommand()) return

        if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
            await interaction.reply({
                content: 'You do not have permission to run this command. Administrators only.',
                ephemeral: true,
            })
            return
        }

        await interaction.deferReply()

        const rawIdOption = interaction.options.getString('id', false)
        const targetLevelNames: string[] = []

        if (rawIdOption) {
            const targetIds = parseLevelIdRanges(rawIdOption)
            if (targetIds.size === 0) {
                await interaction.editReply(
                    `Invalid level ID format "${rawIdOption}". Example formats: 5, 1-50, 1-10, 15-20`,
                )
                return
            }

            try {
                const allFiles = readdirSync(path.join('state', 'levels'))
                for (const file of allFiles) {
                    const match = /-(\d+)$/.exec(file)
                    if (match?.[1]) {
                        const numId = parseInt(match[1], 10)
                        if (targetIds.has(numId)) {
                            targetLevelNames.push(file)
                        }
                    }
                }
            } catch (error) {
                console.error(error)
                await interaction.editReply('An error occurred while scanning level files.')
                return
            }

            if (targetLevelNames.length === 0) {
                await interaction.editReply(
                    `No levels found matching ID specification "${rawIdOption}".`,
                )
                return
            }
        } else {
            const reviewLevelName = state.findReviewLevelByThreadId(interaction.channelId)
            if (reviewLevelName) {
                targetLevelNames.push(reviewLevelName)
            } else {
                await interaction.editReply(
                    'You must provide a level ID or range when using this command outside of a review thread.',
                )
                return
            }
        }

        console.log(
            `[fixtags] Executed by ${interaction.user.tag} (ID parameter: "${rawIdOption ?? 'review thread'}") - Targets: ${targetLevelNames.length} level(s)`,
        )

        const sonolusSession = await getOrRequestSession(interaction)
        if (!sonolusSession) {
            console.log('[fixtags] Session authentication pending/failed.')
            return
        }

        await interaction.editReply({
            content: `Authenticated successfully! Processing tag standardization for **${targetLevelNames.length}** level(s)...`,
            embeds: [],
            files: [],
        })

        // Sort levels numerically by ID for clean output report
        targetLevelNames.sort((a, b) => {
            const idA = parseInt(/-(\d+)$/.exec(a)?.[1] ?? '0', 10)
            const idB = parseInt(/-(\d+)$/.exec(b)?.[1] ?? '0', 10)
            return idA - idB
        })

        type LevelReport = {
            name: string
            title: string
            originalTags: string[]
            newTags: string[]
            status: 'Updated' | 'Unchanged' | 'Failed'
            error?: string
        }

        const reports: LevelReport[] = []
        let updatedCount = 0
        let unchangedCount = 0
        let failedCount = 0

        for (let i = 0; i < targetLevelNames.length; i++) {
            const levelName = targetLevelNames[i]
            if (!levelName) continue
            console.log(
                `[fixtags] [${i + 1}/${targetLevelNames.length}] Processing ${levelName}...`,
            )
            try {
                const details = await fetchLevelDetails(levelName, sonolusSession)
                if (!details?.item) {
                    reports.push({
                        name: levelName,
                        title: levelName,
                        originalTags: [],
                        newTags: [],
                        status: 'Failed',
                        error: 'Failed to fetch level details',
                    })
                    failedCount++
                    continue
                }

                const item = details.item
                const displayTitle = `[${item.rating}] ${item.title} - ${item.artists}`
                const tagResult = standardizeTags(item.tags)

                if (!tagResult.hasChanges) {
                    reports.push({
                        name: levelName,
                        title: displayTitle,
                        originalTags: tagResult.originalTitles,
                        newTags: tagResult.newTitles,
                        status: 'Unchanged',
                    })
                    unchangedCount++
                    continue
                }

                // Locate edit action form
                const editAction = details.actions.find((a) => a.type === 'edit')
                if (!editAction) {
                    reports.push({
                        name: levelName,
                        title: displayTitle,
                        originalTags: tagResult.originalTitles,
                        newTags: tagResult.newTitles,
                        status: 'Failed',
                        error: 'No edit action available (lacks edit permission)',
                    })
                    failedCount++
                    continue
                }

                // Find tags form option in edit form
                const tagsOption = editAction.options.find(
                    (o) =>
                        o.query === 'tags' ||
                        o.query === 'tagIds' ||
                        (o.type === 'multi' && o.query.toLowerCase().includes('tag')),
                )

                const tagsQuery = tagsOption?.query ?? 'tags'
                const matchedNames: string[] = []

                const tagGroups = getTagGroupsConfig()
                // Map new tags to option values if option values exist
                if (tagsOption && 'values' in tagsOption && Array.isArray(tagsOption.values)) {
                    const usesNumericIds = tagsOption.values.every((v) =>
                        /^\d+$/.test(v.name.trim()),
                    )

                    for (const newTag of tagResult.newTags) {
                        const targetRaw = (newTag.title ?? '').toLowerCase().trim()
                        const targetLoc = localize(newTag.title ?? '')
                            .toLowerCase()
                            .trim()

                        const matchedVal = tagsOption.values.find((v) => {
                            const vTitleLoc = localize(v.title).toLowerCase().trim()
                            const vRawTitle = v.title.toLowerCase().trim()
                            const vNameLower = v.name.toLowerCase().trim()

                            if (
                                vTitleLoc === targetLoc ||
                                vTitleLoc === targetRaw ||
                                vRawTitle === targetLoc ||
                                vRawTitle === targetRaw ||
                                vNameLower === targetLoc ||
                                vNameLower === targetRaw
                            ) {
                                return true
                            }

                            const matchV = matchTagInGroups(v.title, tagGroups)
                            const matchTarget = matchTagInGroups(newTag.title ?? '', tagGroups)
                            if (
                                matchV?.canonicalRaw === matchTarget?.canonicalRaw &&
                                matchV?.canonicalRaw !== undefined
                            ) {
                                return true
                            }

                            return false
                        })

                        if (matchedVal) {
                            matchedNames.push(matchedVal.name)
                        } else if (!usesNumericIds) {
                            matchedNames.push(newTag.title ?? '')
                        } else {
                            const tagTitleStr = newTag.title ?? 'unknown'
                            console.warn(
                                `[fixtags] Warning: Could not map tag "${tagTitleStr}" to a server tag ID.`,
                            )
                        }
                    }
                } else {
                    for (const newTag of tagResult.newTags) {
                        matchedNames.push(newTag.title ?? '')
                    }
                }

                const params = new URLSearchParams()
                params.append('type', 'edit')
                params.append(tagsQuery, matchedNames.join(','))

                const serializedValues = params.toString()
                await submitLevel(levelName, serializedValues, sonolusSession)

                reports.push({
                    name: levelName,
                    title: displayTitle,
                    originalTags: tagResult.originalTitles,
                    newTags: tagResult.newTitles,
                    status: 'Updated',
                })
                updatedCount++
            } catch (err) {
                console.error(`Error standardizing tags for level ${levelName}:`, err)
                reports.push({
                    name: levelName,
                    title: levelName,
                    originalTags: [],
                    newTags: [],
                    status: 'Failed',
                    error: err instanceof Error ? err.message : String(err),
                })
                failedCount++
            }
        }

        // Format feedback report
        let reportContent = `🏷️ **Tag Standardization Report**\n`
        reportContent += `Processed **${targetLevelNames.length}** level(s): **${updatedCount}** updated, **${unchangedCount}** unchanged, **${failedCount}** failed.\n\n`

        for (const rep of reports) {
            const numId = /-(\d+)$/.exec(rep.name)?.[1] ?? rep.name
            reportContent += `**[${numId}] ${rep.title}** (${rep.name})\n`
            if (rep.status === 'Failed') {
                reportContent += `  • Status: ❌ Failed (${rep.error ?? 'Unknown error'})\n`
            } else {
                reportContent += `  • Original: ${rep.originalTags.length > 0 ? rep.originalTags.join(', ') : 'None'}\n`
                reportContent += `  • New: ${rep.newTags.length > 0 ? rep.newTags.join(', ') : 'None'}\n`
                reportContent += `  • Status: ${rep.status === 'Updated' ? '✅ Updated' : 'ℹ️ Unchanged'}\n`
            }
            reportContent += `\n`
        }

        if (reportContent.length <= 1900) {
            await interaction.editReply({
                content: reportContent,
            })
        } else {
            const attachment = new AttachmentBuilder(Buffer.from(reportContent, 'utf8'), {
                name: 'fixtags_report.txt',
            })
            const summary =
                `🏷️ **Tag Standardization Summary**\n` +
                `Processed **${targetLevelNames.length}** level(s):\n` +
                `• **${updatedCount}** updated\n` +
                `• **${unchangedCount}** unchanged\n` +
                `• **${failedCount}** failed\n\n` +
                `The full before-and-after breakdown report is attached below.`

            await interaction.editReply({
                content: summary,
                files: [attachment],
            })
        }
    },
}
