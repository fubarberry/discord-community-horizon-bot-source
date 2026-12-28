import { Client, Events, GatewayIntentBits } from 'discord.js'
import { updateChartOfMonth } from './chartOfMonth.js'
import { registerCommands, setupInteractionHandler } from './commands.js'
import { config } from './config.js'
import { updateCosmetics } from './cosmetics.js'
import { updateLevels, updateReviewLevels } from './levels.js'
import { updateReplays } from './replays.js'

const client = new Client({ intents: [GatewayIntentBits.Guilds] })

client.once(Events.ClientReady, (client) => {
    console.log('Bot running as', client.user.tag)

    registerCommands(client).catch((err: unknown) => {
        console.error('[Error] Failed to register slash commands:', err)
    })
    setupInteractionHandler(client)

    updateLevels(client).catch((err: unknown) => {
        console.error('[Fatal Error in updateLevels]:', err)
    })
    updateReviewLevels(client).catch((err: unknown) => {
        console.error('[Fatal Error in updateReviewLevels]:', err)
    })
    updateReplays(client).catch((err: unknown) => {
        console.error('[Fatal Error in updateReplays]:', err)
    })
    updateCosmetics(client).catch((err: unknown) => {
        console.error('[Fatal Error in updateCosmetics]:', err)
    })
    updateChartOfMonth(client).catch((err: unknown) => {
        console.error('[Fatal Error in updateChartOfMonth]:', err)
    })
})

void client.login(config.token)
