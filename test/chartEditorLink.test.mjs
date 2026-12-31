import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
    auroraEclipseEditorUrl,
    chartNumericId,
    chartReviewEditorLine,
} from '../dist/chartEditorLink.js'

describe('chart review editor link', () => {
    it('uses the numeric id from a Coconut Aurora Eclipse chart name', () => {
        assert.equal(chartNumericId('coconut-aurora-eclipse-131'), '131')
        assert.equal(
            auroraEclipseEditorUrl('coconut-aurora-eclipse-131'),
            'https://aurora-eclipse-editor.apps.grok.bot/?level=131',
        )
        assert.equal(
            chartReviewEditorLine('coconut-aurora-eclipse-131'),
            'Editor: https://aurora-eclipse-editor.apps.grok.bot/?level=131',
        )
    })

    it('builds a short editor URL for a single-digit chart id', () => {
        assert.equal(
            auroraEclipseEditorUrl('coconut-aurora-eclipse-9'),
            'https://aurora-eclipse-editor.apps.grok.bot/?level=9',
        )
    })

    it('omits the editor line when the chart name has no numeric id', () => {
        assert.equal(chartNumericId('coconut-aurora-eclipse'), undefined)
        assert.equal(auroraEclipseEditorUrl('custom-chart'), undefined)
        assert.equal(chartReviewEditorLine('custom-chart'), undefined)
    })
})
