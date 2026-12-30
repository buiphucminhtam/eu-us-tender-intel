import assert from 'node:assert/strict';
import test from 'node:test';
import { runPipeline } from '../src/pipeline.js';

test('live smoke test pulls real public procurement records across EU TED, UK OCDS, and US USAspending', async () => {
    const summary = await runPipeline({
        keywords: ['software'],
        sources: ['eu_ted', 'uk_contracts_finder', 'uk_find_a_tender', 'usaspending'],
        daysBack: 60,
        maxResultsPerSource: 3,
        stages: 'all',
    });

    assert.ok(summary.totalReturned >= 3, `Expected >= 3 real records, got ${summary.totalReturned} (errors=${JSON.stringify(summary.sourceErrors)})`);
    assert.ok(summary.bySource.eu_ted >= 1, `EU TED should return >=1 notice: ${JSON.stringify(summary.bySource)} ${JSON.stringify(summary.sourceErrors)}`);
    assert.ok(summary.bySource.usaspending >= 1, `USAspending should return >=1 award: ${JSON.stringify(summary.bySource)} ${JSON.stringify(summary.sourceErrors)}`);
    for (const r of summary.results) {
        assert.ok(r.source && r.noticeId && r.url && r.fetchedAt);
    }
});
