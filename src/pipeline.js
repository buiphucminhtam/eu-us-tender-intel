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

    const keywords = Array.isArray(input.keywords) ? input.keywords.filter(Boolean) : [];
    const requestedSources = Array.isArray(input.sources) && input.sources.length
        ? input.sources.filter((s) => ALL_SOURCES.includes(s))
        : [...ALL_SOURCES];
    const daysBack = Math.min(365, Math.max(1, Number(input.daysBack ?? 30)));
    const maxResultsPerSource = Math.min(50, Math.max(1, Number(input.maxResultsPerSource ?? 10)));
    const stages = input.stages === 'tender' ? 'tender' : 'all';

    const sourceErrors = {};
    const collected = [];

    const tasks = requestedSources.map(async (sourceName) => {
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

    // Deduplicate by (source, noticeId)
    const seen = new Set();
    const deduped = [];
    for (const row of collected) {
        const key = `${row.source}:${row.noticeId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        deduped.push(row);
    }

    const totalFound = deduped.length;
    const cap = isPayingUser ? deduped.length : FREE_TIER_MAX_RECORDS;
    const finalRows = deduped.slice(0, cap);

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
        sourcesChecked: requestedSources,
        bySource,
        sourceErrors,
        totalFound,
        totalReturned: pushed.length,
        charges,
        stoppedEarly: stopEarly,
        results: pushed,
    };
}
