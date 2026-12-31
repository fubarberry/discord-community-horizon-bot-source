const EDITOR_ORIGIN = 'https://aurora-eclipse-editor.apps.grok.bot/'
const LEVEL_NAME_ID_PATTERN = /^[A-Za-z0-9._-]+-(\d+)$/

export const chartNumericId = (levelName: string): string | undefined => {
    return LEVEL_NAME_ID_PATTERN.exec(levelName)?.[1]
}

export const auroraEclipseEditorUrl = (levelName: string): string | undefined => {
    const id = chartNumericId(levelName)
    if (!id) return undefined
    return `${EDITOR_ORIGIN}?level=${id}`
}

export const chartReviewEditorLine = (levelName: string): string | undefined => {
    const url = auroraEclipseEditorUrl(levelName)
    if (!url) return undefined
    return `Editor: ${url}`
}
