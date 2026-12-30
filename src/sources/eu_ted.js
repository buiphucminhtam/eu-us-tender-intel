import { dateOffsetIso, fetchJsonWithRetry, sanitizeKeyword } from '../http.js';

const TED_SEARCH_URL = 'https://api.ted.europa.eu/v3/notices/search';

export function pickLangText(value) {
    if (value == null) return null;
    if (typeof value === 'string') return value.trim() || null;
    if (Array.isArray(value)) {
        for (const item of value) {
            const picked = pickLangText(item);
            if (picked) return picked;
        }
        return null;
    }
    if (typeof value === 'object') {
        const preferredKeys = ['eng', 'ENG', 'en', 'EN', 'mul', 'MUL'];
        for (const k of preferredKeys) {
            if (value[k] !== undefined) {
                const picked = pickLangText(value[k]);
                if (picked) return picked;
            }
        }
        for (const k of Object.keys(value)) {
            const picked = pickLangText(value[k]);
            if (picked) return picked;
        }
    }
    return null;
}

function parseValueAmount(raw) {
    if (raw == null) return null;
    if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw * 100) / 100;
    if (Array.isArray(raw)) {
        for (const el of raw) {
            const n = parseValueAmount(el);
            if (n !== null) return n;
        }
        return null;
    }
    if (typeof raw === 'object') {
        if ('amount' in raw) return parseValueAmount(raw.amount);
        return parseValueAmount(Object.values(raw)[0]);
    }
    const cleaned = String(raw).replace(/[^0-9.-]/g, '');
    if (!cleaned) return null;
    const num = Number(cleaned);
    return Number.isFinite(num) ? Math.round(num * 100) / 100 : null;
}

function pickFirstString(val) {
    if (val == null) return null;
    if (typeof val === 'string') return val.trim() || null;
    if (Array.isArray(val)) return val.map(pickFirstString).find(Boolean) ?? null;
    return String(val);
}

export function buildTedQuery(keywords = [], daysBack = 30) {
    const { start } = dateOffsetIso(daysBack, true);
    const clean = keywords.map(sanitizeKeyword).filter(Boolean);
    const dateClause = `publication-date >= ${start}`;
    if (!clean.length) return dateClause;
    const kwClause = clean.map((k) => `FT ~ "${k.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(' OR ');
    return clean.length > 1 ? `(${kwClause}) AND ${dateClause}` : `${kwClause} AND ${dateClause}`;
}

export function normalizeTedNotice(notice, fetchedAt = new Date().toISOString()) {
    const pubNum = String(notice?.['publication-number'] ?? '').trim();
    if (!pubNum) return null;
    const country = pickFirstString(notice['buyer-country']) ?? 'EU';
    const cpvs = Array.isArray(notice['classification-cpv'])
        ? [...new Set(notice['classification-cpv'].map(String))]
        : [];
    const link = notice?.links?.html?.ENG
        ?? notice?.links?.pdf?.ENG
        ?? notice?.links?.xml?.MUL
        ?? `https://ted.europa.eu/en/notice/-/detail/${encodeURIComponent(pubNum)}`;

    return {
        source: 'eu_ted',
        region: `EU-${country}`,
        noticeId: pubNum,
        recordType: 'tender',
        title: pickLangText(notice['notice-title']) ?? `EU TED Notice ${pubNum}`,
        buyerName: pickLangText(notice['buyer-name']),
        status: 'published',
        valueAmount: parseValueAmount(notice['total-value']),
        valueCurrency: parseValueAmount(notice['total-value']) !== null ? 'EUR' : null,
        publishedDate: pickFirstString(notice['publication-date']),
        deadlineDate: pickFirstString(notice['deadline-receipt-request']),
        classifications: cpvs.slice(0, 6),
        url: link,
        fetchedAt,
    };
}

export async function searchEuTed({ keywords = [], daysBack = 30, maxResults = 10, fetchImpl } = {}) {
    const body = {
        query: buildTedQuery(keywords, daysBack),
        fields: [
            'publication-number',
            'publication-date',
            'notice-title',
            'buyer-name',
            'buyer-country',
            'deadline-receipt-request',
            'classification-cpv',
            'total-value',
        ],
        limit: Math.min(50, Math.max(1, maxResults)),
        page: 1,
    };

    const { status, data } = await fetchJsonWithRetry(TED_SEARCH_URL, {
        method: 'POST',
        body,
        fetchImpl,
    });
    if (status !== 200 || !Array.isArray(data?.notices)) {
        return [];
    }
    const fetchedAt = new Date().toISOString();
    return data.notices.map((n) => normalizeTedNotice(n, fetchedAt)).filter(Boolean).slice(0, maxResults);
}
