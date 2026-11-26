"""Compare the existing PDF text with the source files. Writes a local report."""
import argparse
from bisect import bisect_right
from collections import Counter, defaultdict
import json
from pathlib import Path
import re

from openpyxl import load_workbook
import pdfplumber


LAYOUTS = {
    "Carrefour": [
        (40, "name"), (310, "brand"), (437, "price_tnd"), (503, "quantity"),
        (562, "unit"), (602, "barcode"), (692, "confidence"),
    ],
    "Monoprix": [
        (40, "name"), (227, "brand"), (312, "price_tnd"), (360, "card_price_tnd"),
        (409, "discount_pct"), (440, "quantity"), (482, "unit"),
        (511, "pdf_price_basis"), (559, "flyer_ref"), (649, "confidence"), (684, "notes"),
    ],
}
SECTION = re.compile(r"^(CARREFOUR|MONOPRIX) - (.+) \(([\d,]+)\)$")
NUMERIC = {"price_tnd", "card_price_tnd", "discount_pct", "quantity"}


def grocery_rows(path, workbook_headers):
    grouped = defaultdict(list)
    expected = {}
    active = None
    with pdfplumber.open(path) as pdf:
        for index, page in enumerate(pdf.pages, 1):
            if not (6 <= index <= 190 or 192 <= index <= 223):
                continue
            store = "Carrefour" if index <= 190 else "Monoprix"
            heading = page.crop((38, 45, page.width - 25, 69)).extract_text() or ""
            for line in heading.splitlines():
                match = SECTION.fullmatch(line.strip())
                if match:
                    category = re.sub(r"\W+", "_", match[2].lower()).strip("_")
                    active = (store, category)
                    expected[active] = int(match[3].replace(",", ""))
            if not active or active[0] != store:
                raise ValueError(f"No active category on PDF page {index}")
            boundaries = sorted({line["top"] for line in page.lines if abs(line["x0"] - 40) < 1 and line["width"] > 600})
            if len(boundaries) < 2:
                raise ValueError(f"No product boundaries on PDF page {index}")
            columns = LAYOUTS[store]
            positions = [left for left, _ in columns]
            cells = defaultdict(list)
            for word in page.extract_words():
                row_index = bisect_right(boundaries, word["top"]) - 1
                column_index = bisect_right(positions, word["x0"]) - 1
                if 0 <= row_index < len(boundaries) - 1 and column_index >= 0:
                    cells[row_index, column_index].append(word)
            for row_index, top in enumerate(boundaries[:-1]):
                row = dict.fromkeys(workbook_headers)
                if store == "Carrefour":
                    row["sold_by_weight"] = False
                for column_index, (_, name) in enumerate(columns):
                    words = sorted(cells[row_index, column_index], key=lambda word: (round(word["top"], 1), word["x0"]))
                    raw = " ".join(word["text"] for word in words) or None
                    if raw in (None, "—", "–", "-"):
                        row[name] = None
                    elif name == "quantity" and raw == "by weight":
                        row[name] = None
                        row["sold_by_weight"] = True
                    elif name in NUMERIC:
                        try:
                            row[name] = float(raw.replace(",", "."))
                            if name == "discount_pct":
                                row[name] = int(row[name])
                        except ValueError as exc:
                            raise ValueError(f"Unexpected {name} on page {index}: {raw}") from exc
                    else:
                        row[name] = raw
                if not row["name"]:
                    raise ValueError(f"Missing product name on PDF page {index}, y={top}")
                row["store"], row["category"] = active
                row["pdf_page"] = index
                grouped[active].append(row)
            page.close()
        return grouped, expected, len(pdf.pages)


def comparable(value):
    return " ".join(value.split()) if isinstance(value, str) else value


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook", type=Path)
    parser.add_argument("grocery_pdf", type=Path)
    parser.add_argument("recipe_json", type=Path)
    parser.add_argument("cookbook_pdf", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    workbook = load_workbook(args.workbook, read_only=True, data_only=True)
    iterator = iter(workbook["ALL"].values)
    headers = next(iterator)
    sheet_rows = defaultdict(list)
    for index, row in enumerate(iterator, 2):
        item = dict(zip(headers, row))
        item["xlsx_row"] = index
        sheet_rows[(item["store"], item["category"])].append(item)
    workbook.close()
    pdf_rows, expected, pages = grocery_rows(args.grocery_pdf, headers)
    differences = Counter()
    samples = []
    sections = []
    for key in sorted(expected.keys() | sheet_rows.keys()):
        pdf_section, xlsx_section = pdf_rows[key], sheet_rows[key]
        sections.append({"store": key[0], "category": key[1], "expected_pdf": expected.get(key),
                         "pdf": len(pdf_section), "xlsx": len(xlsx_section)})
        fields = [name for _, name in LAYOUTS[key[0]] if name in headers]
        if key[0] == "Carrefour":
            fields.append("sold_by_weight")
        # Cancel exact matches first, preserving duplicate counts and tolerating
        # independent sorting within a category.
        def signature(row):
            return tuple(comparable(row[field]) for field in fields)
        shared = Counter(map(signature, pdf_section)) & Counter(map(signature, xlsx_section))
        def unmatched(rows):
            remaining = shared.copy()
            for row in rows:
                sig = signature(row)
                if remaining[sig]:
                    remaining[sig] -= 1
                else:
                    yield row
        left = list(unmatched(pdf_section))
        right = list(unmatched(xlsx_section))
        for pdf_row in left:
            candidates = [
                (sum(comparable(pdf_row[field]) == comparable(row[field]) for field in fields), i)
                for i, row in enumerate(right)
                if (pdf_row["barcode"] and pdf_row["barcode"] == row["barcode"])
                or comparable(pdf_row["name"]) == comparable(row["name"])
            ]
            xlsx_row = right.pop(max(candidates)[1]) if candidates else None
            if xlsx_row is None:
                differences["unmatched_pdf_row"] += 1
                if len(samples) < 40:
                    samples.append({"pdf_page": pdf_row["pdf_page"], "pdf_product": pdf_row["name"]})
                continue
            changed = {field: {"pdf": pdf_row[field], "xlsx": xlsx_row[field]}
                       for field in fields if comparable(pdf_row[field]) != comparable(xlsx_row[field])}
            differences.update(changed.keys())
            if len(samples) < 40:
                samples.append({"pdf_page": pdf_row["pdf_page"], "xlsx_row": xlsx_row["xlsx_row"], "changed": changed})
        differences["unmatched_xlsx_row"] += len(right)

    json_ids = {row["recipe_id"] for row in json.loads(args.recipe_json.read_text(encoding="utf-8-sig"))}
    with pdfplumber.open(args.cookbook_pdf) as cookbook:
        cookbook_ids = {identifier for page in cookbook.pages
                        for identifier in re.findall(r"\bWEL-[BLDS]-\d{3}\b", page.extract_text() or "")}
        cookbook_pages = len(cookbook.pages)
    result = {
        "grocery_pdf_pages": pages,
        "pdf_count": sum(map(len, pdf_rows.values())),
        "xlsx_count": sum(map(len, sheet_rows.values())),
        "sections": sections, "differences": dict(differences), "samples": samples,
        "workbook_only_by_store": {
            store: sorted(set(headers) - {"store", "category"} - ({"sold_by_weight"} if store == "Carrefour" else set()) - {name for _, name in layout})
            for store, layout in LAYOUTS.items()
        },
        "cookbook_pages": cookbook_pages, "cookbook_ids": len(cookbook_ids),
        "json_ids": len(json_ids), "pdf_only_ids": sorted(cookbook_ids - json_ids),
        "json_only_ids": sorted(json_ids - cookbook_ids),
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps({**result, "extracted_rows": [row for group in pdf_rows.values() for row in group]},
                                      ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({key: value for key, value in result.items() if key not in {"sections", "samples"}}, indent=2))
    off = [section for section in sections if section["expected_pdf"] != section["pdf"] or section["pdf"] != section["xlsx"]]
    if off:
        print("Section count disagreements:", json.dumps(off, indent=2))
    if off or cookbook_ids != json_ids:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
