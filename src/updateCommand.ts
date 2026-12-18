import { CommandInteraction, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

/** Prevent overlapping /update runs. Cleared only on failure (success exits the process). */
let updateInProgress = false

const EXIT_DELAY_MS = 1500
const MAX_OUTPUT_CHARS = 1200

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

const shortSha = async (cwd: string): Promise<string> => {
    const result = await run('git', ['rev-parse', '--short', 'HEAD'], cwd)
    if (!result.success) return 'unknown'
    const sha = result.output.split('\n')[0]?.trim()
    return sha && sha.length > 0 ? sha : 'unknown'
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
        await interaction.deferReply()

        const cwd = process.cwd()
        const beforeSha = await shortSha(cwd)

        try {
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
