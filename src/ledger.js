import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

/**
 * Tiny persistent daily-spend ledger (JSON file). Only settled payments are
 * recorded, so a rejected or failed call never consumes budget.
 */
export class DailyLedger {
  constructor(filePath) {
    this.filePath = filePath;
  }

  #load() {
    try {
      return JSON.parse(readFileSync(this.filePath, "utf8"));
    } catch {
      return { days: {} };
    }
  }

  static todayKey(date = new Date()) {
    return date.toISOString().slice(0, 10); // UTC day
  }

  spentTodayBaseUnits(date = new Date()) {
    const day = this.#load().days[DailyLedger.todayKey(date)];
    return BigInt(day?.spentBaseUnits ?? "0");
  }

  record({ amountBaseUnits, txHash, recipient, date = new Date() }) {
    const data = this.#load();
    const key = DailyLedger.todayKey(date);
    const day = data.days[key] ?? { spentBaseUnits: "0", payments: [] };
    day.spentBaseUnits = (BigInt(day.spentBaseUnits) + BigInt(amountBaseUnits)).toString();
    day.payments.push({
      at: date.toISOString(),
      amountBaseUnits: BigInt(amountBaseUnits).toString(),
      txHash,
      recipient,
    });
    data.days[key] = day;
    mkdirSync(dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, JSON.stringify(data, null, 2));
    return BigInt(day.spentBaseUnits);
  }
}
