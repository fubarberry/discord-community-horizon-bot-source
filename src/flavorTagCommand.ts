import { LevelItem, ServerForm } from '@sonolus/core'
import {
    ApplicationCommandType,
    ContextMenuCommandBuilder,
    MessageContextMenuCommandInteraction,
    PermissionFlagsBits,
} from 'discord.js'
import { getOrRequestSession } from './auth.js'
import {
    ChartTagDef,
    CHOCOLATE_TAG,
    findTagOption,
    isSystemTag,
    resolveExistingTagFormName,
    resolveTagFormName,
    VANILLA_TAG,
} from './chartTags.js'
import { fetchLevelDetails, submitLevel } from './client.js'
import { matchSubmissionFromMessage } from './submissionMatch.js'

type Flavor = 'Vanilla' | 'Chocolate'

const FLAVOR_TAGS: Record<Flavor, { tag: ChartTagDef; other: ChartTagDef }> = {
    Vanilla: { tag: VANILLA_TAG, other: CHOCOLATE_TAG },
    Chocolate: { tag: CHOCOLATE_TAG, other: VANILLA_TAG },
}

const flavorCommand = (name: Flavor) => ({
    data: new ContextMenuCommandBuilder()
        .setName(name)
        .setType(ApplicationCommandType.Message)
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
})

export const vanillaCommand = flavorCommand('Vanilla')
export const chocolateCommand = flavorCommand('Chocolate')

const denyIfNotAdmin = async (
    interaction: MessageContextMenuCommandInteraction,
): Promise<boolean> => {
    if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
        return false
    }

    await interaction.reply({
        content: 'You do not have permission to run this command. Administrators only.',
        ephemeral: true,
    })
    return true
}

const findEditAction = (actions: ServerForm[]): ServerForm | undefined => {
    return actions.find((action) => action.type === 'edit')
}

const currentUserTagNames = (
    item: LevelItem,
    option: NonNullable<ReturnType<typeof findTagOption>>,
): { ok: true; names: string[] } | { ok: false; error: string } => {
    const names: string[] = []
    for (const tag of item.tags) {
        if (isSystemTag(tag) || !tag.title) continue
        const resolved = resolveExistingTagFormName(option, tag.title)
        if (!resolved.ok) return resolved
        if (!names.includes(resolved.name)) names.push(resolved.name)
    }
    return { ok: true, names }
}

const describeChart = (name: string, title?: string): string => {
    return title ? `chart **${title}** (${name})` : `chart **${name}**`
}

export const handleFlavorTagContextMenu = async (
    interaction: MessageContextMenuCommandInteraction,
) => {
    if (interaction.commandName !== 'Vanilla' && interaction.commandName !== 'Chocolate') return
    if (await denyIfNotAdmin(interaction)) return

    const matched = matchSubmissionFromMessage(interaction.targetMessage)
    if (!matched.ok) {
        await interaction.reply({ content: matched.error, ephemeral: true })
        return
    }
    if (matched.value.kind !== 'levels') {
        await interaction.reply({
            content: 'Vanilla and Chocolate can only be toggled on a chart message.',
            ephemeral: true,
        })
        return
    }

    await interaction.deferReply({ ephemeral: true })

    const sonolusSession = await getOrRequestSession(interaction)
    if (!sonolusSession) return

    const flavor = FLAVOR_TAGS[interaction.commandName]
    await interaction.editReply({
        content: `Authenticated successfully! Updating ${flavor.tag.displayName} on ${describeChart(matched.value.name)}...`,
        embeds: [],
        files: [],
    })

    try {
        const details = await fetchLevelDetails(matched.value.name, sonolusSession)
        if (!details?.item) {
            await interaction.editReply(`Fetching ${describeChart(matched.value.name)} failed.`)
            return
        }

        const editAction = findEditAction(details.actions)
        if (!editAction) {
            await interaction.editReply(
                `The server did not expose an edit action for this chart. Your Sonolus account may lack edit permission.`,
            )
            return
        }

        const tagsOption = findTagOption(editAction)
        if (!tagsOption) {
            await interaction.editReply('The server edit form has no tags field.')
            return
        }

        const target = resolveTagFormName(tagsOption, flavor.tag)
        if (!target.ok) {
            await interaction.editReply(target.error)
            return
        }
        const other = resolveTagFormName(tagsOption, flavor.other)
        if (!other.ok) {
            await interaction.editReply(other.error)
            return
        }

        const current = currentUserTagNames(details.item, tagsOption)
        if (!current.ok) {
            await interaction.editReply(current.error)
            return
        }

        const hadTarget = current.names.includes(target.name)
        const nextNames = current.names.filter(
            (name) => name !== target.name && name !== other.name,
        )
        if (!hadTarget) nextNames.push(target.name)

        const params = new URLSearchParams()
        params.append('type', editAction.type)
        params.append(tagsOption.query, nextNames.join(','))
        await submitLevel(matched.value.name, params.toString(), sonolusSession)

        const chart = describeChart(matched.value.name, details.item.title)
        if (hadTarget) {
            await interaction.editReply(`Removed ${flavor.tag.displayName} from ${chart}.`)
            return
        }

        const removedOther = current.names.includes(other.name)
        await interaction.editReply(
            removedOther
                ? `Set ${flavor.tag.displayName} on ${chart} and removed ${flavor.other.displayName}.`
                : `Set ${flavor.tag.displayName} on ${chart}.`,
        )
    } catch (error) {
        console.error(error)
        await interaction.editReply(
            `An error occurred: ${error instanceof Error ? error.message : String(error)}`,
        )
    }
}

export const isFlavorTagCommand = (commandName: string): commandName is Flavor => {
    return commandName === 'Vanilla' || commandName === 'Chocolate'
}
