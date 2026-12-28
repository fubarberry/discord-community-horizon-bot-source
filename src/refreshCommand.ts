import { CommandInteraction, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js'
import { getPeriodicCheckNames, requestRefresh } from './periodic.js'

const CHECK_LABELS: Record<string, string> = {
    levels: 'new levels',
    'review-levels': 'review levels',
    replays: 'replays / high scores',
    cosmetics: 'cosmetics (releases + reviews)',
    'chart-of-month': 'chart of the month poll',
}

export const refreshCommand = {
    data: new SlashCommandBuilder()
        .setName('refresh')
        .setDescription('Force all periodic Sonolus checks to run immediately')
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

        await interaction.deferReply({ ephemeral: true })

        try {
            const known = getPeriodicCheckNames()
            if (known.length === 0) {
                await interaction.editReply(
                    'No periodic checks are registered yet. The bot may still be starting up — try again in a moment.',
                )
                return
            }

            const refreshed = requestRefresh()
            const lines = refreshed.map((name) => {
                const label = CHECK_LABELS[name] ?? name
                return `• **${label}** (\`${name}\`)`
            })

            await interaction.editReply(
                `Triggered an immediate refresh of ${refreshed.length} periodic check(s):\n` +
                    `${lines.join('\n')}\n\n` +
                    `Checks that were sleeping between intervals will run now; ` +
                    `any already mid-run will run again as soon as they finish.`,
            )
        } catch (error) {
            console.error('[Refresh] Failed to trigger periodic checks:', error)
            await interaction.editReply('An error occurred while triggering the refresh.')
        }
    },
}
