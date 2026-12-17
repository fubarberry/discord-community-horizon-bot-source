import {
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    unlinkSync,
    writeFileSync,
} from 'node:fs'
import {
    fetchAllBackgrounds,
    fetchAllEffects,
    fetchAllLevels,
    fetchAllParticles,
    fetchAllReviewBackgrounds,
    fetchAllReviewEffects,
    fetchAllReviewParticles,
    fetchAllReviewSkins,
    fetchAllSkins,
    fetchReplays,
} from './client.js'

let users: Record<string, string> = {}
if (existsSync('./state/users.json')) {
    try {
        users = JSON.parse(readFileSync('./state/users.json', 'utf8')) as Record<string, string>
    } catch {
        users = {}
    }
} else {
    writeFileSync('./state/users.json', JSON.stringify(users))
}

if (!existsSync('./state')) {
    mkdirSync('./state')
}

type UserSession = {
    sonolusName: string
    session: string
    expiration: number
}

let sessions: Record<string, UserSession> = {}
if (existsSync('./state/sessions.json')) {
    try {
        sessions = JSON.parse(readFileSync('./state/sessions.json', 'utf8')) as Record<
            string,
            UserSession
        >
    } catch {
        sessions = {}
    }
} else {
    // If ./state directory doesn't exist, it was created above. We can write sessions.json safely now.
    writeFileSync('./state/sessions.json', JSON.stringify(sessions))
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

if (!existsSync('./state/backgrounds')) {
    mkdirSync('./state/backgrounds')

    const backgrounds = await fetchAllBackgrounds()
    if (!backgrounds) throw new Error('Failed to initialize backgrounds')

    for (const { name } of backgrounds) {
        writeFileSync(`./state/backgrounds/${name}`, '')
    }
}

if (!existsSync('./state/skins')) {
    mkdirSync('./state/skins')

    const skins = await fetchAllSkins()
    if (!skins) throw new Error('Failed to initialize skins')

    for (const { name } of skins) {
        writeFileSync(`./state/skins/${name}`, '')
    }
}

if (!existsSync('./state/effects')) {
    mkdirSync('./state/effects')

    const effects = await fetchAllEffects()
    if (!effects) throw new Error('Failed to initialize effects')

    for (const { name } of effects) {
        writeFileSync(`./state/effects/${name}`, '')
    }
}

if (!existsSync('./state/particles')) {
    const particles = await fetchAllParticles()
    if (!particles) throw new Error('Failed to initialize particles')

    mkdirSync('./state/particles')
    for (const { name } of particles) {
        writeFileSync(`./state/particles/${name}`, '')
    }
}

if (!existsSync('./state/review_levels')) {
    mkdirSync('./state/review_levels')
}

const reviewCosmeticFetchers = {
    backgrounds: fetchAllReviewBackgrounds,
    skins: fetchAllReviewSkins,
    effects: fetchAllReviewEffects,
    particles: fetchAllReviewParticles,
} as const

export type CosmeticReviewType = keyof typeof reviewCosmeticFetchers

for (const [type, fetcher] of Object.entries(reviewCosmeticFetchers) as [
    CosmeticReviewType,
    () => Promise<{ name: string }[] | undefined>,
][]) {
    const dir = `./state/review_${type}`
    if (!existsSync(dir)) {
        const items = await fetcher()
        if (!items) throw new Error(`Failed to initialize review ${type}`)

        mkdirSync(dir)
        for (const { name } of items) {
            writeFileSync(`${dir}/${name}`, '')
        }
    }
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

    hasBackground: (name: string) => existsSync(`./state/backgrounds/${name}`),
    addBackground: (name: string) => {
        writeFileSync(`./state/backgrounds/${name}`, '')
    },

    hasSkin: (name: string) => existsSync(`./state/skins/${name}`),
    addSkin: (name: string) => {
        writeFileSync(`./state/skins/${name}`, '')
    },

    hasEffect: (name: string) => existsSync(`./state/effects/${name}`),
    addEffect: (name: string) => {
        writeFileSync(`./state/effects/${name}`, '')
    },

    hasParticle: (name: string) => existsSync(`./state/particles/${name}`),
    addParticle: (name: string) => {
        writeFileSync(`./state/particles/${name}`, '')
    },

    getReviewCosmetics: (type: CosmeticReviewType) => {
        const dir = `./state/review_${type}`
        if (!existsSync(dir)) return []
        return readdirSync(dir)
    },
    hasReviewCosmetic: (type: CosmeticReviewType, name: string) =>
        existsSync(`./state/review_${type}/${name}`),
    addReviewCosmetic: (type: CosmeticReviewType, name: string) => {
        writeFileSync(`./state/review_${type}/${name}`, '')
    },
    removeReviewCosmetic: (type: CosmeticReviewType, name: string) => {
        const path = `./state/review_${type}/${name}`
        if (existsSync(path)) {
            unlinkSync(path)
        }
    },

    getReviewLevels: () => {
        if (!existsSync('./state/review_levels')) return []
        return readdirSync('./state/review_levels')
    },
    getReviewLevelState: (
        name: string,
    ): { hash: string; threads: Record<string, string>; active?: boolean } => {
        const path = `./state/review_levels/${name}`
        if (!existsSync(path)) return { hash: '', threads: {}, active: false }
        const raw = readFileSync(path, 'utf8')
        try {
            const parsed = JSON.parse(raw) as {
                hash: string
                threads: Record<string, string>
                active?: boolean
            }
            parsed.active ??= true
            return parsed
        } catch {
            // Legacy file that was just a hash
            return { hash: raw, threads: {}, active: true }
        }
    },
    hasReviewLevel: (name: string, hash: string) => {
        const stateObj = state.getReviewLevelState(name)
        if (!stateObj.hash) return false
        return !!stateObj.active && stateObj.hash === hash
    },
    setReviewLevelState: (
        name: string,
        stateObj: { hash: string; threads: Record<string, string>; active?: boolean },
    ) => {
        writeFileSync(`./state/review_levels/${name}`, JSON.stringify(stateObj))
    },
    addReviewLevel: (name: string, hash: string) => {
        const existing = state.getReviewLevelState(name)
        existing.hash = hash
        existing.active = true
        state.setReviewLevelState(name, existing)
    },
    removeReviewLevel: (name: string) => {
        if (existsSync(`./state/review_levels/${name}`)) {
            unlinkSync(`./state/review_levels/${name}`)
        }
    },
    findReviewLevelByThreadId: (threadId: string): string | undefined => {
        for (const name of state.getReviewLevels()) {
            const levelState = state.getReviewLevelState(name)
            if (Object.values(levelState.threads).includes(threadId)) {
                return name
            }
        }
        return undefined
    },

    getLinkedUsers: () => {
        return users
    },

    getUserLink: (sonolusName: string) => {
        return users[sonolusName]
    },
    setUserLink: (sonolusName: string, discordId: string) => {
        const updatedUsers: Record<string, string> = {}
        for (const [name, id] of Object.entries(users)) {
            if (id !== discordId) {
                updatedUsers[name] = id
            }
        }
        users = updatedUsers
        users[sonolusName] = discordId
        writeFileSync('./state/users.json', JSON.stringify(users))
    },

    getSession: (discordId: string) => {
        const session = sessions[discordId]
        if (!session) return undefined

        const expMs =
            session.expiration < 10000000000 ? session.expiration * 1000 : session.expiration
        if (Date.now() > expMs) {
            // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
            delete sessions[discordId]
            writeFileSync('./state/sessions.json', JSON.stringify(sessions))
            return undefined
        }
        return session.session
    },
    getValidSession: (): string | undefined => {
        for (const discordId of Object.keys(sessions)) {
            const valid = state.getSession(discordId)
            if (valid) return valid
        }
        return undefined
    },
    saveSession: (discordId: string, sonolusName: string, session: string, expiration: number) => {
        sessions[discordId] = { sonolusName, session, expiration }
        writeFileSync('./state/sessions.json', JSON.stringify(sessions))
    },
}
