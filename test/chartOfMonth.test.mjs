import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { PermissionFlagsBits } from 'discord.js'
import {
    EMBED_PACK_SIZE,
    REVEAL_AT_END_VISIBILITY,
    bucharestWallTimeToUtc,
    buildLinkMessages,
    buildPollBody,
    chartOfMonthSequencePlan,
    dueVotingMonths,
    firstEligibleVotingMonth,
    isPollDue,
    nominationCutoff,
    nominationWindowStart,
    parseChartAnnouncement,
    pollDueAt,
    selectNominations,
    votingMonthForManualTrigger,
    votingTypeForCount,
} from '../dist/chartOfMonthLogic.js'
import {
    CHART_OF_MONTH_OVERRIDE_OPTION,
    chartOfMonthCommandData,
} from '../dist/chartOfMonthCommandData.js'
import { createEasyPoll, findGuildPollByQuestion } from '../dist/easypoll.js'

const december = { year: 2026, month: 12 }

const chart = (overrides) => ({
    name: 'chart-1',
    title: 'Song',
    artists: 'Artist',
    author: 'Charter#1',
    url: 'https://example.com/levels/chart-1',
    rating: 12,
    announcedAt: bucharestWallTimeToUtc(2026, 12, 15, 12, 0, 0).getTime(),
    ...overrides,
})

describe('Bucharest schedule', () => {
    it('treats 23:59 on 1 January 2027 in Bucharest as the December due time', () => {
        const due = pollDueAt(december)
        // 1 January is EET (UTC+2)
        assert.equal(due.toISOString(), '2027-01-01T21:59:00.000Z')
        assert.equal(isPollDue(december, new Date('2027-01-01T21:58:59.000Z')), false)
        assert.equal(isPollDue(december, new Date('2027-01-01T21:59:00.000Z')), true)
    })

    it('starts the nomination window at Bucharest midnight on 1 December', () => {
        assert.equal(
            nominationWindowStart(december).toISOString(),
            '2026-11-30T22:00:00.000Z',
        )
    })

    it('uses summer time for a June due date', () => {
        const due = pollDueAt({ year: 2026, month: 6 })
        // 1 July is EEST (UTC+3)
        assert.equal(due.toISOString(), '2026-07-01T20:59:00.000Z')
    })

    it('does not backfill a poll whose due time has already passed', () => {
        const first = firstEligibleVotingMonth(new Date('2026-12-28T12:00:00.000Z'))
        assert.deepEqual(first, december)
        assert.deepEqual(dueVotingMonths(new Date('2026-12-28T12:00:00.000Z'), first), [])
    })

    it('does not backfill December if state is first created after 23:59 on 1 January 2027', () => {
        const first = firstEligibleVotingMonth(new Date('2027-01-01T22:03:00.000Z'))
        assert.deepEqual(first, { year: 2027, month: 1 })
        assert.deepEqual(dueVotingMonths(new Date('2027-01-01T22:03:00.000Z'), first), [])
    })

    it('points a manual trigger on 2 January 2027 at the December voting month', () => {
        assert.deepEqual(
            votingMonthForManualTrigger(new Date('2027-01-01T22:03:00.000Z')),
            december,
        )
    })

    it('includes a chart announced on the first day of the next month', () => {
        const announcedAt = bucharestWallTimeToUtc(2027, 1, 1, 18, 0, 0).getTime()
        const cutoff = nominationCutoff(december, pollDueAt(december))
        const selected = selectNominations(
            [chart({ announcedAt })],
            december,
            cutoff,
            ['Mama Madara#1616115'],
        )
        assert.equal(selected.length, 1)
    })

    it('caps a late run at the end of the first day of the next month', () => {
        const late = new Date('2027-01-03T12:00:00.000Z')
        const cutoff = nominationCutoff(december, late)
        const onSecond = bucharestWallTimeToUtc(2027, 1, 2, 0, 30, 0).getTime()
        const selected = selectNominations(
            [chart({ announcedAt: onSecond, url: 'https://example.com/levels/late' })],
            december,
            cutoff,
            [],
        )
        assert.equal(selected.length, 0)
    })
})

describe('nominations', () => {
    it('skips the excluded authors and charts outside the window', () => {
        const cutoff = nominationCutoff(december, pollDueAt(december))
        const selected = selectNominations(
            [
                chart({ author: 'Mama Madara#1616115', url: 'https://example.com/levels/a' }),
                chart({ author: 'blushing boo#573281', url: 'https://example.com/levels/b' }),
                chart({
                    announcedAt: bucharestWallTimeToUtc(2026, 11, 30, 23, 0, 0).getTime(),
                    url: 'https://example.com/levels/c',
                }),
                chart({ url: 'https://example.com/levels/d', name: 'chart-d' }),
            ],
            december,
            cutoff,
            ['Mama Madara#1616115', 'Blushing Boo#573281'],
        )
        assert.deepEqual(
            selected.map((item) => item.url),
            ['https://example.com/levels/d'],
        )
    })

    it('parses a chart release embed posted by the bot', () => {
        const parsed = parseChartAnnouncement({
            authorIsBot: true,
            createdTimestamp: 1,
            embeds: [
                {
                    title: '🎉 *NEW CHART RELEASE* 🎉',
                    description:
                        '### [[12] Song - Artist](https://coconut.sonolus.com/aurora/levels/chart-1)\nBy: ***Charter#1***\n',
                },
            ],
        })
        assert.equal(parsed?.url, 'https://coconut.sonolus.com/aurora/levels/chart-1')
        assert.equal(parsed?.author, 'Charter#1')
        assert.equal(parsed?.title, 'Song')
        assert.equal(parsed?.artists, 'Artist')
        assert.equal(parsed?.rating, 12)
    })
})

describe('poll shape', () => {
    it('uses buttons up to 20 answers and a select menu up to 25', () => {
        assert.equal(votingTypeForCount(0), 'none')
        assert.equal(votingTypeForCount(20), 'Buttons')
        assert.equal(votingTypeForCount(21), 'SelectMenu')
        assert.equal(votingTypeForCount(25), 'SelectMenu')
        assert.equal(votingTypeForCount(26), 'overflow')
    })

    it('says so in the link message when the poll uses a select menu', () => {
        const nominations = Array.from({ length: 21 }, (_, index) =>
            chart({
                name: `chart-${index}`,
                url: `https://example.com/levels/chart-${index}`,
                title: `Song ${index}`,
            }),
        )
        const messages = buildLinkMessages(december, nominations, 'SelectMenu')
        assert.match(messages.join('\n'), /select menu/)
        assert.match(messages[0], /<https:\/\/example.com\/levels\/chart-0>/)
        assert.match(messages[0], /<https:\/\/example.com\/levels\/chart-20>/)
    })

    it('posts the full chart list with suppressed links, then embed packs of 5', () => {
        const nominations = Array.from({ length: 15 }, (_, index) =>
            chart({
                name: `chart-${index}`,
                url: `https://example.com/levels/chart-${index}`,
                title: `Song ${index}`,
            }),
        )
        const messages = buildLinkMessages(december, nominations, 'Buttons')
        assert.equal(EMBED_PACK_SIZE, 5)
        assert.equal(messages.length, 4)

        const list = messages[0]
        assert.match(list, /Chart of the month/)
        assert.match(list, /Vote in the poll below/)
        for (let index = 0; index < 15; index++) {
            assert.match(list, new RegExp(`${index + 1}\\. \\[12\\] Song ${index} - Artist <https://example.com/levels/chart-${index}>`))
            assert.doesNotMatch(list, new RegExp(`(^|\\n)https://example.com/levels/chart-${index}(\\n|$)`))
        }

        assert.equal(
            messages[1],
            [
                '1. [12] Song 0 - Artist',
                'https://example.com/levels/chart-0',
                '',
                '2. [12] Song 1 - Artist',
                'https://example.com/levels/chart-1',
                '',
                '3. [12] Song 2 - Artist',
                'https://example.com/levels/chart-2',
                '',
                '4. [12] Song 3 - Artist',
                'https://example.com/levels/chart-3',
                '',
                '5. [12] Song 4 - Artist',
                'https://example.com/levels/chart-4',
            ].join('\n'),
        )
        assert.match(messages[2], /^6\. \[12\] Song 5 - Artist\nhttps:\/\/example.com\/levels\/chart-5/)
        assert.match(messages[2], /10\. \[12\] Song 9 - Artist\nhttps:\/\/example.com\/levels\/chart-9$/)
        assert.match(messages[3], /^11\. \[12\] Song 10 - Artist\nhttps:\/\/example.com\/levels\/chart-10/)
        assert.match(messages[3], /15\. \[12\] Song 14 - Artist\nhttps:\/\/example.com\/levels\/chart-14$/)
        assert.equal(messages[2].includes('<https://'), false)
        assert.equal(messages[3].includes('<https://'), false)
    })

    it('posts one embed pack when there are 5 or fewer charts', () => {
        const nominations = Array.from({ length: 5 }, (_, index) =>
            chart({
                name: `chart-${index}`,
                url: `https://example.com/levels/chart-${index}`,
                title: `Song ${index}`,
            }),
        )
        const messages = buildLinkMessages(december, nominations, 'Buttons')
        assert.equal(messages.length, 2)
        assert.match(messages[0], /<https:\/\/example.com\/levels\/chart-4>/)
        assert.match(messages[1], /https:\/\/example.com\/levels\/chart-0/)
        assert.match(messages[1], /https:\/\/example.com\/levels\/chart-4/)
    })

    it('keeps 15 Coconut chart links in one suppressed list message', () => {
        const nominations = Array.from({ length: 15 }, (_, index) =>
            chart({
                name: `coconut-aurora-eclipse-${100 + index}`,
                title: `A reasonably long song title ${index}`,
                artists: 'Some Artist Name',
                url: `https://coconut.sonolus.com/aurora/levels/coconut-aurora-eclipse-${100 + index}`,
                rating: 28,
            }),
        )
        const messages = buildLinkMessages(december, nominations, 'Buttons')
        const list = messages[0]
        assert.ok(list.length <= 2000)
        for (let index = 0; index < 15; index++) {
            assert.match(
                list,
                new RegExp(
                    `<https://coconut.sonolus.com/aurora/levels/coconut-aurora-eclipse-${100 + index}>`,
                ),
            )
        }
        const embedMessages = messages.filter((message) =>
            /(^|\n)https:\/\/coconut\.sonolus\.com\/aurora\/levels\/coconut-aurora-eclipse-\d+(\n|$)/.test(
                message,
            ),
        )
        assert.equal(embedMessages.length, 3)
        assert.match(messages.join('\n'), /Vote in the poll below/)
        const rawUrls = [...messages.join('\n').matchAll(/(^|\n)(https:\/\/coconut[^\n]+)/g)]
        assert.equal(rawUrls.length, 15)
    })

    it('builds a Reveal at End two-day poll with up to 3 choices', () => {
        const now = new Date('2027-01-01T21:59:00.000Z')
        const body = buildPollBody({
            guildId: '12345678901234567',
            channelId: '1398304136482656266',
            votingMonth: december,
            nominations: [chart({}), chart({ name: 'chart-2', url: 'https://example.com/2' })],
            votingType: 'Buttons',
            now,
        })
        assert.equal(body.visibility, REVEAL_AT_END_VISIBILITY)
        assert.equal(body.visibility, 139810)
        assert.equal(body.maxChoices, 2)
        assert.equal(body.votingType, 'Buttons')
        assert.equal(body.endsAt, '2027-01-03T21:59:00.000Z')
        assert.equal(body.answers.length, 2)
        assert.equal(body.question, 'Chart of the month: December 2026')
        assert.match(body.description, /Reveal at End/)
        assert.match(body.description, /hidden until voting closes/)
    })

    it('allows 3 choices on a Reveal at End poll with five charts', () => {
        const now = new Date('2027-01-01T21:59:00.000Z')
        const nominations = ['A', 'B', 'C', 'D', 'E'].map((letter, index) =>
            chart({
                name: `chart-${letter}`,
                title: `Song ${letter}`,
                url: `https://example.com/levels/chart-${index}`,
            }),
        )
        const body = buildPollBody({
            guildId: '12345678901234567',
            channelId: '1398304136482656266',
            votingMonth: december,
            nominations,
            votingType: 'Buttons',
            now,
        })
        assert.equal(body.visibility, 139810)
        assert.equal(body.maxChoices, 3)
        assert.equal(body.votingType, 'Buttons')
        assert.equal(body.answers.length, 5)
    })
})

describe('manual override', () => {
    it('keeps the duplicate guard when override is false and a poll is already saved', () => {
        assert.deepEqual(
            chartOfMonthSequencePlan({
                status: 'posted',
                hasAnnouncementMessages: true,
                override: false,
            }),
            {
                blockedAsAlreadyPosted: true,
                postLinkMessages: false,
                recoverExistingPoll: false,
            },
        )
    })

    it('posts the chart list and embed packs and creates a new poll when override is true', () => {
        assert.deepEqual(
            chartOfMonthSequencePlan({
                status: 'posted',
                hasAnnouncementMessages: true,
                override: true,
            }),
            {
                blockedAsAlreadyPosted: false,
                postLinkMessages: true,
                recoverExistingPoll: false,
            },
        )
    })

    it('retries an unfinished month without override by reusing saved link messages', () => {
        assert.deepEqual(
            chartOfMonthSequencePlan({
                status: 'creating',
                hasAnnouncementMessages: true,
                override: false,
            }),
            {
                blockedAsAlreadyPosted: false,
                postLinkMessages: false,
                recoverExistingPoll: true,
            },
        )
    })

    it('exposes an optional admin override option that defaults to false', () => {
        const json = chartOfMonthCommandData.toJSON()
        assert.equal(json.name, 'chart-of-the-month')
        assert.equal(json.default_member_permissions, String(PermissionFlagsBits.Administrator))
        const option = json.options?.find((item) => item.name === CHART_OF_MONTH_OVERRIDE_OPTION)
        assert.equal(CHART_OF_MONTH_OVERRIDE_OPTION, 'override')
        assert.equal(option?.type, 5)
        assert.equal(option?.required, false)
        assert.equal(option?.description.includes('already saved'), true)
    })
})

describe('EasyPoll client dry run', () => {
    it('posts the poll with the API key and does not call the live API', async () => {
        const calls = []
        const fetchImpl = async (url, init) => {
            calls.push({ url, init })
            return new Response(JSON.stringify({ id: 'poll-1', messageId: '1', question: 'Q', failed: null }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            })
        }

        const created = await createEasyPoll(
            'test-key',
            buildPollBody({
                guildId: '12345678901234567',
                channelId: '1398304136482656266',
                votingMonth: december,
                nominations: [chart({})],
                votingType: 'Buttons',
                now: new Date('2027-01-01T21:59:00.000Z'),
            }),
            1000,
            fetchImpl,
        )

        assert.equal(created.id, 'poll-1')
        assert.equal(calls.length, 1)
        assert.equal(calls[0].url, 'https://easypoll.com/api/v1/polls')
        assert.equal(calls[0].init.headers.Authorization, 'Bearer test-key')
        const body = JSON.parse(calls[0].init.body)
        assert.equal(body.visibility, REVEAL_AT_END_VISIBILITY)
        assert.equal(body.visibility, 139810)
        assert.equal(body.channelId, '1398304136482656266')
    })

    it('reuses an existing poll with the same question instead of creating another', async () => {
        const fetchImpl = async () =>
            new Response(
                JSON.stringify({
                    data: [
                        {
                            id: 'existing',
                            question: 'Chart of the month: December 2026',
                            channelId: '1398304136482656266',
                            createdAt: '2027-01-01T21:59:00.000Z',
                        },
                    ],
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
            )

        const found = await findGuildPollByQuestion(
            'test-key',
            '12345678901234567',
            '1398304136482656266',
            'Chart of the month: December 2026',
            1000,
            fetchImpl,
        )
        assert.equal(found?.id, 'existing')
    })
})
