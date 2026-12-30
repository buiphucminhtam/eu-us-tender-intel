import { Actor, log } from 'apify';
import { runPipeline } from './pipeline.js';

await Actor.init();

const input = (await Actor.getInput()) ?? {
    keywords: ['software', 'cloud'],
    sources: ['eu_ted', 'uk_contracts_finder', 'uk_find_a_tender', 'usaspending'],
    daysBack: 30,
    maxResultsPerSource: 10,
    stages: 'all',
};

const isPayingEnv = process.env.APIFY_USER_IS_PAYING;
const isPayingUser = isPayingEnv === undefined ? true : isPayingEnv !== '0';

const safeCharge = async (eventName, count) => {
    try {
        if (typeof Actor.charge === 'function') {
            return await Actor.charge({ eventName, count });
        }
    } catch (err) {
        log.warning(`Charge skipped locally for ${eventName}: ${err.message}`);
    }
    return { eventChargeLimitReached: false };
};

const summary = await runPipeline(input, {
    isPayingUser,
    log,
    onResult: async (row) => {
        await Actor.pushData(row);
    },
    onCharge: safeCharge,
});

await Actor.setValue('SUMMARY', {
    sourcesChecked: summary.sourcesChecked,
    bySource: summary.bySource,
    sourceErrors: summary.sourceErrors,
    totalFound: summary.totalFound,
    totalReturned: summary.totalReturned,
    charges: summary.charges,
    stoppedEarly: summary.stoppedEarly,
    completedAt: new Date().toISOString(),
});

log.info(`Completed: returned=${summary.totalReturned}, bySource=${JSON.stringify(summary.bySource)}, errors=${JSON.stringify(summary.sourceErrors)}`);

await Actor.exit();
