import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTedQuery, normalizeTedNotice, pickLangText } from '../src/sources/eu_ted.js';
import { matchesKeywords, normalizeOcdsRelease } from '../src/sources/uk_ocds.js';
import { FREE_TIER_MAX_RECORDS, runPipeline } from '../src/pipeline.js';

test('pickLangText prefers English and falls back cleanly', () => {
    assert.equal(pickLangText({ deu: ['Stadt Berlin'], eng: ['City of Berlin'] }), 'City of Berlin');
    assert.equal(pickLangText({ deu: ['Gemeinde Steinmauern'] }), 'Gemeinde Steinmauern');
    assert.equal(pickLangText(null), null);
});

test('buildTedQuery sanitizes keywords and appends publication-date', () => {
    const q = buildTedQuery(['cloud" OR', 'software'], 30);
    assert.match(q, /publication-date >= \d{8}/);
    assert.match(q, /FT ~ "cloud OR"/);
    assert.match(q, /FT ~ "software"/);
});

test('normalizeTedNotice and normalizeOcdsRelease produce consistent schema', () => {
    const ted = normalizeTedNotice({
        'publication-number': '831829-2026',
        'publication-date': '2026-12-01+01:00',
        'buyer-name': { deu: ['Gemeinde Steinmauern'] },
        'buyer-country': ['DEU'],
        'classification-cpv': ['71000000', '71000000'],
        'total-value': 125000,
    });
    assert.equal(ted.source, 'eu_ted');
    assert.equal(ted.region, 'EU-DEU');
    assert.deepEqual(ted.classifications, ['71000000']);
    assert.equal(ted.valueAmount, 125000);

    const uk = normalizeOcdsRelease({
        ocid: 'ocds-b5fd17-abc-123',
        date: '2026-12-30T15:00:00Z',
        tag: ['tender'],
        buyer: { name: 'NHS Trust' },
        tender: {
            title: 'Cloud Migration Software',
            status: 'active',
            value: { amount: 59640, currency: 'GBP' },
        },
    }, 'uk_contracts_finder');
    assert.equal(uk.source, 'uk_contracts_finder');
    assert.equal(uk.valueCurrency, 'GBP');
    assert.equal(matchesKeywords(uk, ['cloud']), true);
    assert.equal(matchesKeywords(uk, ['concrete']), false);
});

test('runPipeline charges $0 on empty results and enforces free-tier cap', async () => {
    const emptyFetch = async () => ({ ok: true, status: 200, json: async () => ({ notices: [], releases: [], results: [] }) });
    const emptyCharges = [];
    const emptySummary = await runPipeline({ keywords: ['software'] }, {
        fetchImpl: emptyFetch,
        onCharge: async (e, c) => { emptyCharges.push({ e, c }); return { eventChargeLimitReached: false }; },
    });
    assert.equal(emptySummary.totalReturned, 0);
    assert.equal(emptyCharges.length, 0);

    const manyFetch = async (url) => {
        if (String(url).includes('ted.europa.eu')) {
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    notices: Array.from({ length: 30 }, (_, i) => ({
                        'publication-number': `${i + 1}-2026`,
                        'buyer-country': ['DEU'],
                        'buyer-name': { eng: ['Buyer'] },
                    })),
                }),
            };
        }
        return { ok: true, status: 200, json: async () => ({ releases: [], results: [] }) };
    };
    const capSummary = await runPipeline({ sources: ['eu_ted'], maxResultsPerSource: 30 }, {
        fetchImpl: manyFetch,
        isPayingUser: false,
    });
    assert.equal(capSummary.totalFound, 30);
    assert.equal(capSummary.totalReturned, FREE_TIER_MAX_RECORDS);
});

test('runPipeline survives partial source failure', async () => {
    const mixedFetch = async (url) => {
        if (String(url).includes('ted.europa.eu')) {
            return { ok: false, status: 503, text: async () => 'Down' };
        }
        if (String(url).includes('usaspending.gov')) {
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    results: [{ 'Award ID': 'A-1', 'Award Amount': 1000, 'Awarding Agency': 'DoD', 'Start Date': '2026-12-01' }],
                }),
            };
        }
        return { ok: true, status: 200, json: async () => ({ releases: [] }) };
    };
    const charges = [];
    const summary = await runPipeline({ keywords: ['software'] }, {
        fetchImpl: mixedFetch,
        onCharge: async (e, c) => { charges.push({ e, c }); return { eventChargeLimitReached: false }; },
    });
    assert.ok(summary.sourceErrors.eu_ted);
    assert.equal(summary.totalReturned, 1);
    assert.equal(summary.results[0].recordType, 'award');
    assert.deepEqual(charges, [{ e: 'tender-record', c: 1 }]);
});

test('buildTedQuery preserves Unicode EU keywords and rejects symbol-only keywords', async () => {
    const q = buildTedQuery(['Stra\u00dfenbau', '\u00e9nergie', '\u03b5\u03bd\u03ad\u03c1\u03b3\u03b5\u03b9\u03b1', '\u0435\u043d\u0435\u0440\u0433\u0438\u044f'], 30);
    assert.match(q, /Stra\u00dfenbau/);
    assert.match(q, /\u00e9nergie/);
    assert.match(q, /\u03b5\u03bd\u03ad\u03c1\u03b3\u03b5\u03b9\u03b1/);
    assert.match(q, /\u0435\u043d\u0435\u0440\u0433\u0438\u044f/);

    const charges = [];
    const summary = await runPipeline({ keywords: ['!!!', '$$$'] }, {
        fetchImpl: async () => { throw new Error('Should not fetch for symbol-only keywords'); },
        onCharge: async (e, c) => { charges.push({ e, c }); return { eventChargeLimitReached: false }; },
    });
    assert.equal(summary.totalReturned, 0);
    assert.equal(charges.length, 0);
});

test('stages=tender skips usaspending and records skippedSources', async () => {
    const calledUrls = [];
    const fetchImpl = async (url) => {
        calledUrls.push(String(url));
        return { ok: true, status: 200, json: async () => ({ notices: [], releases: [], results: [] }) };
    };
    const summary = await runPipeline({ stages: 'tender', sources: ['eu_ted', 'usaspending'] }, { fetchImpl });
    assert.equal(calledUrls.some((u) => u.includes('usaspending.gov')), false);
    assert.ok(summary.skippedSources.usaspending);
    assert.deepEqual(summary.sourcesChecked, ['eu_ted']);
});

test('sanitizeKeyword preserves C++, C#, .NET, and AT&T', () => {
    const q = buildTedQuery(['C++', 'C#', '.NET', 'AT&T'], 30);
    assert.match(q, /FT ~ "C\+\+"/);
    assert.match(q, /FT ~ "C#"/);
    assert.match(q, /FT ~ "\.NET"/);
    assert.match(q, /FT ~ "AT&T"/);
});

test('runPipeline deduplicates cross-source UK notices and caps free tier round-robin', async () => {
    const fetchImpl = async (url) => {
        const u = String(url);
        if (u.includes('contractsfinder.service.gov.uk')) {
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    releases: [{
                        ocid: 'ocds-cf-1',
                        date: '2026-12-30T10:00:00Z',
                        buyer: { name: 'NHS Trust' },
                        tender: { title: 'Cloud Platform Upgrade', status: 'active', tenderPeriod: { endDate: '2027-01-31T00:00:00Z' } },
                    }],
                }),
            };
        }
        if (u.includes('find-tender.service.gov.uk')) {
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    releases: [{
                        ocid: 'ocds-fts-99',
                        date: '2026-12-30T10:00:00Z',
                        buyer: { name: 'nhs trust' },
                        tender: { title: 'Cloud Platform Upgrade', status: 'active', tenderPeriod: { endDate: '2027-01-31T09:00:00Z' } },
                    }],
                }),
            };
        }
        if (u.includes('ted.europa.eu')) {
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    notices: Array.from({ length: 20 }, (_, i) => ({
                        'publication-number': `EU-${i}`,
                        'buyer-country': ['DEU'],
                        'buyer-name': { eng: ['EU Buyer'] },
                    })),
                }),
            };
        }
        if (u.includes('usaspending.gov')) {
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    results: Array.from({ length: 10 }, (_, i) => ({
                        'Award ID': `US-${i}`,
                        'Award Amount': 1000,
                        'Awarding Agency': 'DoD',
                        'Start Date': '2026-12-01',
                    })),
                }),
            };
        }
        return { ok: true, status: 200, json: async () => ({}) };
    };
    const summary = await runPipeline({ maxResultsPerSource: 20 }, { fetchImpl, isPayingUser: false });
    assert.equal(summary.totalReturned, FREE_TIER_MAX_RECORDS);
    assert.equal((summary.bySource.uk_contracts_finder ?? 0) + (summary.bySource.uk_find_a_tender ?? 0), 1);
    assert.ok(summary.bySource.usaspending >= 5);
    assert.ok(summary.bySource.eu_ted >= 5);
});
