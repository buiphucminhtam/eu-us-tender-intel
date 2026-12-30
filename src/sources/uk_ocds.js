import { fetchJsonWithRetry, sanitizeKeyword } from '../http.js';

const CF_URL = 'https://www.contractsfinder.service.gov.uk/Published/Notices/OCDS/Search';
const FTS_URL = 'https://www.find-tender.service.gov.uk/api/1.0/ocdsReleasePackages';

export function matchesKeywords(record, keywords = []) {
    const clean = keywords.map((k) => sanitizeKeyword(k).toLowerCase()).filter(Boolean);
    if (!clean.length) return true;
    const haystack = [
        record.title ?? '',
        record.description ?? '',
        record.buyerName ?? '',
    ].join(' ').toLowerCase();
    return clean.some((kw) => haystack.includes(kw));
}

export function normalizeOcdsRelease(release, source, fetchedAt = new Date().toISOString()) {
    const ocid = String(release?.ocid ?? '').trim();
    if (!ocid) return null;
    const tender = release?.tender ?? {};
    const val = tender?.value ?? release?.awards?.[0]?.value ?? null;
    const tags = Array.isArray(release?.tag) ? release.tag : [];
    const status = tender?.status ?? tags[0] ?? null;
    const lowerStatus = String(status ?? '').toLowerCase();
    const recordType = (tags.includes('award') || tags.includes('contract') || lowerStatus === 'complete' || lowerStatus === 'awarded')
        ? 'award'
        : 'tender';

    const classifications = [];
    if (tender?.classification?.id) classifications.push(String(tender.classification.id));
    if (Array.isArray(tender?.additionalClassifications)) {
        for (const c of tender.additionalClassifications) {
            if (c?.id && !classifications.includes(String(c.id))) {
                classifications.push(String(c.id));
            }
        }
    }

    let url = `https://www.find-tender.service.gov.uk/Notice/${encodeURIComponent(ocid)}`;
    if (source === 'uk_contracts_finder') {
        const noticeGuid = ocid.replace(/^ocds-[^-]+-/, '');
        url = `https://www.contractsfinder.service.gov.uk/Notice/${encodeURIComponent(noticeGuid)}`;
    }

    return {
        source,
        region: 'GB',
        noticeId: ocid,
        recordType,
        title: tender?.title ?? null,
        description: tender?.description ? String(tender.description).slice(0, 400) : null,
        buyerName: release?.buyer?.name ?? null,
        status,
        valueAmount: typeof val?.amount === 'number' ? Math.round(val.amount * 100) / 100 : null,
        valueCurrency: val?.currency ?? null,
        publishedDate: release?.date ?? null,
        deadlineDate: tender?.tenderPeriod?.endDate ?? null,
        classifications: classifications.slice(0, 6),
        url,
        fetchedAt,
    };
}

export async function searchUkContractsFinder({ keywords = [], maxResults = 10, stages = 'all', fetchImpl } = {}) {
    const fetchSize = Math.min(100, Math.max(25, maxResults * 4));
    const params = new URLSearchParams({ size: String(fetchSize) });
    if (stages === 'tender') params.set('stages', 'tender');
    if (keywords.length === 1) {
        const kw = sanitizeKeyword(keywords[0]);
        if (kw) params.set('keyword', kw);
    }

    const { status, data } = await fetchJsonWithRetry(`${CF_URL}?${params.toString()}`, { fetchImpl });
    if (status !== 200 || !Array.isArray(data?.releases)) return [];
    const fetchedAt = new Date().toISOString();
    return data.releases
        .map((r) => normalizeOcdsRelease(r, 'uk_contracts_finder', fetchedAt))
        .filter(Boolean)
        .filter((r) => matchesKeywords(r, keywords))
        .slice(0, maxResults)
        .map(({ description, ...rest }) => rest);
}

export async function searchUkFindATender({ keywords = [], maxResults = 10, stages = 'all', fetchImpl } = {}) {
    const fetchSize = Math.min(100, Math.max(30, maxResults * 5));
    const params = new URLSearchParams({ limit: String(fetchSize) });
    if (stages === 'tender') params.set('stages', 'tender');

    const { status, data } = await fetchJsonWithRetry(`${FTS_URL}?${params.toString()}`, { fetchImpl });
    if (status !== 200 || !Array.isArray(data?.releases)) return [];
    const fetchedAt = new Date().toISOString();
    return data.releases
        .map((r) => normalizeOcdsRelease(r, 'uk_find_a_tender', fetchedAt))
        .filter(Boolean)
        .filter((r) => matchesKeywords(r, keywords))
        .slice(0, maxResults)
        .map(({ description, ...rest }) => rest);
}
