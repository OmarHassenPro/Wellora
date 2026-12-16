import { money } from "./core";
import { priceBasis, priceSourceLabel } from "./shoppingPrices";
// Use the same browser download path for both formats.
export function downloadBlob(blob, name) {
  // Give the browser a temporary URL for the generated file.
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  // Give the browser time to start the download before releasing the URL.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function exportShopping(list, type, historical = false) {
  const caption = [
    `Week of ${list.week}`,
    historical ? "Saved estimate" : "Estimates in TND",
    list.estimatedOn ? `Calculated ${list.estimatedOn}` : "",
  ]
    // Drop absent caption parts without leaving extra separators.
    .filter(Boolean)
    .join(" | ");
  // Both formats share the same conversion from millimes to TND.
  const rows = list.items.map((item) => {
    const byWeight = item.priceDetails?.sale === "by-weight";
    // Prefer actual quantities once a purchase is recorded.
    const quantity = item.purchased
      ? (item.actualCount ?? item.count ?? 0)
      : (item.purchaseQuantity ?? item.count ?? 0);
    // Distinguish a weight-based rate from a full package price.
    const basis = byWeight
      ? `Rate per ${priceBasis(item.priceDetails.quantity, item.unit)}`
      : item.packageSize
        ? priceBasis(item.packageSize, item.unit)
        : "";
    // Keep row positions aligned with the spreadsheet headers.
    return [
      item.name || item.foodId,
      item.store || (item.custom ? "Manual entry" : ""),
      // Weighted purchases use grams while packaged items use counts.
      byWeight ? `${quantity} g` : item.purchased ? quantity : item.count || 0,
      basis,
      // Leave unknown prices blank so zero still means free.
      item.unitPrice == null ? null : item.unitPrice / 1000,
      item.subtotal == null ? null : item.subtotal / 1000,
      item.purchased ? "Yes" : "No",
      item.actualCost == null ? "" : item.actualCost / 1000,
      // Explain a missing price in place of its source label.
      item.reason || priceSourceLabel(item.priceDetails),
    ];
  });
  const remainingLabel =
    list.totals.total === null
      ? "Known remaining estimate"
      : "Remaining estimate";
  const headers = [
    "Product",
    "Store",
    "Quantity",
    "Package or weight basis",
    "Price per basis (TND)",
    "Subtotal (TND)",
    "Purchased",
    "Actual (TND)",
    "Price source or missing data",
  ];
  // Load each export library only when its format is requested.
  if (type === "excel") {
    // Load the spreadsheet library only for a workbook export.
    const ExcelJS = (await import("exceljs")).default;
    const book = new ExcelJS.Workbook();
    // Build the workbook locally from the existing basket.
    const sheet = book.addWorksheet("Shopping");
    sheet.addRow(["Wellora shopping list"]);
    sheet.addRow([caption]);
    sheet.addRow(headers);
    rows.forEach((r) => sheet.addRow(r));
    sheet.addRow([
      remainingLabel,
      "",
      "",
      "",
      "",
      list.totals.estimated / 1000,
    ]);
    sheet.addRow([
      "Full checkout",
      "",
      "",
      "",
      "",
      // Keep a partial estimate out of the full checkout cell.
      list.totals.total === null ? "Incomplete" : list.totals.total / 1000,
    ]);
    sheet.addRow([
      "Actual spending",
      "",
      "",
      "",
      "",
      list.totals.actual / 1000,
    ]);
    sheet.getRow(3).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(3).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF228849" },
    };
    sheet.columns.forEach((c, i) => (c.width = i === 0 || i === 8 ? 35 : 18));
    sheet.getRow(3).alignment = { wrapText: true, vertical: "middle" };
    sheet.getRow(3).height = 32;
    [5, 6, 8].forEach((n) => (sheet.getColumn(n).numFmt = "0.000"));
    // Finish serializing before offering the download.
    const bytes = await book.xlsx.writeBuffer();
    downloadBlob(
      new Blob([bytes], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
      "Wellora-shopping.xlsx",
    );
  } else {
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF();
    doc.setFontSize(22);
    doc.text("Wellora shopping list", 14, 20);
    doc.setFontSize(10);
    doc.text(caption, 14, 29);
    let y = 42;
    rows.forEach((r) => {
      // Start another page before the next row reaches the footer.
      if (y > 265) {
        doc.addPage();
        y = 20;
      }
      doc.setFont("helvetica", "bold");
      // Wrap long product names to the printable width.
      const lines = doc.splitTextToSize(String(r[0]), 180);
      doc.text(lines, 14, y);
      doc.setFont("helvetica", "normal");
      // Build printable details separately from the spreadsheet's typed cells.
      const details = [
        r[1],
        r[3] &&
          (typeof r[2] === "number"
            ? `${r[2]} x ${r[3]}`
            : `${r[2]} | ${r[3]}`),
        r[5] === null ? "Price unavailable" : `${r[5].toFixed(3)} TND`,
        r[7] === "" ? "" : `Paid ${r[7].toFixed(3)} TND`,
        r[8],
      ]
        .filter(Boolean)
        .join(" | ");
      // Measure detail wrapping separately from the product name.
      const detailLines = doc.splitTextToSize(details, 180);
      doc.text(detailLines, 14, y + lines.length * 5);
      // Advance by the wrapped height of both text blocks.
      y += (lines.length + detailLines.length) * 5 + 5;
    });
    // Leave room for totals at the bottom of the PDF.
    if (y > 260) {
      doc.addPage();
      y = 20;
    }
    doc.text(`${remainingLabel}: ${money(list.totals.estimated)}`, 14, y + 5);
    doc.text(
      `Actual spend: ${money(list.totals.actual)} | Budget: ${money(list.budget)}`,
      14,
      y + 12,
    );
    doc.text(
      `Full checkout: ${list.totals.total === null ? "incomplete pricing" : money(list.totals.total)}`,
      14,
      y + 19,
    );
    doc.save("Wellora-shopping.pdf");
  }
}
