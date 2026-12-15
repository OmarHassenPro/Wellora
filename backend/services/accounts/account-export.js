import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { publicAccount } from "../../routes/auth.js";
import { HttpError, parse } from "../../utils/http.js";
import { canExportSpreadsheets } from "./subscriptions.js";
import {
  AiUsage,
  CoachThread,
  Journal,
  PhotoFile,
  Report,
  Session,
} from "../../../database/models.js";

const formats = z.enum(["json", "csv", "xlsx"]);
const withoutInternalFields = "-_id -owner -__v";
const mimeTypes = {
  json: "application/json",
  csv: "text/csv",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

async function snapshot(user) {
  const query = { owner: user._id };
  const [journal, coach, reports, photos, activity, sessions] =
    await Promise.all([
      Journal.findOne(query).select(withoutInternalFields).lean(),
      CoachThread.findOne(query).select(withoutInternalFields).lean(),
      Report.find(query).select(withoutInternalFields).lean(),
      PhotoFile.find(query)
        .select("id kind bytes width height createdAt -_id")
        .lean(),
      AiUsage.find(query).select("date count -_id").lean(),
      Session.find(query).select("createdAt expires -_id").lean(),
    ]);
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    account: {
      ...publicAccount(user),
      adultConfirmedAt: user.adultConfirmedAt,
      subscription: user.subscription?.toObject() ?? null,
      spreadsheetPurchase: user.exportPurchase?.toObject() ?? null,
    },
    journal,
    coach,
    reports,
    photos,
    aiUsage: activity,
    sessions,
  };
}

async function* withPhotoFiles(records, owner) {
  yield JSON.stringify(records).slice(0, -1) + ',"photoFiles":[';
  // Stream one photo at a time to limit export memory use.
  const cursor = PhotoFile.find({
    owner,
    id: { $in: records.photos.map(({ id }) => id) },
  })
    .select("id +content")
    .cursor({ batchSize: 1 });
  let separator = "";
  try {
    for await (const { id, content } of cursor) {
      if (!content?.length) continue;
      yield separator +
        JSON.stringify({
          id,
          fileName: `${id}.webp`,
          contentType: "image/webp",
          encoding: "base64",
          data: content.toString("base64"),
        });
      separator = ",";
    }
  } finally {
    await cursor.close();
  }
  yield "]}\n";
}

function* fields(value, path = "") {
  if (value === undefined) return;
  if (value instanceof Date) {
    yield [path, value.toISOString()];
    return;
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value);
    if (!entries.length) yield [path, JSON.stringify(value)];
    for (const [key, child] of entries) {
      // Escape path separators so nested keys remain unambiguous.
      const escaped = key.replaceAll("~", "~0").replaceAll("/", "~1");
      yield* fields(child, `${path}/${escaped}`);
    }
    return;
  }
  yield [path, value === null ? "null" : value];
}

const headers = ["Field", "Value"];
function csvCell(value) {
  const raw = String(value);
  const text =
    typeof value === "string" && /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(raw)
      ? "'" + raw
      : raw;
  return '"' + text.replaceAll('"', '""') + '"';
}
function* csvLines(records) {
  yield "\uFEFF" + headers.join(",") + "\r\n";
  for (const row of fields(records)) yield row.map(csvCell).join(",") + "\r\n";
}

export async function exportAccount(req, res) {
  const format = parse(formats, req.query.format ?? "json");
  if (format !== "json" && !canExportSpreadsheets(req.user))
    throw new HttpError(
      402,
      "Spreadsheet exports are included with Pro or a one-time purchase.",
    );
  const records = await snapshot(req.user);
  res.attachment(`Wellora-my-data.${format}`);
  res.set("Cache-Control", "private, no-store").type(mimeTypes[format]);
  if (format === "json")
    return pipeline(Readable.from(withPhotoFiles(records, req.user._id)), res);
  if (format === "csv") return pipeline(Readable.from(csvLines(records)), res);

  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: res });
  for (const [section, data] of Object.entries(records)) {
    const sheet = book.addWorksheet(section);
    sheet.columns = [{ width: 48 }, { width: 72 }];
    sheet.addRow(headers).commit();
    for (const row of fields(data)) sheet.addRow(row).commit();
    sheet.commit();
  }
  await book.commit();
}
