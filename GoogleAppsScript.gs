/**
 * Google Sheets ← публичный JSON-файл, который обновляет GitHub Actions.
 * Замените USERNAME и REPOSITORY на имя пользователя и репозитория GitHub.
 */
const MOEX_JSON_URL =
  "https://raw.githubusercontent.com/USERNAME/REPOSITORY/main/data/moex.json";

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("MOEX")
    .addItem("Обновить котировки", "refreshMoexData")
    .addItem("Настроить автообновление", "setupMoexAutoRefresh")
    .addToUi();
}

function refreshMoexData() {
  if (MOEX_JSON_URL.includes("USERNAME/REPOSITORY")) {
    throw new Error("Сначала укажите USERNAME и REPOSITORY в MOEX_JSON_URL.");
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cache = ss.getSheetByName("_MOEX_CACHE");
  const settings = ss.getSheetByName("Настройки");

  if (!cache || !settings) {
    throw new Error("Не найден лист _MOEX_CACHE или Настройки.");
  }

  const lastRow = cache.getLastRow();
  if (lastRow < 2) throw new Error("На листе _MOEX_CACHE нет ISIN.");

  const isins = cache.getRange(2, 3, lastRow - 1, 1)
    .getDisplayValues()
    .map(row => String(row[0]).trim());

  const response = UrlFetchApp.fetch(MOEX_JSON_URL, {
    method: "get",
    muteHttpExceptions: true,
    headers: { "Accept": "application/json" }
  });

  if (response.getResponseCode() !== 200) {
    throw new Error("Не удалось получить JSON. HTTP " + response.getResponseCode());
  }

  const payload = JSON.parse(response.getContentText());
  if (!payload.bonds || !payload.updated_at_utc) {
    throw new Error("JSON не содержит ожидаемых полей bonds / updated_at_utc.");
  }

  const updatedAt = new Date(payload.updated_at_utc);
  const ageMinutes = (Date.now() - updatedAt.getTime()) / 60000;
  if (!isFinite(ageMinutes) || ageMinutes > 180) {
    throw new Error("Файл MOEX устарел: последнее обновление " +
      payload.updated_at_utc + ". Проверьте GitHub Actions.");
  }

  const rows = isins.map(isin => {
    const b = payload.bonds[isin];
    if (!b) return ["", "", "", "", "", "", ""];

    const coupon = numberOrBlank_(b.coupon_percent);
    const period = numberOrBlank_(b.coupon_period_days);
    const price = numberOrBlank_(b.previous_close_price_percent);
    const yieldValue = numberOrBlank_(b.effective_yield_percent);

    return [
      b.name || "",
      coupon === "" ? "" : coupon / 100,
      period,
      parseIsoDate_(b.next_coupon),
      parseIsoDate_(b.maturity_date),
      price === "" ? "" : price * 10,
      yieldValue === "" ? "" : yieldValue / 100
    ];
  });

  // D:J — название, купон (доля), период, следующий купон,
  // погашение, цена на номинал 1000, эффективная доходность (доля).
  cache.getRange(2, 4, rows.length, 7).clearContent();
  cache.getRange(2, 4, rows.length, 7).setValues(rows);
  cache.getRange(2, 7, rows.length, 2).setNumberFormat("dd.mm.yyyy");

  settings.getRange("B2").setValue(new Date());
  settings.getRange("B2").setNumberFormat("dd.mm.yyyy hh:mm:ss");
  settings.getRange("B3").setValue(
    "MOEX: найдено " + payload.found_count + " из " + payload.requested_count +
    "; файл обновлён " + payload.updated_at_utc
  );

  SpreadsheetApp.flush();
  ss.toast(
    "Обновлено: " + payload.found_count + " из " + payload.requested_count +
    " облигаций. Источник обновлён " + Math.round(ageMinutes) + " мин. назад.",
    "MOEX",
    8
  );
}

function setupMoexAutoRefresh() {
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(trigger => {
    if (trigger.getHandlerFunction() === "refreshMoexData") {
      ScriptApp.deleteTrigger(trigger);
    }
  });

  ScriptApp.newTrigger("refreshMoexData")
    .timeBased()
    .everyMinutes(30)
    .create();

  SpreadsheetApp.getUi().alert(
    "Автообновление Google Таблицы настроено каждые 30 минут."
  );
}

function numberOrBlank_(value) {
  if (value === null || value === undefined || value === "") return "";
  const n = Number(value);
  return Number.isFinite(n) ? n : "";
}

function parseIsoDate_(value) {
  if (!value) return "";
  const m = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "";
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}
