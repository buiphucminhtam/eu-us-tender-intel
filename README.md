# EU, UK & US Public Tenders & Federal Contracts (EU TED + UK OCDS + US USAspending)

Search live public procurement notices and federal contract awards across the **European Union**, **United Kingdom**, and **United States** in **one normalized API or MCP call**.

Zero headless browser overhead. Zero proxy fees. No tender-record fee on empty searches or source errors (Apify's `$0.00005` actor-start fee applies per run).

## Official Public Sources Consolidated

1. **EU TED v3 (`api.ted.europa.eu`)** — Official Tenders Electronic Daily across EU member states (publication numbers, multilingual titles & buyers normalized to English where available, CPV codes, deadlines, official notice links).
2. **UK Contracts Finder (`contractsfinder.service.gov.uk`)** — OCDS 1.1 public sector tenders & awards (GBP values, buyer names, tender statuses, deadlines).
3. **UK Find a Tender Service (`find-tender.service.gov.uk`)** — High-value UK public procurement OCDS 1.1 release packages.
4. **US Federal Contracts (`api.usaspending.gov`)** — Federal contract awards ranked by amount (award IDs, awarding agencies, contract values, award dates, direct USAspending links). Automatically skipped when `stages="tender"` because USAspending returns awarded contracts only.

## Transparent Pay-Per-Event Pricing

| Event | Price (USD) | When Charged |
| :--- | :--- | :--- |
| `apify-actor-start` | `$0.00005` | Once per run start |
| `tender-record` (Primary) | `$0.005` | Per normalized tender or contract record written to the dataset (no record fee on empty searches or source errors) |

## Copy-Paste Input Example

```json
{
  "keywords": ["software", "cloud"],
  "sources": ["eu_ted", "uk_contracts_finder", "uk_find_a_tender", "usaspending"],
  "daysBack": 30,
  "maxResultsPerSource": 10,
  "stages": "all"
}
```

## Sample Output Record

```json
{
  "source": "uk_contracts_finder",
  "region": "GB",
  "noticeId": "ocds-b5fd17-09a580df-ba6f-4191-8ae2-33bc295c68d1",
  "title": "DDaT26622 - GPU Cluster",
  "buyerName": "UK SHARED BUSINESS SERVICES LIMITED",
  "status": "complete",
  "valueAmount": 2101815.95,
  "valueCurrency": "GBP",
  "publishedDate": "2026-12-30T11:52:50Z",
  "deadlineDate": "2026-12-21T00:00:00Z",
  "classifications": ["44316400", "72261000"],
  "url": "https://www.contractsfinder.service.gov.uk/Notice/09a580df-ba6f-4191-8ae2-33bc295c68d1",
  "fetchedAt": "2026-12-30T15:35:49.681Z"
}
```

## AI Agent & MCP Usage

Runs with **Limited permissions** and `128–512 MB` memory footprint, returning deduplicated records with exact official source URLs and ISO `fetchedAt` timestamps ready for Claude, ChatGPT, n8n, Make, or the Apify MCP Server.

## Free-Plan Handling

Users on Apify's Free plan can retrieve up to **20 records per run** cleanly without errors.

## Disclaimer

This tool aggregates official public procurement APIs for research, sales intelligence, and workflow monitoring. Always verify deadlines and eligibility directly on the linked official tender portal before submitting bids.

## Apify MCP Server Config

```json
{
  "mcpServers": {
    "apify": {
      "url": "https://mcp.apify.com/?actors=straightforward_quicklime_xfp/eu-us-tender-intel",
      "headers": {
        "Authorization": "Bearer YOUR_APIFY_TOKEN"
      }
    }
  }
}
```

## Related B2B Compliance & Intelligence Actors

| Actor | Best For | Primary Price |
| :--- | :--- | :--- |
| [B2B Entity & Counterparty Intelligence](https://apify.com/straightforward_quicklime_xfp/b2b-entity-intel) | GLEIF LEI + SEC EDGAR + USAspending + OpenFDA KYB dossier | `$0.025` / entity |
| [Global Sanctions Screener](https://apify.com/straightforward_quicklime_xfp/global-sanctions-screener) | OFAC SDN, Non-SDN, UN & UK FCDO watchlist screening | `$0.015` / check |
| [US Bank Risk & Failure Intelligence](https://apify.com/straightforward_quicklime_xfp/us-bank-risk-intel) | FDIC BankFind financials, failures, GLEIF & SEC holding-co checks | `$0.02` / bank |
| [EU, UK & US Public Tenders & Federal Contracts](https://apify.com/straightforward_quicklime_xfp/eu-us-tender-intel) | EU TED v3, UK OCDS 1.1 & US federal procurement search | `$0.005` / record |
| [SEC Form D Fundraising & Form 4 Insider Leads](https://apify.com/straightforward_quicklime_xfp/sec-form-d-leads) | Live private-placement fundraising & insider transaction leads | `$0.01` / lead |
