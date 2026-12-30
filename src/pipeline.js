import { sanitizeKeyword } from './http.js';
import { searchEuTed } from './sources/eu_ted.js';
import { searchUkContractsFinder, searchUkFindATender } from './sources/uk_ocds.js';
import { searchUsaspending } from './sources/usaspending.js';

export const ALL_SOURCES = ['eu_ted', 'uk_contracts_finder', 'uk_find_a_tender', 'usaspending'];
export const FREE_TIER_MAX_RECORDS = 20;

export async function runPipeline(input = {}, deps = {}) {
    const {
        onResult = async () => {},
        onCharge = async () => ({ eventChargeLimitReached: false }),
        log = { info: () => {}, warning: () => {} },
        fetchImpl = globalThis.fetch,
        isPayingUser = true,
    } = deps;

    const rawKeywords = Array.isArray(input.keywords) ? input.keywords.filter((k) => String(k ?? '').trim().length > 0) : [];
    const keywords = rawKeywords.map(sanitizeKeyword).filter(Boolean);
    if (rawKeywords.length > 0 && keywords.length === 0) {
        log.warning('All provided keywords sanitized to empty. Returning zero notices without charges.');
        return {
            sourcesChecked: [],
            skippedSources: {},
            bySource: {},
            sourceErrors: {},
            totalFound: 0,
            totalReturned: 0,
            charges: { 'tender-record': 0 },
            stoppedEarly: false,
            results: [],
        };
    }

    const requestedSources = Array.isArray(input.sources) && input.sources.length
        ? input.sources.filter((s) => ALL_SOURCES.includes(s))
        : [...ALL_SOURCES];
    const daysBack = Math.min(365, Math.max(1, Number(input.daysBack ?? 30)));
    const maxResultsPerSource = Math.min(50, Math.max(1, Number(input.maxResultsPerSource ?? 10)));
    const stages = input.stages === 'tender' ? 'tender' : 'all';

    const sourceErrors = {};
    const skippedSources = {};
    const activeSources = [];
    for (const src of requestedSources) {
        if (stages === 'tender' && src === 'usaspending') {
            skippedSources.usaspending = 'Skipped when stages=tender (USAspending returns awarded contracts only).';
            continue;
        }
        activeSources.push(src);
    }
    const collected = [];

    const tasks = activeSources.map(async (sourceName) => {
        try {
            let rows = [];
            if (sourceName === 'eu_ted') {
                rows = await searchEuTed({ keywords, daysBack, maxResults: maxResultsPerSource, fetchImpl });
            } else if (sourceName === 'uk_contracts_finder') {
                rows = await searchUkContractsFinder({ keywords, maxResults: maxResultsPerSource, stages, fetchImpl });
            } else if (sourceName === 'uk_find_a_tender') {
                rows = await searchUkFindATender({ keywords, maxResults: maxResultsPerSource, stages, fetchImpl });
            } else if (sourceName === 'usaspending') {
                rows = await searchUsaspending({ keywords, daysBack, maxResults: maxResultsPerSource, fetchImpl });
            }
            collected.push(...rows);
        } catch (err) {
            sourceErrors[sourceName] = String(err?.message ?? err).slice(0, 200);
            log.warning(`Source ${sourceName} failed (continuing with remaining sources): ${sourceErrors[sourceName]}`);
        }
    });

    await Promise.all(tasks);

    // Deduplicate by (source, noticeId) and cross-source UK buyer+title+deadline
    const seen = new Set();
    const seenUk = new Set();
    const deduped = [];
    for (const row of collected) {
        const key = `${row.source}:${row.noticeId}`;
        if (seen.has(key)) continue;
        if (row.source === 'uk_contracts_finder' || row.source === 'uk_find_a_tender') {
            const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
            const b = norm(row.buyerName);
            const t = norm(row.title);
            if (b && t) {
                const ukKey = `GB|${b}|${t}|${norm(row.deadlineDate).slice(0, 10)}`;
                if (seenUk.has(ukKey)) continue;
                seenUk.add(ukKey);
            }
        }
        seen.add(key);
        deduped.push(row);
    }

    const totalFound = deduped.length;
    let finalRows = deduped;
    if (!isPayingUser && deduped.length > FREE_TIER_MAX_RECORDS) {
        const buckets = new Map();
        for (const row of deduped) {
            if (!buckets.has(row.source)) buckets.set(row.source, []);
            buckets.get(row.source).push(row);
        }
        const queues = [...buckets.values()];
        finalRows = [];
        let idx = 0;
        while (finalRows.length < FREE_TIER_MAX_RECORDS && queues.some((q) => idx < q.length)) {
            for (const q of queues) {
                if (idx < q.length && finalRows.length < FREE_TIER_MAX_RECORDS) {
                    finalRows.push(q[idx]);
                }
            }
            idx += 1;
        }
    }

    if (!isPayingUser && totalFound > FREE_TIER_MAX_RECORDS) {
        log.info(`Free-plan run capped at ${FREE_TIER_MAX_RECORDS} records (found ${totalFound}). Upgrade to a paid Apify plan for full volume.`);
    }

    const charges = { 'tender-record': 0 };
    let stopEarly = false;
    const pushed = [];

    for (const row of finalRows) {
        if (stopEarly) break;
        await onResult(row);
        pushed.push(row);
        const chargeRes = await onCharge('tender-record', 1);
        charges['tender-record'] += 1;
        if (chargeRes?.eventChargeLimitReached) {
            stopEarly = true;
            break;
        }
    }

    const bySource = {};
    for (const r of pushed) {
        bySource[r.source] = (bySource[r.source] ?? 0) + 1;
    }

    return {
        sourcesChecked: activeSources,
        skippedSources,
        bySource,
        sourceErrors,
        totalFound,
        totalReturned: pushed.length,
        charges,
        stoppedEarly: stopEarly,
        results: pushed,
    };
}
