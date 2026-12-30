export const DEFAULT_USER_AGENT = 'GlobalTenderIntel/1.0 (https://apify.com/store)';

export function sanitizeKeyword(raw) {
    return String(raw ?? '')
        .replace(/[^\p{L}\p{M}\p{N}\s+#.&-]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function dateOffsetIso(daysBack = 30, compact = false) {
    const now = new Date();
    const start = new Date(now);
    start.setUTCDate(now.getUTCDate() - Math.max(1, Math.min(365, Number(daysBack) || 30)));
    const s = start.toISOString().slice(0, 10);
    const e = now.toISOString().slice(0, 10);
    if (compact) {
        return { start: s.replace(/-/g, ''), end: e.replace(/-/g, '') };
    }
    return { start: s, end: e };
}

export async function fetchJsonWithRetry(url, options = {}) {
    const {
        method = 'GET',
        body = undefined,
        headers = {},
        timeoutMs = 15000,
        retries = 2,
        fetchImpl = globalThis.fetch,
    } = options;

    const reqHeaders = {
        'User-Agent': DEFAULT_USER_AGENT,
        Accept: 'application/json',
        ...headers,
    };
    let reqBody;
    if (body !== undefined) {
        reqBody = JSON.stringify(body);
        if (!reqHeaders['Content-Type']) {
            reqHeaders['Content-Type'] = 'application/json';
        }
    }

    let lastError;
    for (let attempt = 0; attempt <= retries; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const resp = await fetchImpl(url, {
                method,
                headers: reqHeaders,
                body: reqBody,
                signal: controller.signal,
            });
            clearTimeout(timer);

            if (resp.status === 404) {
                return { status: 404, data: null };
            }

            if ((resp.status === 429 || resp.status >= 500) && attempt < retries) {
                await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
                continue;
            }

            if (!resp.ok) {
                const text = await resp.text().catch(() => '');
                throw new Error(`HTTP ${resp.status} for ${url}: ${text.slice(0, 160)}`);
            }

            const data = await resp.json();
            return { status: resp.status, data };
        } catch (err) {
            clearTimeout(timer);
            lastError = err;
            const retryable = err?.name === 'AbortError' || /fetch failed|ECONNRESET|ETIMEDOUT/i.test(String(err?.message));
            if (retryable && attempt < retries) {
                await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
                continue;
            }
            throw err;
        }
    }
    throw lastError ?? new Error(`Failed request for ${url}`);
}
