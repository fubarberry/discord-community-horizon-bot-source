import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { currentUserTagNames, isInternalStatusTag, isSystemTag } from '../dist/chartTags.js'

const auroraTagsOption = {
    query: 'tagIds',
    name: '#TAGS',
    required: false,
    type: 'multi',
    values: [
        { name: '12', title: 'Vanilla' },
        { name: '17', title: 'Chocolate' },
        { name: '16', title: 'Alt Sounds' },
        { name: '3', title: 'Vertical Flicks' },
        { name: '4', title: 'Custom Speed' },
        { name: '5', title: 'Speed Gimmick' },
        { name: '6', title: 'Full Hands Required' },
        { name: '11', title: 'Holdbreak' },
        { name: '14', title: 'Anarchy' },
        { name: '8', title: 'Meme' },
        { name: '7', title: '<1 Minute' },
        { name: '10', title: '>4 Minutes' },
        { name: '1', title: '#FULL_VERSION' },
        { name: '2', title: '#CUT_VERSION' },
        { name: '13', title: '#EXTENDED_VERSION' },
        { name: '15', title: 'ES!!' },
    ],
}

const reviewChartTags = [
    { title: '#REVIEWING' },
    { title: '1', icon: 'comment' },
    { title: '##TIME_RELATIVE:1795840131421' },
    { title: 'Vertical Flicks', icon: 'arrowsUpDown' },
    { title: 'Anarchy', icon: 'warning' },
    { title: '#CUT_VERSION', icon: 'scissors' },
    { title: 'Chocolate', icon: 'iceCream' },
]

describe('internal review tags', () => {
    it('treats Reviewing and Draft as internal status tags', () => {
        assert.equal(isInternalStatusTag({ title: '#REVIEWING' }), true)
        assert.equal(isInternalStatusTag({ title: '#DRAFT' }), true)
        assert.equal(isInternalStatusTag({ title: 'Reviewing' }), true)
        assert.equal(isInternalStatusTag({ title: 'Draft' }), true)
        assert.equal(isSystemTag({ title: '#REVIEWING' }), true)
        assert.equal(isSystemTag({ title: '#DRAFT' }), true)
        assert.equal(isSystemTag({ title: 'Chocolate', icon: 'iceCream' }), false)
    })

    it('maps a reviewing chart without failing on Reviewing', () => {
        const current = currentUserTagNames(reviewChartTags, auroraTagsOption)
        assert.deepEqual(current, { ok: true, names: ['3', '14', '2', '17'] })
    })

    it('maps a draft chart without failing on Draft', () => {
        const current = currentUserTagNames(
            [
                { title: '#DRAFT' },
                { title: '0', icon: 'comment' },
                { title: '##TIME_RELATIVE:1786639318215' },
                { title: 'Alt Sounds', icon: 'effect' },
                { title: '#CUT_VERSION', icon: 'scissors' },
                { title: 'Vanilla', icon: 'iceCream' },
            ],
            auroraTagsOption,
        )
        assert.deepEqual(current, { ok: true, names: ['16', '2', '12'] })
    })

    it('keeps the other user tags when Vanilla replaces Chocolate', () => {
        const current = currentUserTagNames(reviewChartTags, auroraTagsOption)
        assert.equal(current.ok, true)
        const nextNames = current.names.filter((name) => name !== '12' && name !== '17')
        nextNames.push('12')
        assert.deepEqual(nextNames, ['3', '14', '2', '12'])
    })

    it('still fails when a user tag is not on the server form', () => {
        const current = currentUserTagNames(
            [{ title: '#REVIEWING' }, { title: 'Unknown Flavor' }],
            auroraTagsOption,
        )
        assert.equal(current.ok, false)
        assert.match(current.error, /Unknown Flavor/)
    })
})
