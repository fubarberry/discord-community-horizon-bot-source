import { CommandInteraction, PermissionFlagsBits } from 'discord.js'
import { ChartOfMonthRunResult, runChartOfMonthManually } from './chartOfMonth.js'
import {
    CHART_OF_MONTH_OVERRIDE_OPTION,
    chartOfMonthCommandData,
} from './chartOfMonthCommandData.js'
import { monthLabel } from './chartOfMonthLogic.js'

const MAX_REPLY_CHARS = 1900

export const formatChartOfMonthReply = (result: ChartOfMonthRunResult): string => {
    const lines: string[] = []
    if (result.question) lines.push(result.question)
    else if (result.votingMonth) lines.push(`Chart of the month: ${monthLabel(result.votingMonth)}`)

    lines.push(`Charts found: ${result.chartsFound}`)
    if (result.chartLabels.length > 0) {
        for (const [index, label] of result.chartLabels.entries()) {
            lines.push(`${index + 1}. ${label}`)
        }
    }

    lines.push(`Link message posted: ${result.linkMessagePosted ? 'yes' : 'no'}`)

    if (result.pollId) lines.push(`Poll id: ${result.pollId}`)
    else lines.push('Poll id: none')

    switch (result.outcome) {
        case 'posted':
            lines.push('Created a new EasyPoll.')
            break
        case 'recovered':
            lines.push(
                'Reused an existing EasyPoll with the same question. No second poll was created.',
            )
            break
        case 'already_posted':
            lines.push('A poll for this month was already saved. No second poll was created.')
            break
        case 'skipped':
            lines.push('No eligible charts were found, so no poll was created.')
            break
        case 'overflow':
            lines.push(result.error ?? 'Too many eligible charts for one EasyPoll.')
            break
        case 'missing_key':
        case 'error':
            lines.push(`Error: ${result.error ?? 'Unknown error'}`)
            break
        case 'nothing_due':
            lines.push('No monthly poll is due.')
            break
    }

    if (result.automaticWillNotBackfill) {
        lines.push(
            'The automatic check will not backfill this month, because state/chart-of-month.json was first created after the poll due time.',
        )
    }

    const text = lines.join('\n')
    if (text.length <= MAX_REPLY_CHARS) return text
    return `${text.slice(0, MAX_REPLY_CHARS - 1)}…`
}

export const chartOfMonthCommand = {
    data: chartOfMonthCommandData,

    async execute(interaction: CommandInteraction) {
        if (!interaction.isChatInputCommand()) return

        if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
            await interaction.reply({
                content: 'You do not have permission to run this command. Administrators only.',
                ephemeral: true,
            })
            return
        }

        if (!interaction.client.isReady()) {
            await interaction.reply({
                content: 'The bot is not ready yet. Try again in a moment.',
                ephemeral: true,
            })
            return
        }

        await interaction.deferReply({ ephemeral: true })

        try {
            const override = interaction.options.getBoolean(CHART_OF_MONTH_OVERRIDE_OPTION) === true
            const result = await runChartOfMonthManually(interaction.client, new Date(), override)
            await interaction.editReply(formatChartOfMonthReply(result))
        } catch (error) {
            console.error('[ChartOfMonth] Command failed:', error)
            const message = error instanceof Error ? error.message : String(error)
            await interaction.editReply(`Error: ${message}`)
        }
    },
}
