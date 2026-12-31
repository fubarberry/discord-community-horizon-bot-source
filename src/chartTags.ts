import { ServerForm, ServerMultiOption, ServerOption, Tag } from '@sonolus/core'
import { localize } from './localize.js'

export type ChartTagDef = {
    displayName: string
    backendTitle: string
}

export type BooleanChartTag = ChartTagDef & {
    optionName: string
}

export type CategoryChartTag = {
    optionName: string
    label: string
    choices: ChartTagDef[]
}

export const BOOLEAN_CHART_TAGS: BooleanChartTag[] = [
    { optionName: 'alt-sounds', displayName: 'Alt Sounds', backendTitle: 'Alt Sounds' },
    {
        optionName: 'vertical-flicks',
        displayName: 'Vertical Flicks',
        backendTitle: 'Vertical Flicks',
    },
    {
        optionName: 'full-hands-required',
        displayName: 'Full Hands Required',
        backendTitle: 'Full Hands Required',
    },
    { optionName: 'meme', displayName: 'Meme', backendTitle: 'Meme' },
    { optionName: 'enstars', displayName: 'ES!!', backendTitle: 'ES!!' },
]

export const CATEGORY_CHART_TAGS: CategoryChartTag[] = [
    {
        optionName: 'speed',
        label: 'Speed',
        choices: [
            { displayName: 'Speed Gimmick', backendTitle: 'Speed Gimmick' },
            { displayName: 'Custom Speed', backendTitle: 'Custom Speed' },
        ],
    },
    {
        optionName: 'readability',
        label: 'Readability',
        choices: [
            { displayName: 'Holdbreak', backendTitle: 'Holdbreak' },
            { displayName: 'Anarchy', backendTitle: 'Anarchy' },
        ],
    },
    {
        optionName: 'length',
        label: 'Length',
        choices: [
            { displayName: '<1 Minute', backendTitle: '<1 Minute' },
            { displayName: '>4 Minutes', backendTitle: '>4 Minutes' },
        ],
    },
    {
        optionName: 'version',
        label: 'Version',
        choices: [
            { displayName: 'Full Version', backendTitle: '#FULL_VERSION' },
            { displayName: 'Cut Version', backendTitle: '#CUT_VERSION' },
            { displayName: 'Extended Version', backendTitle: '#EXTENDED_VERSION' },
        ],
    },
]

export const VANILLA_TAG: ChartTagDef = { displayName: 'Vanilla', backendTitle: 'Vanilla' }
export const CHOCOLATE_TAG: ChartTagDef = { displayName: 'Chocolate', backendTitle: 'Chocolate' }

export const isTagOption = (option: ServerOption): option is ServerMultiOption => {
    if (option.type !== 'multi') return false
    const query = option.query.toLowerCase()
    return query === 'tags' || query === 'tagids' || query.includes('tag')
}

export const findTagOption = (form: ServerForm): ServerMultiOption | undefined => {
    return form.options.find(isTagOption)
}

const INTERNAL_STATUS_TITLES = new Set(['#REVIEWING', '#DRAFT'])

export const isInternalStatusTag = (tag: Tag): boolean => {
    if (!tag.title) return false
    if (INTERNAL_STATUS_TITLES.has(tag.title)) return true
    const localized = localize(tag.title)
    return localized === 'Reviewing' || localized === 'Draft'
}

export const isSystemTag = (tag: Tag): boolean => {
    if (!tag.title) return true
    if (tag.icon === 'heartHollow' || tag.icon === 'comment') return true
    if (tag.title.startsWith('##TIME_RELATIVE')) return true
    return isInternalStatusTag(tag)
}

const valueMatchesDef = (value: { name: string; title: string }, def: ChartTagDef): boolean => {
    return (
        value.title === def.backendTitle ||
        value.title === def.displayName ||
        localize(value.title) === def.displayName ||
        value.name === def.backendTitle
    )
}

export const resolveTagFormName = (
    option: ServerMultiOption,
    def: ChartTagDef,
): { ok: true; name: string } | { ok: false; error: string } => {
    const matches = option.values.filter((value) => valueMatchesDef(value, def))
    const match = matches[0]
    if (matches.length === 1 && match) {
        return { ok: true, name: match.name }
    }
    if (matches.length === 0) {
        return {
            ok: false,
            error: `The server tag list has no live tag matching "${def.displayName}".`,
        }
    }
    return {
        ok: false,
        error: `The server tag list has more than one live tag matching "${def.displayName}".`,
    }
}

export const resolveExistingTagFormName = (
    option: ServerMultiOption,
    title: string,
): { ok: true; name: string } | { ok: false; error: string } => {
    const localized = localize(title)
    const matches = option.values.filter((value) => {
        return (
            value.title === title ||
            localize(value.title) === localized ||
            value.name === title ||
            value.title === localized
        )
    })
    const match = matches[0]
    if (matches.length === 1 && match) {
        return { ok: true, name: match.name }
    }
    if (matches.length === 0) {
        return {
            ok: false,
            error: `Could not match the chart's current tag "${localized || title}" to a server tag.`,
        }
    }
    return {
        ok: false,
        error: `The chart's current tag "${localized || title}" matched more than one server tag.`,
    }
}

export const currentUserTagNames = (
    tags: Tag[],
    option: ServerMultiOption,
): { ok: true; names: string[] } | { ok: false; error: string } => {
    const names: string[] = []
    for (const tag of tags) {
        if (isSystemTag(tag) || !tag.title) continue
        const resolved = resolveExistingTagFormName(option, tag.title)
        if (!resolved.ok) return resolved
        if (!names.includes(resolved.name)) names.push(resolved.name)
    }
    return { ok: true, names }
}

export const collectUploadChartTags = (
    getBoolean: (name: string) => boolean | null,
    getString: (name: string) => string | null,
): { ok: true; tags: ChartTagDef[] } | { ok: false; error: string } => {
    const tags: ChartTagDef[] = []

    for (const tag of BOOLEAN_CHART_TAGS) {
        if (getBoolean(tag.optionName) === true) {
            tags.push(tag)
        }
    }

    for (const category of CATEGORY_CHART_TAGS) {
        const selected = getString(category.optionName)
        if (!selected) continue
        const choice = category.choices.find((item) => item.displayName === selected)
        if (!choice) {
            return {
                ok: false,
                error: `Unknown ${category.label} tag "${selected}".`,
            }
        }
        tags.push(choice)
    }

    return { ok: true, tags }
}

export const encodeResolvedTagNames = (
    option: ServerMultiOption,
    tags: ChartTagDef[],
): { ok: true; value: string } | { ok: false; error: string } => {
    const names: string[] = []
    for (const tag of tags) {
        const resolved = resolveTagFormName(option, tag)
        if (!resolved.ok) return resolved
        names.push(resolved.name)
    }
    return { ok: true, value: names.join(',') }
}
