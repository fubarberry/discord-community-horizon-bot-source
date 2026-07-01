import { CommandInteraction, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js'
import { getOrRequestSession } from './auth.js'

export const qrCommand = {
    data: new SlashCommandBuilder()
        .setName('qr')
        .setDescription('Get a Sonolus authentication QR code/link to switch or link your account')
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

        await interaction.deferReply()

        const session = await getOrRequestSession(interaction, true)
        if (!session) return

        await interaction.editReply({
            content: 'Authenticated successfully! Your new Sonolus session has been saved.',
            embeds: [],
            files: [],
        })
    },
}
