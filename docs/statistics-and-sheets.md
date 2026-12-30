# Google Sheets structure

The statistics module maintains exactly three visible tabs.

## Dashboard

Shows latest-edition KPIs and charts. The historical series used by the evolution chart is retained in hidden columns on the Dashboard sheet.

## Selected Stories

Preserves the selected-story history. Reprocessing the same edition replaces that edition's rows instead of duplicating them.

## Source Summary

Displays one row per article-publisher domain with six columns:

1. Information source.
2. Total unique candidates.
3. Unique candidates in the latest edition.
4. Total selected stories.
5. Selected stories in the latest edition.
6. Share of all selected stories.

The domain is taken from `Article publisher`, not the RSS feed URL. Total unique candidates is the sum of each edition's within-edition unique candidates; if an article appears again in a later edition, it is counted again. The share is the publisher's all-time selected-story count divided by the total selected stories across all publishers.

The prior per-edition source ledger is retained in hidden columns to preserve historical calculations. `Daily Summary` and `Feed Performance` are removed after their required dashboard history is migrated; the detailed per-feed performance table is no longer part of the visible workbook.
