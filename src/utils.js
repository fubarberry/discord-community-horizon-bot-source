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

export const getGradeInfo = (result, inputs) => {
    if (result.grade === 'fail') {
        return { grade: 'F', color: '#000000' }
    }

    const percentage = result.arcadeScore / 10000

    let perfectPlusCount = 0
    if (inputs) {
        for (let i = 0; i < inputs.judgment.length; i++) {
            if (inputs.judgment[i] === 1 && Math.abs(inputs.accuracy[i] ?? 0) <= 0.020) {
                perfectPlusCount++
            }
        }
    }

    let grade = 'E'
    let color = '#003C7E'

    if (result.perfect === result.totalCount) {
        if (inputs && perfectPlusCount === result.totalCount) {
            grade = 'Z'
            color = '#7700FF'
        } else if (inputs && perfectPlusCount >= result.totalCount * 0.9) {
            grade = 'SS+'
            color = '#AC00FF'
        } else {
            grade = 'SS'
            color = '#FF006B'
        }
    } else if (percentage >= 97.5) {
        grade = 'S+'
        color = '#FF0000'
    } else if (percentage >= 95) {
        grade = 'S'
        color = '#AA0000'
    } else if (percentage >= 92.5) {
        grade = 'A+'
        color = '#FFA600'
    } else if (percentage >= 90) {
        grade = 'A'
        color = '#D48A00'
    } else if (percentage >= 87.5) {
        grade = 'A-'
        color = '#AF7300'
    } else if (percentage >= 85) {
        grade = 'B+'
        color = '#F4FF00'
    } else if (percentage >= 80) {
        grade = 'B'
        color = '#C2CA00'
    } else if (percentage >= 77.5) {
        grade = 'B-'
        color = '#ACB400'
    } else if (percentage >= 75) {
        grade = 'C+'
        color = '#00FF27'
    } else if (percentage >= 70) {
        grade = 'C'
        color = '#01AA1C'
    } else if (percentage >= 67.5) {
        grade = 'C-'
        color = '#008616'
    } else if (percentage >= 65) {
        grade = 'D+'
        color = '#00C0FF'
    } else if (percentage >= 60) {
        grade = 'D'
        color = '#009BCE'
    } else if (percentage >= 57.5) {
        grade = 'D-'
        color = '#007AA1'
    }

    return { grade, color }
}

export const getLetterScore = (result, inputs) => {
    const { grade } = getGradeInfo(result, inputs)

    let perfectPlusCount = 0
    if (inputs) {
        for (let i = 0; i < inputs.judgment.length; i++) {
            if (inputs.judgment[i] === 1 && Math.abs(inputs.accuracy[i] ?? 0) <= 0.020) {
                perfectPlusCount++
            }
        }
    }

    if ((grade === 'SS' || grade === 'SS+' || grade === 'Z') && inputs !== undefined) {
        return `${grade} (${perfectPlusCount}/${result.perfect})`
    } else if (grade === 'S+' && inputs !== undefined) {
        return `${grade} (${perfectPlusCount}/${result.totalCount})`
    }

    return grade
}
