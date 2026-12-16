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

// Restrict output to formats supported by the serializers.
const formats = z.enum(["json", "csv", "xlsx"]);
// Exclude internal ownership and document metadata from member-facing queries.
const withoutInternalFields = "-_id -owner -__v";
const mimeTypes = {
  json: "application/json",
  csv: "text/csv",
  // Use the workbook MIME type for spreadsheet downloads.
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

// Gather the member's records once before choosing a download format.
async function snapshot(user) {
  const query = { owner: user._id };
  const [journal, coach, reports, photos, activity, sessions] =
    // Load independent parts of the account snapshot concurrently.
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
  // Version the export structure independently of member data.
  return {
    // Version the export format independently from the member's journal revision.
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    account: {
      ...publicAccount(user),
      adultConfirmedAt: user.adultConfirmedAt,
      // Convert nested Mongoose data into a plain export object.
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
  // Remove the closing brace to append a streamed array.
  yield JSON.stringify(records).slice(0, -1) + ',"photoFiles":[';
  // Stream one photo at a time to limit export memory use.
  const cursor = PhotoFile.find({
    owner,
    // Limit the cursor to photos listed in this snapshot.
    id: { $in: records.photos.map(({ id }) => id) },
  })
    .select("id +content")
    .cursor({ batchSize: 1 });
  let separator = "";
  try {
    for await (const { id, content } of cursor) {
      // Skip missing files without dropping the remaining export.
      if (!content?.length) continue;
      yield separator +
        JSON.stringify({
          id,
          fileName: `${id}.webp`,
          contentType: "image/webp",
          encoding: "base64",
          // Encode binary photos so they fit in JSON strings.
          data: content.toString("base64"),
        });
      // Add commas only between files actually written.
      separator = ",";
    }
  } finally {
    // Close the database cursor even if the download stops early.
    await cursor.close();
  }
  yield "]}\n";
}

function* fields(value, path = "") {
  if (value === undefined) return;
  // Handle dates before recursively expanding objects.
  if (value instanceof Date) {
    yield [path, value.toISOString()];
    return;
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value);
    // Preserve empty containers when flattening nested records.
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

// Flatten nested records into field paths for a two-column sheet.
const headers = ["Field", "Value"];
// Escape individual cells before joining a row.
function csvCell(value) {
  const raw = String(value);
  // Quote formula-like strings as spreadsheet text.
  const text =
    typeof value === "string" && /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(raw)
      ? "'" + raw
      : raw;
  // Double embedded quotes so each value stays in one CSV cell.
  return '"' + text.replaceAll('"', '""') + '"';
}
function* csvLines(records) {
  yield "\uFEFF" + headers.join(",") + "\r\n";
  for (const row of fields(records)) yield row.map(csvCell).join(",") + "\r\n";
}

// Check the requested format before generating the response body.
export async function exportAccount(req, res) {
  const format = parse(formats, req.query.format ?? "json");
  // Keep JSON available when spreadsheet access is restricted.
  if (format !== "json" && !canExportSpreadsheets(req.user))
    throw new HttpError(
      402,
      "Spreadsheet exports are included with Pro or a one-time purchase.",
    );
  const records = await snapshot(req.user);
  res.attachment(`Wellora-my-data.${format}`);
  // Prevent shared caches from retaining personal downloads.
  res.set("Cache-Control", "private, no-store").type(mimeTypes[format]);
  if (format === "json")
    return pipeline(Readable.from(withPhotoFiles(records, req.user._id)), res);
  // Stream CSV rows without constructing a workbook.
  if (format === "csv") return pipeline(Readable.from(csvLines(records)), res);

  // Load the workbook writer only for Excel exports.
  const { default: ExcelJS } = await import("exceljs");
  // Stream spreadsheet rows directly to the download.
  const book = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: res });
  for (const [section, data] of Object.entries(records)) {
    const sheet = book.addWorksheet(section);
    sheet.columns = [{ width: 48 }, { width: 72 }];
    sheet.addRow(headers).commit();
    for (const row of fields(data)) sheet.addRow(row).commit();
    sheet.commit();
  }
  // Finish the workbook stream after the last row has been written.
  await book.commit();
}
