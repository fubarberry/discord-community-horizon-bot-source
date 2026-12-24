import { CommandInteraction, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js'
import { execFile } from 'node:child_process'
import { access, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

/** Prevent overlapping /update runs. Cleared on failure or when no update is needed (success exits). */
let updateInProgress = false

const EXIT_DELAY_MS = 1500
const MAX_OUTPUT_CHARS = 1200
const BUILD_STAMP_FILE = path.join('dist', '.build-revision')

const truncate = (text: string, max = MAX_OUTPUT_CHARS): string => {
    const trimmed = text.trim()
    if (trimmed.length <= max) return trimmed
    return `${trimmed.slice(0, max)}\n…(truncated)`
}

const run = async (
    bin: string,
    args: string[],
    cwd: string,
): Promise<{ success: boolean; output: string }> => {
    try {
        const { stdout, stderr } = await execFileAsync(bin, args, {
            cwd,
            env: process.env,
            maxBuffer: 10 * 1024 * 1024,
        })
        return { success: true, output: `${stdout}\n${stderr}`.trim() }
    } catch (error) {
        const err = error as {
            message?: string
            stdout?: string | Buffer
            stderr?: string | Buffer
        }
        const stdout = err.stdout?.toString() ?? ''
        const stderr = err.stderr?.toString() ?? ''
        const message = err.message ?? 'Command failed'
        return {
            success: false,
            output: [stdout, stderr, message].filter((part) => part.trim().length > 0).join('\n'),
        }
    }
}

const firstLine = (text: string): string => text.split('\n')[0]?.trim() ?? ''

const shortSha = async (cwd: string): Promise<string> => {
    const result = await run('git', ['rev-parse', '--short', 'HEAD'], cwd)
    if (!result.success) return 'unknown'
    const sha = firstLine(result.output)
    return sha.length > 0 ? sha : 'unknown'
}

const currentSha = async (cwd: string): Promise<string | null> => {
    const result = await run('git', ['rev-parse', 'HEAD'], cwd)
    if (!result.success) return null
    const sha = firstLine(result.output)
    return sha.length > 0 ? sha : null
}

const fileExists = async (target: string): Promise<boolean> => {
    try {
        await access(target)
        return true
    } catch {
        return false
    }
}

const resolveUpstream = async (cwd: string): Promise<string | null> => {
    const tracked = await run(
        'git',
        ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'],
        cwd,
    )
    if (tracked.success) {
        const ref = firstLine(tracked.output)
        if (ref.length > 0) return ref
    }

    const branch = await run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], cwd)
    if (!branch.success) return null
    const name = firstLine(branch.output)
    if (name.length === 0 || name === 'HEAD') return null

    const remoteBranch = `origin/${name}`
    const exists = await run('git', ['rev-parse', '--verify', remoteBranch], cwd)
    return exists.success ? remoteBranch : null
}

/** Record the git revision that `dist/` was built from. Called after a successful build. */
export const recordBuildRevision = async (cwd: string): Promise<void> => {
    const sha = await currentSha(cwd)
    if (!sha) return
    await writeFile(path.join(cwd, BUILD_STAMP_FILE), `${sha}\n`, 'utf8')
}

export type UpdateNeed =
    | { status: 'current'; shortSha: string }
    | { status: 'needed' }
    | { status: 'error'; output: string }

/**
 * Decide whether /update can skip pull/install/build/restart.
 *
 * Already up to date only when ALL of these hold after `git fetch`:
 * 1. Local HEAD is not behind the upstream branch (upstream is an ancestor of HEAD).
 * 2. The tracked working tree is clean, so local files match that commit.
 * 3. `dist/index.js` exists and `dist/.build-revision` equals the current HEAD SHA.
 */
export const inspectUpdateNeed = async (cwd: string): Promise<UpdateNeed> => {
    const fetched = await run('git', ['fetch'], cwd)
    if (!fetched.success) {
        return { status: 'error', output: fetched.output }
    }

    const sha = await currentSha(cwd)
    if (!sha) {
        return { status: 'error', output: 'Could not read the current git revision.' }
    }

    const upstream = await resolveUpstream(cwd)
    if (!upstream) {
        return {
            status: 'error',
            output: 'Could not determine the upstream git branch to compare against.',
        }
    }

    const notBehind = await run('git', ['merge-base', '--is-ancestor', upstream, 'HEAD'], cwd)
    if (!notBehind.success) {
        return { status: 'needed' }
    }

    const dirty = await run('git', ['status', '--porcelain', '--untracked-files=no'], cwd)
    if (!dirty.success) {
        return { status: 'error', output: dirty.output }
    }
    if (dirty.output.trim().length > 0) {
        return { status: 'needed' }
    }

    const distIndex = path.join(cwd, 'dist', 'index.js')
    const stampPath = path.join(cwd, BUILD_STAMP_FILE)
    if (!(await fileExists(distIndex)) || !(await fileExists(stampPath))) {
        return { status: 'needed' }
    }

    let stamp: string
    try {
        stamp = (await readFile(stampPath, 'utf8')).trim()
    } catch {
        return { status: 'needed' }
    }
    if (stamp !== sha) {
        return { status: 'needed' }
    }

    return { status: 'current', shortSha: await shortSha(cwd) }
}

export const updateCommand = {
    data: new SlashCommandBuilder()
        .setName('update')
        .setDescription('Pull latest code from git, rebuild, and restart the bot via systemd')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    async execute(interaction: CommandInteraction) {
        if (!interaction.isChatInputCommand()) return

        if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
            await interaction.reply({
                content: 'You do not have permission to run this command. Administrators only.',
                ephemeral: true,
            })
            return
        }

        if (updateInProgress) {
            await interaction.reply({
                content: 'An update is already in progress. Please wait.',
                ephemeral: true,
            })
            return
        }

        updateInProgress = true
        await interaction.deferReply({ ephemeral: true })

        const cwd = process.cwd()
        const beforeSha = await shortSha(cwd)

        try {
            const need = await inspectUpdateNeed(cwd)
            if (need.status === 'error') {
                await interaction.editReply(
                    `**Update aborted** — could not check for updates. The bot was **not** restarted.\n` +
                        `Current revision: \`${beforeSha}\`\n` +
                        '```\n' +
                        `${truncate(need.output)}\n` +
                        '```',
                )
                updateInProgress = false
                return
            }

            if (need.status === 'current') {
                await interaction.editReply(
                    `The bot is already up to date.\nRevision: \`${need.shortSha}\``,
                )
                updateInProgress = false
                return
            }

            const pull = await run('git', ['pull', '--ff-only'], cwd)
            if (!pull.success) {
                await interaction.editReply(
                    `**Update aborted** — \`git pull --ff-only\` failed. The bot was **not** restarted.\n` +
                        `Current revision: \`${beforeSha}\`\n` +
                        '```\n' +
                        `${truncate(pull.output)}\n` +
                        '```',
                )
                updateInProgress = false
                return
            }

            const install = await run('npm', ['install'], cwd)
            if (!install.success) {
                await interaction.editReply(
                    `**Update aborted** — \`npm install\` failed after pull. The bot was **not** restarted.\n` +
                        `Revision after pull: \`${await shortSha(cwd)}\`\n` +
                        '```\n' +
                        `${truncate(install.output)}\n` +
                        '```',
                )
                updateInProgress = false
                return
            }

            const build = await run('npm', ['run', 'build'], cwd)
            if (!build.success) {
                await interaction.editReply(
                    `**Update aborted** — \`npm run build\` failed. The bot was **not** restarted.\n` +
                        `Revision after pull: \`${await shortSha(cwd)}\`\n` +
                        '```\n' +
                        `${truncate(build.output)}\n` +
                        '```',
                )
                updateInProgress = false
                return
            }

            await recordBuildRevision(cwd)

            const afterSha = await shortSha(cwd)
            await interaction.editReply(
                `**Update succeeded.** Pull + install + build completed.\n` +
                    `Revision: \`${beforeSha}\` → \`${afterSha}\`\n` +
                    `Exiting so systemd can restart the bot via \`./run.sh\`…`,
            )

            console.log(
                `[Update] Success (${beforeSha} → ${afterSha}). Exiting in ${EXIT_DELAY_MS}ms for systemd restart.`,
            )
            setTimeout(() => {
                process.exit(0)
            }, EXIT_DELAY_MS)
        } catch (error) {
            console.error('[Update] Unexpected failure:', error)
            updateInProgress = false
            await interaction.editReply(
                '**Update aborted** — an unexpected error occurred. The bot was **not** restarted.',
            )
        }
    },
}
