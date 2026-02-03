# Polymarket arb dry-run bot

Dry-run scanner for Polymarket CLOB: checks active markets, looks at best asks for outcome 0/1, and reports arbitrage if sum of asks < 1 with profit threshold.

## Run

```bash
npm install
cp .env.example .env   # edit if needed
npm start
```

## Config (`.env`)
- `MIN_PROFIT_PCT` — minimum profit (1 - (askA+askB)), default `0.30` (30%)
- `MAX_STAKE_USD` — cap per leg, default `5`
- `SCAN_INTERVAL_MS` — scan interval ms, default `60000`
- `MAX_MARKETS` — number of markets to scan, default `400`
- `LOG_DIR` — where to dump found opportunities

## Notes
- Dry-run only: no orders are sent.
- Uses `gamma-api.polymarket.com/markets` to list active markets and `clob.polymarket.com/book` for best asks.
- Very high `MIN_PROFIT_PCT` (30%) means few/no opps; lower if you want more hits.
