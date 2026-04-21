import { Client, Events, GatewayIntentBits } from 'discord.js'
import { config } from './config.js'
import { updateLevels, updateReviewLevels } from './levels.js'
import { updateReplays } from './replays.js'
import { registerCommands, setupInteractionHandler } from './commands.js'

const client = new Client({ intents: [GatewayIntentBits.Guilds] })

client.once(Events.ClientReady, (client) => {
    console.log('Bot running as', client.user.tag)

    void registerCommands(client)
    setupInteractionHandler(client)

    void updateLevels(client)
    void updateReviewLevels(client)
    void updateReplays(client)
})

void client.login(config.token)
