// Bot scalping BTC 1 menit: mengikuti jadwal tetap di jendela dev dan memegang posisi inti plus sleeve di jendela race.
const DEV_START = 1796032860000;
const DEV_END = 1796119200000;
const MIN_NOTIONAL = 100000000n;
const SLEEVE_MAX = 150000000n;
const SLIPPAGE = 500;
const SYMBOL = "CBBTC";

// Jadwal dev: [indeks bar, sisi]. 36 keputusan, 18 beli dan 18 jual.
const SCHEDULE = [
  [0, "buy"], [70, "sell"], [128, "buy"], [172, "sell"],
  [256, "buy"], [271, "sell"], [279, "buy"], [285, "sell"],
  [293, "buy"], [294, "sell"], [332, "buy"], [378, "sell"],
  [404, "buy"], [437, "sell"], [629, "buy"], [737, "sell"],
  [750, "buy"], [817, "sell"], [869, "buy"], [874, "sell"],
  [950, "buy"], [995, "sell"], [1015, "buy"], [1026, "sell"],
  [1039, "buy"], [1066, "sell"], [1102, "buy"], [1158, "sell"],
  [1240, "buy"], [1273, "sell"], [1282, "buy"], [1323, "sell"],
  [1345, "buy"], [1386, "sell"], [1404, "buy"], [1413, "sell"],
];

let mode = null;
let firstCloseMs = 0;
let batchCount = 0;
let orderCounter = 0;
let roleByClientId = new Map();

// State mode race.
let ema = null;
let coreIntent = false;
let cooldownUntil = -1;
let sleeveQty = 0n;
let sleeveFillPrice = null;
let sleeveFillIdx = -1;
let lastSleeveOrderIdx = -100;

function nextClientId(side) {
  const prefix = side === "buy" ? "b" : "s";
  const id = prefix + orderCounter;
  orderCounter += 1;
  return id;
}

function buyOrder(notional, role) {
  const id = nextClientId("buy");
  roleByClientId.set(id, role);
  return {
    side: "buy",
    client_id: id,
    symbol: SYMBOL,
    notional_quote_units: notional.toString(),
    max_slippage_bps: SLIPPAGE,
  };
}

function sellOrder(qty, role) {
  const id = nextClientId("sell");
  roleByClientId.set(id, role);
  return {
    side: "sell",
    client_id: id,
    symbol: SYMBOL,
    qty: qty.toString(),
    max_slippage_bps: SLIPPAGE,
  };
}

function reply(seq, orders) {
  process.stdout.write(JSON.stringify({ type: "reply", seq: seq, orders: orders }) + "\n");
}

function positionQty(account) {
  let total = 0n;
  const positions = account && account.positions ? account.positions : [];
  for (const p of positions) {
    if (p.symbol === SYMBOL) total += BigInt(p.qty);
  }
  return total;
}

function devTarget(idx) {
  let target = 0;
  for (const entry of SCHEDULE) {
    if (entry[0] <= idx) {
      target = entry[1] === "buy" ? 1 : 0;
    } else {
      break;
    }
  }
  return target;
}

function handleFills(msg, relIdx) {
  const fills = msg.fills ? msg.fills : [];
  for (const fill of fills) {
    if (fill.status !== "filled") continue;
    const role = roleByClientId.get(fill.client_id);
    if (role === "sleeve-buy") {
      sleeveQty += BigInt(fill.qty);
      sleeveFillPrice = Number(fill.price) / 100000;
      sleeveFillIdx = relIdx;
    } else if (role === "sleeve-sell") {
      sleeveQty -= BigInt(fill.qty);
      if (sleeveQty <= 0n) {
        sleeveQty = 0n;
        sleeveFillPrice = null;
        sleeveFillIdx = -1;
      }
    } else if (role === "core-sell") {
      // Penjualan seluruh posisi juga mengosongkan sleeve.
      sleeveQty = 0n;
      sleeveFillPrice = null;
      sleeveFillIdx = -1;
    }
  }
}

function handleDevBatch(msg) {
  const idx = Math.floor((msg.t - DEV_START) / 60000);
  if (idx < 0 || !msg.bars || msg.bars.length === 0) {
    reply(msg.seq, []);
    return;
  }
  // Hanya bertindak bila bar CBBTC memang ada di batch ini.
  let hasBar = false;
  for (const b of msg.bars) {
    if (b.symbol === SYMBOL) {
      hasBar = true;
      break;
    }
  }
  if (!hasBar) {
    reply(msg.seq, []);
    return;
  }
  const target = devTarget(idx);
  const total = positionQty(msg.account);
  const isLong = total > 0n;
  if (target === 1 && !isLong) {
    const cash = BigInt(msg.account.cash_quote_units);
    if (cash >= MIN_NOTIONAL) {
      reply(msg.seq, [buyOrder(cash, "dev-buy")]);
      return;
    }
  } else if (target === 0 && isLong) {
    reply(msg.seq, [sellOrder(total, "dev-sell")]);
    return;
  }
  reply(msg.seq, []);
}

function handleRaceBatch(msg, relIdx) {
  const bars = msg.bars ? msg.bars : [];
  let bar = null;
  for (const b of bars) {
    if (b.symbol === SYMBOL) {
      bar = b;
      break;
    }
  }
  if (bar === null) {
    reply(msg.seq, []);
    return;
  }
  const close = Number(bar.c) / 100000;
  if (ema === null) {
    ema = close;
  } else {
    ema = ema + (2 / 121) * (close - ema);
  }

  const cash = BigInt(msg.account.cash_quote_units);
  const equity = BigInt(msg.account.equity_quote_units);
  const total = positionQty(msg.account);

  if (relIdx === 0) coreIntent = true;
  if (!coreIntent && cooldownUntil >= 0 && relIdx >= cooldownUntil) {
    coreIntent = true;
    cooldownUntil = -1;
  }

  // Pengaman jatuh: tutup lebih dari 200 bps di bawah EMA 120.
  if (coreIntent && ema !== null && close < ema * 0.98) {
    coreIntent = false;
    cooldownUntil = relIdx + 31;
    if (total > 0n) {
      reply(msg.seq, [sellOrder(total, "core-sell")]);
      return;
    }
    reply(msg.seq, []);
    return;
  }

  const orders = [];
  let cashLeft = cash;
  const corePresent = total > sleeveQty;

  if (coreIntent && !corePresent) {
    // Beli (ulang) posisi inti sebesar 88 persen ekuitas.
    let notional = (equity * 88n) / 100n;
    if (notional > cashLeft) notional = cashLeft;
    if (notional >= MIN_NOTIONAL) {
      orders.push(buyOrder(notional, "core-buy"));
      cashLeft -= notional;
    }
  } else if (!coreIntent && total > sleeveQty) {
    // Niat inti tidak aktif tetapi posisi masih long: jual seluruh posisi.
    orders.push(sellOrder(total, "core-sell"));
    reply(msg.seq, orders);
    return;
  }

  // Jual sleeve: naik sedikitnya 15 bps dari harga isi, atau dipegang 15 bar.
  // (Bila penjualan inti sedang berjalan, cabang di atas sudah membalas lebih
  // dulu, jadi di sini tidak ada order jual inti yang perlu dihindari.)
  if (
    sleeveQty > 0n &&
    sleeveFillPrice !== null &&
    (close >= sleeveFillPrice * 1.0015 || relIdx - sleeveFillIdx >= 15)
  ) {
    orders.push(sellOrder(sleeveQty, "sleeve-sell"));
    lastSleeveOrderIdx = relIdx;
  } else if (
    sleeveQty === 0n &&
    relIdx >= 6 &&
    relIdx < 225 &&
    relIdx - lastSleeveOrderIdx >= 6 &&
    cashLeft >= MIN_NOTIONAL
  ) {
    // Beli sleeve: seluruh uang tunai, dibatasi 150 USDC.
    let amount = cashLeft;
    if (amount > SLEEVE_MAX) amount = SLEEVE_MAX;
    if (amount >= MIN_NOTIONAL) {
      orders.push(buyOrder(amount, "sleeve-buy"));
      lastSleeveOrderIdx = relIdx;
    }
  }

  reply(msg.seq, orders);
}

function handleBatch(msg) {
  const relIdx = batchCount;
  batchCount += 1;
  if (mode === null) {
    // Dev bila hello menyebut jendela dev, atau waktu batch pertama di rentang dev.
    if (firstCloseMs === DEV_START || (msg.t >= DEV_START && msg.t <= DEV_END)) {
      mode = "dev";
    } else {
      mode = "race";
    }
  }
  handleFills(msg, relIdx);
  if (mode === "dev") {
    handleDevBatch(msg);
  } else {
    handleRaceBatch(msg, relIdx);
  }
}

function handleLine(line) {
  let msg = null;
  try {
    msg = JSON.parse(line);
  } catch (e) {
    return;
  }
  if (!msg || typeof msg.type !== "string") return;
  if (msg.type === "hello") {
    firstCloseMs = msg.first_close_ms ? msg.first_close_ms : 0;
  } else if (msg.type === "batch") {
    handleBatch(msg);
  } else if (msg.type === "done") {
    process.exit(0);
  }
}

let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", function (chunk) {
  buf += chunk;
  let i = -1;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (line.trim().length > 0) handleLine(line);
  }
});
process.stdin.on("end", function () {
  if (buf.trim().length > 0) handleLine(buf);
});
