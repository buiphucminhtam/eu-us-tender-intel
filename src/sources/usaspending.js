import { dateOffsetIso, fetchJsonWithRetry, sanitizeKeyword } from '../http.js';

const AWARDS_URL = 'https://api.usaspending.gov/api/v2/search/spending_by_award/';

export async function searchUsaspending({ keywords = [], daysBack = 30, maxResults = 10, fetchImpl } = {}) {
    const { start, end } = dateOffsetIso(daysBack, false);
    const cleanKeywords = keywords.map(sanitizeKeyword).filter(Boolean);

    const filters = {
        award_type_codes: ['A', 'B', 'C', 'D'],
        time_period: [{ start_date: start, end_date: end }],
    };
    if (cleanKeywords.length) {
        filters.keywords = cleanKeywords;
    }

    const body = {
        fields: [
            'Award ID',
            'Recipient Name',
            'Award Amount',
            'Awarding Agency',
            'Start Date',
            'Description',
        ],
        filters,
        limit: Math.min(50, Math.max(1, maxResults)),
        page: 1,
        sort: 'Award Amount',
        order: 'desc',
    };

    const { status, data } = await fetchJsonWithRetry(AWARDS_URL, {
        method: 'POST',
        body,
        fetchImpl,
    });
    if (status !== 200 || !Array.isArray(data?.results)) return [];

    const fetchedAt = new Date().toISOString();
    return data.results.slice(0, maxResults).map((row) => {
        const awardId = String(row['Award ID'] ?? '').trim() || 'UNKNOWN';
        const genId = row.generated_internal_id ?? null;
        const amt = Number(row['Award Amount']);
        return {
            source: 'usaspending',
            region: 'US',
            noticeId: awardId,
            recordType: 'award',
            title: row.Description
                ? String(row.Description).slice(0, 180)
                : `Federal Contract Award (${row['Recipient Name'] ?? awardId})`,
            buyerName: row['Awarding Agency'] ?? null,
            status: 'awarded',
            valueAmount: Number.isFinite(amt) ? Math.round(amt * 100) / 100 : null,
            valueCurrency: 'USD',
            publishedDate: row['Start Date'] ?? null,
            deadlineDate: null,
            classifications: ['federal-contract'],
            url: genId
                ? `https://www.usaspending.gov/award/${encodeURIComponent(genId)}`
                : 'https://www.usaspending.gov/search',
            fetchedAt,
        };
    });
}
