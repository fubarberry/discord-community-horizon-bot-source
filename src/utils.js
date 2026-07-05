export const getChannels = (client, channels) =>
    channels.map((id) => {
        const channel = client.channels.cache.get(id)
        if (!channel?.isSendable()) throw new Error(`Channel ${id} is not sendable`)
        return channel
    })
export const sendToChannels = async (channels, message) => {
    for (const channel of channels) {
        try {
            await channel.send(message)
        } catch (error) {
            console.error(error)
        }
    }
}
export const mapGrade = (grade) => {
    switch (grade) {
        case 'allPerfect':
            return 'AP'
        case 'fullCombo':
            return 'FC'
        default:
            return 'Pass'
    }
}

export const getLetterScore = (result, inputs) => {
    if (result.grade === 'fail') {
        return 'F'
    }

    const percentage = result.arcadeScore / 10000

    let perfectPlusCount = 0
    if (inputs && inputs.judgment && inputs.accuracy) {
        for (let i = 0; i < inputs.judgment.length; i++) {
            if (inputs.judgment[i] === 1 && Math.abs(inputs.accuracy[i] ?? 0) <= 0.033) {
                perfectPlusCount++
            }
        }
    }

    let grade = 'E'
    if (result.arcadeScore >= 1000000) {
        if (inputs && perfectPlusCount === result.totalCount) {
            grade = 'Z'
        } else {
            grade = 'SS'
        }
    } else if (percentage >= 97.5) {
        grade = 'S+'
    } else if (percentage >= 95) {
        grade = 'S'
    } else if (percentage >= 92.5) {
        grade = 'A+'
    } else if (percentage >= 90) {
        grade = 'A'
    } else if (percentage >= 85) {
        grade = 'B+'
    } else if (percentage >= 80) {
        grade = 'B'
    } else if (percentage >= 75) {
        grade = 'C+'
    } else if (percentage >= 70) {
        grade = 'C'
    } else if (percentage >= 65) {
        grade = 'D+'
    } else if (percentage >= 60) {
        grade = 'D'
    }

    if ((grade === 'S+' || grade === 'SS' || grade === 'Z') && inputs !== undefined) {
        return `${grade} (${perfectPlusCount}/${result.totalCount})`
    }

    return grade
}
