import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs'
import { fetchAllLevels, fetchReplays } from './client.js'

if (!existsSync('./state')) {
    mkdirSync('./state')
}

let replay: number

if (existsSync('./state/replay.json')) {
    replay = JSON.parse(readFileSync('./state/replay.json', 'utf8')) as never
} else {
    const replays = await fetchReplays()
    if (!replays) throw new Error('Failed to initialize replays')

    replay = replays.reduce(
        (id, replay) => Math.max(id, +replay.name.slice(replay.name.lastIndexOf('-') + 1)),
        0,
    )
    writeFileSync('./state/replay.json', JSON.stringify(replay))
}

if (!existsSync('./state/levels')) {
    mkdirSync('./state/levels')

    const levels = await fetchAllLevels()
    if (!levels) throw new Error('Failed to initialize levels')

    for (const { name } of levels) {
        writeFileSync(`./state/levels/${name}`, '')
    }
}

if (!existsSync('./state/review_levels')) {
    mkdirSync('./state/review_levels')
}

export const state = {
    get replay() {
        return replay
    },
    set replay(value) {
        replay = value
        writeFileSync('./state/replay.json', JSON.stringify(replay))
    },

    hasLevel: (name: string) => existsSync(`./state/levels/${name}`),
    addLevel: (name: string) => {
        writeFileSync(`./state/levels/${name}`, '')
    },

    getReviewLevels: () => {
        if (!existsSync('./state/review_levels')) return []
        return readdirSync('./state/review_levels')
    },
    hasReviewLevel: (name: string, hash: string) => {
        const path = `./state/review_levels/${name}`
        if (!existsSync(path)) return false
        return readFileSync(path, 'utf8') === hash
    },
    addReviewLevel: (name: string, hash: string) => {
        writeFileSync(`./state/review_levels/${name}`, hash)
    },
    removeReviewLevel: (name: string) => {
        if (existsSync(`./state/review_levels/${name}`)) {
            unlinkSync(`./state/review_levels/${name}`)
        }
    },
}
