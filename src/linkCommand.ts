import { CommandInteraction, PermissionsBitField, SlashCommandBuilder } from 'discord.js'
import { resolveSonolusUsername } from './replayCommand.js'
import { state } from './state.js'
import { cleanUsername } from './utils.js'

export const linkCommand = {
    data: new SlashCommandBuilder()
        .setName('link')
        .setDescription('Link a Sonolus username to a Discord user')
        .addStringOption((option) =>
            option
                .setName('sonolus_username')
                .setDescription(
                    'The exact Sonolus username (e.g. Blushing Boo#573281 or blushingboo)',
                )
                .setRequired(true),
        )
        .addUserOption((option) =>
            option
                .setName('discord_user')
                .setDescription('The Discord user to link (Admins only)')
                .setRequired(false),
        ),

    async execute(interaction: CommandInteraction) {
        if (!interaction.isChatInputCommand()) return

        const sonolusUsername = interaction.options.getString('sonolus_username', true)
        const targetUser = interaction.options.getUser('discord_user')

        let discordId = interaction.user.id

        if (targetUser) {
            // Check if user has admin permissions
            if (!interaction.memberPermissions?.has(PermissionsBitField.Flags.ManageGuild)) {
                await interaction.reply({
                    content:
                        'You do not have permission to link other users. You can only link your own account.',
                    ephemeral: true,
                })
                return
            }
            discordId = targetUser.id
        }

        await interaction.deferReply({ ephemeral: true })

        const resolvedName = await resolveSonolusUsername(sonolusUsername)
        const targetName = cleanUsername(resolvedName ?? sonolusUsername)

        state.setUserLink(targetName, discordId)

        await interaction.editReply({
            content: `Successfully linked Sonolus username **${targetName}** to <@${discordId}>!`,
        })
    },
}
