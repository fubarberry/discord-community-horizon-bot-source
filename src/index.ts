import { Client, Events, GatewayIntentBits } from 'discord.js'
import { config } from './config.js'
import { updateLevels } from './levels.js'
import { updateReplays } from './replays.js'

const client = new Client({ intents: [GatewayIntentBits.Guilds] })

client.once(Events.ClientReady, (client) => {
    console.log('Bot running as', client.user.tag)

    void updateLevels(client)
    void updateReplays(client)
})

void client.login(config.token)
