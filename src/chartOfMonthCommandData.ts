import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js'

export const CHART_OF_MONTH_OVERRIDE_OPTION = 'override'

export const chartOfMonthCommandData = new SlashCommandBuilder()
    .setName('chart-of-the-month')
    .setDescription('Post chart links and create the Chart of the month EasyPoll')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addBooleanOption((option) =>
        option
            .setName(CHART_OF_MONTH_OVERRIDE_OPTION)
            .setDescription('Run the sequence again even if a poll for this month is already saved')
            .setRequired(false),
    )
