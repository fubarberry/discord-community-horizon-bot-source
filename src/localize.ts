import { Text } from '@sonolus/core'

export const localize = (text: string) => {
    if (!text.startsWith('#')) return text
    if (text.startsWith('##:')) return text.slice(3).trim()
    if (text.startsWith('##')) return text.slice(2).trim()

    const key = Object.entries(Text).find(([, value]) => value === text)?.[0]
    if (key) {
        return key.replace(/([a-z])([A-Z])/g, '$1 $2')
    }

    return text
        .slice(1)
        .replace(/_/g, ' ')
        .replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.slice(1).toLowerCase())
}
