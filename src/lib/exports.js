import { money, shoppingTotals } from "./core";
export function downloadJSON(data, name) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  downloadBlob(blob, name);
}
export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function exportShopping(list, type) {
  const rows = list.items.map((i) => [
    i.name || i.foodId,
    i.store || "No price",
    i.count || 0,
    `${i.packageSize || 0} ${i.unit || ""}`,
    (i.unitPrice || 0) / 1000,
    ((i.count || 0) * (i.unitPrice || 0)) / 1000,
    i.purchased ? "Yes" : "No",
    i.actualCost === null || i.actualCost === undefined
      ? ""
      : i.actualCost / 1000,
  ]);
  const headers = [
    "Product",
    "Store",
    "Packages",
    "Package size",
    "Price (TND)",
    "Subtotal (TND)",
    "Purchased",
    "Actual (TND)",
  ];
  if (type === "excel") {
    const ExcelJS = (await import("exceljs")).default;
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet("Shopping");
    sheet.addRow(["Wellora shopping list — sample prices"]);
    sheet.addRow([`Week of ${list.week}`]);
    sheet.addRow(headers);
    rows.forEach((r) => sheet.addRow(r));
    sheet.addRow([
      "TOTAL",
      "",
      "",
      "",
      "",
      shoppingTotals(list.items).estimated / 1000,
    ]);
    sheet.getRow(3).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(3).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF228849" },
    };
    sheet.columns.forEach((c, i) => (c.width = i === 0 ? 32 : 18));
    [5, 6, 8].forEach((n) => (sheet.getColumn(n).numFmt = "0.000"));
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
    doc.text(`Week of ${list.week} | Sample catalogue and prices`, 14, 29);
    let y = 42;
    rows.forEach((r) => {
      if (y > 265) {
        doc.addPage();
        y = 20;
      }
      doc.setFont("helvetica", "bold");
      doc.text(String(r[0]), 14, y);
      doc.setFont("helvetica", "normal");
      doc.text(
        `${r[1]} | ${r[2]} x ${r[3]} | ${Number(r[5]).toFixed(3)} TND${r[6] === "Yes" ? " | Purchased" : ""}`,
        14,
        y + 5,
      );
      y += 15;
    });
    if (y > 260) {
      doc.addPage();
      y = 20;
    }
    doc.text(
      `Estimated total: ${money(shoppingTotals(list.items).estimated)}`,
      14,
      y + 5,
    );
    doc.text(`Budget: ${money(list.budget)}`, 14, y + 12);
    doc.save("Wellora-shopping.pdf");
  }
}
