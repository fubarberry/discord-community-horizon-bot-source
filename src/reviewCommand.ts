import { ServerForm, ServerOption, Text } from '@sonolus/core'
import {
    ApplicationCommandType,
    ContextMenuCommandBuilder,
    LabelBuilder,
    MessageContextMenuCommandInteraction,
    ModalBuilder,
    ModalSubmitInteraction,
    PermissionFlagsBits,
    TextInputBuilder,
    TextInputStyle,
} from 'discord.js'
import { getOrRequestSession } from './auth.js'
import { fetchItemDetails, submitItemAction } from './client.js'
import { localize } from './localize.js'
import {
    MatchedSubmission,
    matchSubmissionFromMessage,
    REVIEWABLE_KINDS,
    ReviewableKind,
} from './submissionMatch.js'

type ReviewAction = 'approve' | 'reject'

const REJECT_MODAL_PREFIX = 'review-reject:'
const REJECT_REASON_ID = 'reason'

const KIND_LABEL: Record<ReviewableKind, string> = {
    levels: 'chart',
    skins: 'skin',
    backgrounds: 'background',
    effects: 'SFX',
    particles: 'particle',
}

export const approveCommand = {
    data: new ContextMenuCommandBuilder()
        .setName('Approve')
        .setType(ApplicationCommandType.Message)
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
}

export const rejectCommand = {
    data: new ContextMenuCommandBuilder()
        .setName('Reject')
        .setType(ApplicationCommandType.Message)
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
}

const denyIfNotAdmin = async (
    interaction: MessageContextMenuCommandInteraction | ModalSubmitInteraction,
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

const actionMatches = (action: ServerForm, reviewAction: ReviewAction): boolean => {
    const type = action.type.toLowerCase()
    const title = String(action.title)
    const localizedTitle = localize(title).toLowerCase()
    const icon = String(action.icon ?? '').toLowerCase()
    const expectedTitle = reviewAction === 'approve' ? Text.Approve : Text.Reject
    const expectedWord = reviewAction === 'approve' ? 'approve' : 'reject'

    return (
        type === expectedWord ||
        title === expectedTitle ||
        localizedTitle === expectedWord ||
        icon === expectedWord
    )
}

const findReviewAction = (
    actions: ServerForm[],
    reviewAction: ReviewAction,
): ServerForm | undefined => {
    return actions.find((action) => actionMatches(action, reviewAction))
}

const encodeDefault = (option: ServerOption): string | undefined => {
    switch (option.type) {
        case 'text':
        case 'textArea':
        case 'file':
            return option.def
        case 'slider':
            return String(option.def)
        case 'toggle':
            return option.def ? '1' : '0'
        case 'select':
            return option.def
        case 'multi':
            return option.values
                .filter((_, index) => option.def[index])
                .map((value) => value.name)
                .join(',')
        case 'serverItem':
            return option.def ? JSON.stringify(option.def) : ''
        case 'serverItems':
            return JSON.stringify(option.def)
        default:
            return undefined
    }
}

const isReasonOption = (option: ServerOption): boolean => {
    if (option.type !== 'text' && option.type !== 'textArea') return false
    const haystack = `${option.query} ${localize(option.name)}`.toLowerCase()
    return /comment|reason|message|feedback|reject|note/.test(haystack)
}

const fillActionValues = (
    action: ServerForm,
    reason: string | undefined,
): { ok: true; values: string } | { ok: false; error: string } => {
    const params = new URLSearchParams()
    params.append('type', action.type)

    const textOptions = action.options.filter(
        (option) => option.type === 'text' || option.type === 'textArea',
    )
    const reasonOption =
        textOptions.find(isReasonOption) ?? (textOptions.length === 1 ? textOptions[0] : undefined)

    for (const option of action.options) {
        if (option.type === 'file' && option.required && !option.def) {
            return {
                ok: false,
                error: `The server's ${localize(action.title)} form requires a file (${localize(option.name)}), so this action was not submitted.`,
            }
        }

        let value = encodeDefault(option)
        if (reasonOption?.query === option.query && reason !== undefined) {
            value = reason
        }

        if (
            option.required &&
            option.type !== 'toggle' &&
            option.type !== 'multi' &&
            (value === undefined || value === '')
        ) {
            return {
                ok: false,
                error: `The server's ${localize(action.title)} form requires ${localize(option.name)}, so this action was not submitted.`,
            }
        }

        if (value !== undefined) {
            params.append(option.query, value)
        }
    }

    return { ok: true, values: params.toString() }
}

const describeItem = (kind: ReviewableKind, name: string, title?: string): string => {
    const label = KIND_LABEL[kind]
    return title ? `${label} **${title}** (${name})` : `${label} **${name}**`
}

const submitReviewAction = async (
    interaction: MessageContextMenuCommandInteraction | ModalSubmitInteraction,
    reviewAction: ReviewAction,
    submission: MatchedSubmission,
    reason?: string,
) => {
    await interaction.deferReply()

    const sonolusSession = await getOrRequestSession(interaction)
    if (!sonolusSession) return

    await interaction.editReply({
        content: `Authenticated successfully! ${reviewAction === 'approve' ? 'Approving' : 'Rejecting'} ${describeItem(submission.kind, submission.name)}...`,
        embeds: [],
        files: [],
    })

    try {
        const details = await fetchItemDetails<{ name: string; title?: string }>(
            submission.kind,
            submission.name,
            sonolusSession,
        )
        if (!details) {
            await interaction.editReply(
                `Fetching ${describeItem(submission.kind, submission.name)} failed.`,
            )
            return
        }

        const action = findReviewAction(details.actions, reviewAction)
        if (!action) {
            const available =
                details.actions.length > 0
                    ? details.actions.map((item) => localize(item.title) || item.type).join(', ')
                    : 'none'
            await interaction.editReply(
                `The server did not expose an ${reviewAction} action for this ${KIND_LABEL[submission.kind]}. Available actions: ${available}. Your Sonolus account may lack review permission, or this item may not be waiting for review.`,
            )
            return
        }

        const filled = fillActionValues(action, reason)
        if (!filled.ok) {
            await interaction.editReply(filled.error)
            return
        }

        const result = await submitItemAction(
            submission.kind,
            submission.name,
            filled.values,
            sonolusSession,
        )
        if (result.hashes.length > 0) {
            await interaction.editReply(
                `The server accepted the ${reviewAction} request for ${describeItem(submission.kind, submission.name, details.item.title)} but asked for a file upload, which this command does not support.`,
            )
            return
        }

        const verb = reviewAction === 'approve' ? 'Approved' : 'Rejected'
        await interaction.editReply(
            `${verb} ${describeItem(submission.kind, submission.name, details.item.title)}.`,
        )
    } catch (error) {
        console.error(error)
        await interaction.editReply(
            `An error occurred: ${error instanceof Error ? error.message : String(error)}`,
        )
    }
}

export const handleReviewContextMenu = async (
    interaction: MessageContextMenuCommandInteraction,
) => {
    if (await denyIfNotAdmin(interaction)) return

    const matched = matchSubmissionFromMessage(interaction.targetMessage)
    if (!matched.ok) {
        await interaction.reply({ content: matched.error, ephemeral: true })
        return
    }

    if (interaction.commandName === 'Reject') {
        const customId = `${REJECT_MODAL_PREFIX}${matched.value.kind}:${matched.value.name}`
        if (customId.length > 100) {
            await interaction.reply({
                content: 'This submission name is too long to reject from Discord.',
                ephemeral: true,
            })
            return
        }

        const modal = new ModalBuilder()
            .setCustomId(customId)
            .setTitle('Reject submission')
            .addLabelComponents(
                new LabelBuilder()
                    .setLabel('Reason (if the server asks for one)')
                    .setTextInputComponent(
                        new TextInputBuilder()
                            .setCustomId(REJECT_REASON_ID)
                            .setStyle(TextInputStyle.Paragraph)
                            .setRequired(false)
                            .setMaxLength(1000),
                    ),
            )
        await interaction.showModal(modal)
        return
    }

    await submitReviewAction(interaction, 'approve', matched.value)
}

export const handleReviewModal = async (interaction: ModalSubmitInteraction) => {
    if (!interaction.customId.startsWith(REJECT_MODAL_PREFIX)) return false

    if (await denyIfNotAdmin(interaction)) return true

    const payload = interaction.customId.slice(REJECT_MODAL_PREFIX.length)
    const separator = payload.indexOf(':')
    const kind = separator === -1 ? '' : payload.slice(0, separator)
    const name = separator === -1 ? '' : payload.slice(separator + 1)
    const reviewableKind = REVIEWABLE_KINDS.find((reviewable) => reviewable === kind)
    if (!reviewableKind || !name) {
        await interaction.reply({
            content: 'Could not read the submission to reject.',
            ephemeral: true,
        })
        return true
    }

    const reason = interaction.fields.getTextInputValue(REJECT_REASON_ID).trim()
    await submitReviewAction(
        interaction,
        'reject',
        { kind: reviewableKind, name },
        reason || undefined,
    )
    return true
}
