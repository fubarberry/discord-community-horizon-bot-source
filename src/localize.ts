import { Text } from '@sonolus/core'

export const localize = (text: string) => {
    if (!text.startsWith('#')) return text

    return (
        Object.entries(Text).find(([, value]) => value === text)?.[0] ??
        text
            .slice(1)
            .replace(/_/g, ' ')
            .replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.slice(1).toLowerCase())
    )
}
