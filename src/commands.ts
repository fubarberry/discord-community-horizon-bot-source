import { ReplayData, ReplayItem } from '@sonolus/core'
import {
    ChatInputCommandInteraction,
    Client,
    EmbedBuilder,
    Events,
    REST,
    Routes,
    SlashCommandBuilder,
} from 'discord.js'
import { changeChartCommand } from './changeChartCommand.js'
import { changeHpCommand } from './changeHpCommand.js'
import { changeLevelCommand } from './changeLevelCommand.js'
import { chartOfMonthCommand } from './chartOfMonthCommand.js'
import { fetchAllReplaysForLevel, fetchLevelDetails, fetchReplayData } from './client.js'
import { config } from './config.js'
import { downloadChartCommand } from './downloadChartCommand.js'
import { fixBitrateCommand } from './fixBitrateCommand.js'
import { fixTagsCommand } from './fixTagsCommand.js'
import {
    chocolateCommand,
    handleFlavorTagContextMenu,
    isFlavorTagCommand,
    vanillaCommand,
} from './flavorTagCommand.js'
import { linkCommand } from './linkCommand.js'
import { metadataCommand } from './metadataCommand.js'
import { findTrackedLevelName, parseObjectId } from './objectId.js'
import { postChartCommand } from './postChartCommand.js'
import { qrCommand } from './qrCommand.js'
import { refreshCommand } from './refreshCommand.js'
import { replayCommand } from './replayCommand.js'
import {
    approveCommand,
    handleReviewContextMenu,
    handleReviewModal,
    rejectCommand,
} from './reviewCommand.js'
import { updateCommand } from './updateCommand.js'
import { cleanUsername, getLetterScore } from './utils.js'

export const commands = [
    new SlashCommandBuilder()
        .setName('challenge-replays')
        .setDescription('Get a list of replays for a challenge level')
        .addStringOption((option) =>
            option
                .setName('level-id')
                .setDescription('Level ID or Coconut/Sonolus chart link')
                .setRequired(true),
        ),
    metadataCommand.data,
    downloadChartCommand.data,
    linkCommand.data,
    changeHpCommand.data,
    changeLevelCommand.data,
    changeChartCommand.data,
    postChartCommand.data,
    qrCommand.data,
    replayCommand.data,
    fixTagsCommand.data,
    fixBitrateCommand.data,
    refreshCommand.data,
    updateCommand.data,
    chartOfMonthCommand.data,
    approveCommand.data,
    rejectCommand.data,
    vanillaCommand.data,
    chocolateCommand.data,
]

export const registerCommands = async (client: Client<true>) => {
    const rest = new REST().setToken(config.token)
    try {
        console.log('Started refreshing application (/) commands.')

        await rest.put(Routes.applicationCommands(client.user.id), { body: commands })

        console.log('Successfully reloaded application (/) commands.')
    } catch (error) {
        console.error('Failed to register commands:', error)
    }
}

export const setupInteractionHandler = (client: Client<true>) => {
    // eslint-disable-next-line @typescript-eslint/no-misused-promises
    client.on(Events.InteractionCreate, async (interaction) => {
        if (interaction.isModalSubmit()) {
            await handleReviewModal(interaction)
            return
        }

        if (interaction.isMessageContextMenuCommand()) {
            if (interaction.commandName === 'Approve' || interaction.commandName === 'Reject') {
                await handleReviewContextMenu(interaction)
            } else if (isFlavorTagCommand(interaction.commandName)) {
                await handleFlavorTagContextMenu(interaction)
            }
            return
        }

        if (!interaction.isChatInputCommand()) return

        if (interaction.commandName === 'challenge-replays') {
            await handleChallengeReplays(interaction)
        } else if (interaction.commandName === 'metadata') {
            await metadataCommand.execute(interaction)
        } else if (interaction.commandName === 'download-chart') {
            await downloadChartCommand.execute(interaction)
        } else if (interaction.commandName === 'link') {
            await linkCommand.execute(interaction)
        } else if (interaction.commandName === 'change-hp') {
            await changeHpCommand.execute(interaction)
        } else if (interaction.commandName === 'change-level') {
            await changeLevelCommand.execute(interaction)
        } else if (interaction.commandName === 'change-chart') {
            await changeChartCommand.execute(interaction)
        } else if (interaction.commandName === 'upload-chart') {
            await postChartCommand.execute(interaction)
        } else if (interaction.commandName === 'qr') {
            await qrCommand.execute(interaction)
        } else if (interaction.commandName === 'replay') {
            await replayCommand.execute(interaction)
        } else if (interaction.commandName === 'fixtags') {
            await fixTagsCommand.execute(interaction)
        } else if (interaction.commandName === 'fixbitrate') {
            await fixBitrateCommand.execute(interaction)
        } else if (interaction.commandName === 'refresh') {
            await refreshCommand.execute(interaction)
        } else if (interaction.commandName === 'update') {
            await updateCommand.execute(interaction)
        } else if (interaction.commandName === 'chart-of-the-month') {
            await chartOfMonthCommand.execute(interaction)
        }
    })
}

const handleChallengeReplays = async (interaction: ChatInputCommandInteraction) => {
    await interaction.deferReply()

    const rawLevelId = interaction.options.getString('level-id', true)
    const parsed = parseObjectId(rawLevelId, 'levels', config.serverUrl)
    if (!parsed.ok) {
        return await interaction.editReply(parsed.error)
    }

    // Find the level folder/file matching the level ID
    let levelName = ''
    try {
        const match = findTrackedLevelName(parsed.value.id, parsed.value.name)
        if (match) {
            levelName = match
        } else {
            return await interaction.editReply(
                `Could not find a level matching ID "${parsed.value.id}".`,
            )
        }
    } catch (error) {
        console.error(error)
        return await interaction.editReply('An error occurred while accessing level data.')
    }

    try {
        const allReplays = await fetchAllReplaysForLevel(levelName)
        const replays = allReplays.filter(
            (r) => r.level.name === levelName && !r.subtitle.startsWith('F '),
        )

        if (replays.length === 0) {
            return await interaction.editReply(
                `No successful replays found for level **${levelName}**.`,
            )
        }

        // Fetch data in batches to avoid overwhelming the server
        type ProcessedReplay = {
            replay: ReplayItem
            data: ReplayData
            user: string
        }

        const processed: ProcessedReplay[] = []
        const batchSize = 10

        for (let i = 0; i < replays.length; i += batchSize) {
            const chunk = replays.slice(i, i + batchSize)
            const results = await Promise.all(
                chunk.map(async (replay) => {
                    const data = await fetchReplayData(replay)
                    if (!data) return null

                    // For Sonolus replays, author is the username string
                    const user = cleanUsername(replay.author)

                    return { replay, data, user }
                }),
            )

            for (const res of results) {
                if (res) processed.push(res)
            }
        }

        // Group by user and find the best replay per user
        // Criteria: min missed notes -> min good notes -> min great notes
        const bestPerUser = new Map<string, ProcessedReplay>()

        for (const item of processed) {
            const currentBest = bestPerUser.get(item.user)
            if (!currentBest) {
                bestPerUser.set(item.user, item)
            } else {
                const isBetter = compareReplays(item.data, currentBest.data) < 0
                if (isBetter) {
                    bestPerUser.set(item.user, item)
                }
            }
        }

        const sortedBest = Array.from(bestPerUser.values()).sort((a, b) =>
            compareReplays(a.data, b.data),
        )

        // Cutdown if results > 20
        const totalUsers = sortedBest.length
        const displayLimit = 20
        const displayed = sortedBest.slice(0, displayLimit)

        // Build the result string
        let content = ''
        displayed.forEach((item, idx) => {
            const result = item.data.result
            const grade = getLetterScore(result, item.data.inputs)
            content += `${idx + 1}. ${item.user} | ${grade} | ${result.perfect} / ${result.great} / ${result.good} / ${result.miss}\n`
        })

        if (totalUsers > displayLimit) {
            content += `\n*Showing top ${displayLimit} out of ${totalUsers} total replays. Replays have been truncated.*`
        }

        const levelDetails = await fetchLevelDetails(levelName)
        let displayTitle = `Highscores for ${levelName}`
        if (levelDetails?.item) {
            const item = levelDetails.item
            displayTitle = `Highscores for [${item.rating}] ${item.title} - ${item.artists}`
        }

        const embed = new EmbedBuilder()
            .setTitle(displayTitle)
            .setDescription(content || 'No valid replay data could be computed.')
            .setColor(0x0099ff)

        await interaction.editReply({ embeds: [embed] })
    } catch (error) {
        console.error(error)
        await interaction.editReply('An error occurred while computing replays.')
    }
}

// Returns < 0 if a is better, > 0 if b is better, 0 if equal
const compareReplays = (a: ReplayData, b: ReplayData): number => {
    if (a.result.miss !== b.result.miss) return a.result.miss - b.result.miss
    if (a.result.good !== b.result.good) return a.result.good - b.result.good
    return a.result.great - b.result.great
}
