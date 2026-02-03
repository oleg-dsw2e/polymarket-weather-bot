import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';

const CONFIG = {
  gammaBaseUrl: 'https://gamma-api.polymarket.com',
  clobBaseUrl: 'https://clob.polymarket.com',
  minProfitPct: Number(process.env.MIN_PROFIT_PCT || 0.30), // 30% by default
  maxStake: Number(process.env.MAX_STAKE_USD || 5),
  scanIntervalMs: Number(process.env.SCAN_INTERVAL_MS || 60_000),
  maxMarkets: Number(process.env.MAX_MARKETS || 400),
  logDir: process.env.LOG_DIR || './logs',
};

function safeNumber(x) {
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`HTTP ${res.status} for ${url}: ${text}`);
  }
  return await res.json();
}

async function fetchActiveMarkets({ limit = 200, offset = 0 } = {}) {
  const url = new URL('/markets', CONFIG.gammaBaseUrl);
  url.searchParams.set('active', 'true');
  url.searchParams.set('closed', 'false');
  url.searchParams.set('enableOrderBook', 'true');
  url.searchParams.set('limit', String(limit));
  url.searchParams.set('offset', String(offset));
  const data = await fetchJson(url);
  return Array.isArray(data) ? data : [];
}

async function fetchOrderBook(tokenId) {
  const url = new URL('/book', CONFIG.clobBaseUrl);
  url.searchParams.set('token_id', tokenId);
  return await fetchJson(url);
}

function bestAsk(book) {
  const asks = Array.isArray(book?.asks) ? book.asks : [];
  let best = null;
  for (const lvl of asks) {
    const p = safeNumber(lvl.price);
    const s = safeNumber(lvl.size);
    if (p === null || s === null) continue;
    if (best === null || p < best.price) {
      best = { price: p, size: s };
    }
  }
  return best;
}

function shortId(id) {
  return typeof id === 'string' && id.length > 8 ? `${id.slice(0, 6)}…` : id;
}

async function scanOnce() {
  const started = Date.now();
  const markets = await fetchActiveMarkets({ limit: CONFIG.maxMarkets, offset: 0 });
  const opps = [];

  for (const m of markets) {
    const outcomes = Array.isArray(m.outcomes) ? m.outcomes : [];
    const clobTokenIds = Array.isArray(m.clobTokenIds)
      ? m.clobTokenIds
      : typeof m.clobTokenIds === 'string'
        ? JSON.parse(m.clobTokenIds)
        : [];

    if (outcomes.length < 2 || clobTokenIds.length < 2) continue;

    const tokenA = String(clobTokenIds[0]);
    const tokenB = String(clobTokenIds[1]);

    let bookA, bookB;
    try {
      [bookA, bookB] = await Promise.all([fetchOrderBook(tokenA), fetchOrderBook(tokenB)]);
    } catch (err) {
      console.error('book error', err.message);
      continue;
    }

    const askA = bestAsk(bookA);
    const askB = bestAsk(bookB);
    if (!askA || !askB) continue;

    const totalCost = askA.price + askB.price;
    const profitPct = 1 - totalCost; // ignoring fees; price in dollars/probability terms
    if (profitPct < CONFIG.minProfitPct) continue;

    const size = Math.min(CONFIG.maxStake / askA.price, CONFIG.maxStake / askB.price, askA.size, askB.size);
    if (size <= 0) continue;

    opps.push({
      market: m.slug || m.question || m.title || 'unknown',
      tokenA,
      tokenB,
      priceA: askA.price,
      priceB: askB.price,
      size,
      profitPct,
    });
  }

  opps.sort((a, b) => b.profitPct - a.profitPct);
  const elapsed = Date.now() - started;

  if (opps.length === 0) {
    console.log(`[${new Date().toISOString()}] No opps found. Scanned ${markets.length} markets in ${elapsed}ms`);
    return;
  }

  const top = opps.slice(0, 5);
  console.log(`[${new Date().toISOString()}] Found ${opps.length} opps (showing top ${top.length}) in ${elapsed}ms`);
  for (const o of top) {
    console.log(`- ${o.market}
  tokens: ${shortId(o.tokenA)} / ${shortId(o.tokenB)}
  prices: ${o.priceA.toFixed(4)} + ${o.priceB.toFixed(4)} = ${(o.priceA + o.priceB).toFixed(4)}
  estProfit: ${(o.profitPct * 100).toFixed(2)}%
  size: ${o.size.toFixed(2)} (usd cap ${CONFIG.maxStake})`);
  }

  try {
    fs.mkdirSync(CONFIG.logDir, { recursive: true });
    const logPath = path.join(CONFIG.logDir, `opps-${Date.now()}.json`);
    fs.writeFileSync(logPath, JSON.stringify({ ts: Date.now(), opps }, null, 2), 'utf8');
  } catch (err) {
    console.error('log write error', err.message);
  }
}

async function main() {
  console.log('Starting Polymarket arb dry-run');
  console.log(`Min profit: ${(CONFIG.minProfitPct * 100).toFixed(2)}% | Max stake: $${CONFIG.maxStake}`);
  while (true) {
    try {
      await scanOnce();
    } catch (err) {
      console.error('scan error', err.message);
    }
    await new Promise((r) => setTimeout(r, CONFIG.scanIntervalMs));
  }
}

main();
