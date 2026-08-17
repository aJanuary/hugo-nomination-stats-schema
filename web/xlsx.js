// Renders a nomination-statistics document as an XLSX workbook (one sheet
// per category, plus a summary sheet).

const SCALED_POINTS_DENOMINATOR = 60;
const NUMFMT_POINTS = 2; // built-in "0.00" — must not be redeclared in numFmts.

function escapeXml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function colLetter(n) {
  let s = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function cellRef(row, col) {
  return `${colLetter(col)}${row}`;
}

function dedupeName(name, usedNames, { sanitize, suffix, maxLength = Infinity }) {
  const base = sanitize(name).slice(0, maxLength);
  let candidate = base;
  let n = 2;
  while (usedNames.has(candidate)) {
    const tail = suffix(n);
    candidate = base.slice(0, maxLength - tail.length) + tail;
    n++;
  }
  usedNames.add(candidate);
  return candidate;
}

function safeSheetName(name, usedNames) {
  return dedupeName(name, usedNames, {
    sanitize: (s) => s.replace(/[[\]:*?/\\]/g, " ").trim(),
    suffix: (n) => ` (${n})`,
    maxLength: 31,
  });
}

function safeTableName(name, usedNames) {
  return dedupeName(name, usedNames, {
    sanitize: (s) => {
      const sanitized = s.replace(/[^A-Za-z0-9_]/g, "_");
      return /^[A-Za-z_]/.test(sanitized) ? sanitized : `T_${sanitized}`;
    },
    suffix: (n) => `_${n}`,
  });
}

function createStyleRegistry() {
  const fonts = [];
  const fontIndex = new Map();
  const fills = [{ patternType: "none" }, { patternType: "gray125" }];
  const fillIndex = new Map(fills.map((f, i) => [JSON.stringify(f), i]));
  const borders = [{}];
  const borderIndex = new Map([[JSON.stringify({}), 0]]);
  const xfs = [];
  const xfIndex = new Map();

  function intern(list, index, spec) {
    const key = JSON.stringify(spec);
    if (index.has(key)) {
      return index.get(key);
    }
    const id = list.length;
    list.push(spec);
    index.set(key, id);
    return id;
  }

  // spec: { bold, italic, strike, size, color }
  function getFontId(spec = {}) {
    return intern(fonts, fontIndex, {
      bold: Boolean(spec.bold),
      italic: Boolean(spec.italic),
      strike: Boolean(spec.strike),
      size: spec.size ?? 11,
      color: spec.color ?? null,
    });
  }

  // spec: { patternType: "solid", fgColor } | undefined (-> "none")
  function getFillId(spec) {
    return intern(fills, fillIndex, spec ?? { patternType: "none" });
  }

  // spec: { bottom: { style, color } } | undefined
  function getBorderId(spec) {
    return intern(borders, borderIndex, spec ?? {});
  }

  // Returns the numeric cellXfs index for a { numFmtId, font, fill, border,
  // align } spec, interning it (and the font/fill/border it references) if
  // this exact combination hasn't been seen yet.
  function resolve({ numFmtId = 0, font, fill, border, align = null } = {}) {
    const fontId = getFontId(font);
    const fillId = getFillId(fill);
    const borderId = getBorderId(border);
    return intern(xfs, xfIndex, { numFmtId, fontId, fillId, borderId, align });
  }

  function fontXml(font) {
    const parts = [];
    if (font.bold) {
      parts.push('<b val="1"/>');
    }
    if (font.italic) {
      parts.push('<i val="1"/>');
    }
    if (font.strike) {
      parts.push('<strike val="1"/>');
    }
    if (font.color) {
      parts.push(`<color rgb="${font.color}"/>`);
    }
    parts.push(`<sz val="${font.size}"/>`, '<name val="Calibri"/>');
    return `<font>${parts.join("")}</font>`;
  }

  function fillXml(fill) {
    if (fill.patternType === "solid") {
      return `<fill><patternFill patternType="solid"><fgColor rgb="${fill.fgColor}"/><bgColor indexed="64"/></patternFill></fill>`;
    }
    return `<fill><patternFill patternType="${fill.patternType}"/></fill>`;
  }

  function borderXml(border) {
    const bottom = border.bottom
      ? `<bottom style="${border.bottom.style}"><color rgb="${border.bottom.color}"/></bottom>`
      : "<bottom/>";
    return `<border><left/><right/><top/>${bottom}<diagonal/></border>`;
  }

  function xfXml(xf) {
    const alignXml = xf.align ? `<alignment horizontal="${xf.align}"/>` : "";
    const applyAlign = xf.align ? ' applyAlignment="1"' : "";
    return `<xf numFmtId="${xf.numFmtId}" fontId="${xf.fontId}" fillId="${xf.fillId}" borderId="${xf.borderId}" xfId="0"${applyAlign}>${alignXml}</xf>`;
  }

  function toXml() {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="${fonts.length}">${fonts.map(fontXml).join("")}</fonts>
<fills count="${fills.length}">${fills.map(fillXml).join("")}</fills>
<borders count="${borders.length}">${borders.map(borderXml).join("")}</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${xfs.length}">${xfs.map(xfXml).join("")}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
  }

  // Cell "s" attributes default to cellXfs[0] (and blank auto-created
  // cells always use it), so index 0 must be the plain, unstyled default —
  // otherwise whichever style happens to resolve() first would leak onto
  // every unstyled cell in the workbook.
  resolve({});

  return { resolve, toXml };
}

const HEADER_FONT = { bold: true };
const REMOVED_FONT = { strike: true, color: "00808080" };
const REMOVED_FONT_FOLOR = "00808080";
const ELIMINATION_FONT_COLOR = "009C0006";
const ELIMINATION_FILL = { patternType: "solid", fgColor: "00FFC7CE" };
const LAST_FINALIST_BORDER = { bottom: { style: "medium", color: "00000000" } };

function createSheetBuilder() {
  const rows = new Map(); // row number -> Map<col, { xfId, value, type }>
  let maxRow = 0;
  let maxCol = 0;

  function setCell(row, col, xfId, value, type) {
    maxRow = Math.max(maxRow, row);
    maxCol = Math.max(maxCol, col);
    if (!rows.has(row)) {
      rows.set(row, new Map());
    }
    rows.get(row).set(col, { xfId, value, type });
  }

  function setString(row, col, xfId, text) {
    setCell(row, col, xfId, text, "s");
  }

  function setNumber(row, col, xfId, num) {
    setCell(row, col, xfId, num, "n");
  }

  function cellXml(row, col, cell) {
    const ref = cellRef(row, col);
    if (cell.type === "s") {
      return `<c r="${ref}" s="${cell.xfId}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(cell.value)}</t></is></c>`;
    }
    return `<c r="${ref}" s="${cell.xfId}"><v>${cell.value}</v></c>`;
  }

  function toXml({ freezeRow, colWidths, tableRelId } = {}) {
    const rowsXml = [...rows.entries()]
      .sort(([a], [b]) => a - b)
      .map(([row, cols]) => {
        const cellsXml = [...cols.entries()]
          .sort(([a], [b]) => a - b)
          .map(([col, cell]) => cellXml(row, col, cell))
          .join("");
        return `<row r="${row}">${cellsXml}</row>`;
      })
      .join("");

    const colsXml = colWidths
      ? `<cols>${colWidths
          .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
          .join("")}</cols>`
      : "";

    const sheetViewsXml = freezeRow
      ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${freezeRow}" topLeftCell="A${freezeRow + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A1" sqref="A1"/></sheetView></sheetViews>`
      : `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`;

    const tablePartsXml = tableRelId
      ? `<tableParts count="1"><tablePart xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="${tableRelId}"/></tableParts>`
      : "";

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<dimension ref="A1:${cellRef(Math.max(maxRow, 1), Math.max(maxCol, 1))}"/>
${sheetViewsXml}
<sheetFormatPr baseColWidth="8" defaultRowHeight="15"/>
${colsXml}
<sheetData>${rowsXml}</sheetData>
${tablePartsXml}
</worksheet>`;
  }

  return {
    setString,
    setNumber,
    toXml,
    get maxRow() {
      return maxRow;
    },
    get maxCol() {
      return maxCol;
    },
  };
}

function createFixedStyles(styles) {
  return {
    headerLeft: styles.resolve({ font: HEADER_FONT, align: "left" }),
    headerRight: styles.resolve({ font: HEADER_FONT, align: "right" }),
    plainLeft: styles.resolve({ align: "left" }),
    plainRight: styles.resolve({ align: "right" }),
    plain: styles.resolve({}),
    title: styles.resolve({ font: { bold: true, size: 14 } }),
    footnote: styles.resolve({ font: { italic: true, size: 9 } }),
  };
}

function worksheetRelsXml(sheetNum) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/table" Target="../tables/table${sheetNum}.xml"/>
</Relationships>`;
}

function buildTableXml({ id, displayName, ref, columnNames }) {
  const columnsXml = columnNames
    .map((name, i) => `<tableColumn id="${i + 1}" name="${escapeXml(name)}"/>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="${id}" name="${displayName}" displayName="${displayName}" ref="${ref}" headerRowCount="1">
<autoFilter ref="${ref}"/>
<tableColumns count="${columnNames.length}">${columnsXml}</tableColumns>
<tableStyleInfo name="TableStyleMedium2" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/>
</table>`;
}

function dataCellStyle({ isFinalist, isRemoved, isElimination }) {
  const fill = isElimination ? ELIMINATION_FILL : undefined;
  if (isFinalist) {
    return { font: { bold: true, strike: isRemoved, color: isElimination ? ELIMINATION_FONT_COLOR : null }, fill };
  }
  if (isRemoved) {
    return { font: REMOVED_FONT, fill };
  }
  if (isElimination) {
    return { font: { color: ELIMINATION_FONT_COLOR }, fill };
  }
  return {};
}

function renderCategorySheet(sheet, styles, fixedStyles, category) {
  const nameFields = category.nameFields;
  const nominees = category.nominees;
  const rounds = category.rounds;

  const footnotes = [];
  const headerRow = 1;

  nameFields.forEach((field, i) => {
    sheet.setString(headerRow, i + 1, fixedStyles.headerLeft, field);
  });

  const nCol = nameFields.length + 1;
  sheet.setString(headerRow, nCol, fixedStyles.headerRight, "N");

  rounds.forEach((round, i) => {
    sheet.setString(headerRow, nCol + 1 + i, fixedStyles.headerRight, `R${round.number}`);
  });

  let lastFinalistIndex = null;
  nominees.forEach((nominee, index) => {
    if (nominee.finalist) {
      lastFinalistIndex = index;
    }
  });

  const roundsByIndex = rounds.map((round) => {
    const map = new Map();
    for (const entry of round.activeNominees) {
      map.set(entry.nomineeIndex, entry);
    }
    return map;
  });

  nominees.forEach((nominee, index) => {
    const row = headerRow + 1 + index;

    let marker = "";
    if (nominee.removed && nominee.removedReason) {
      footnotes.push(nominee.removedReason);
      marker = ` [${footnotes.length}]`;
    }

    const isFinalist = Boolean(nominee.finalist);
    const isRemoved = Boolean(nominee.removed);
    const border = index === lastFinalistIndex ? LAST_FINALIST_BORDER : undefined;

    const { font: nameFont } = dataCellStyle({ isFinalist, isRemoved, isElimination: false });
    const nameLeft = styles.resolve({ font: nameFont, border, align: "left" });
    const nameRight = styles.resolve({ font: nameFont, border, align: "right" });

    nameFields.forEach((_field, i) => {
      let value = nominee.name[i];
      if (i === 0) {
        value = `${value}${marker}`;
      }
      sheet.setString(row, i + 1, nameLeft, value);
    });

    sheet.setNumber(row, nCol, nameRight, nominee.numNominations);

    roundsByIndex.forEach((activeByIndex, i) => {
      const entry = activeByIndex.get(index);
      if (entry === undefined) {
        return;
      }
      const column = nCol + 1 + i;
      const points = Math.round((entry.scaledPoints / SCALED_POINTS_DENOMINATOR) * 100) / 100;
      const { font, fill } = dataCellStyle({ isFinalist, isRemoved, isElimination: "status" in entry });
      const style = styles.resolve({ numFmtId: NUMFMT_POINTS, font, fill, border, align: "right" });
      sheet.setNumber(row, column, style, points);
    });
  });

  const lastDataRow = headerRow + nominees.length;
  const nextRow = lastDataRow + 2;
  footnotes.forEach((reason, i) => {
    sheet.setString(nextRow + i, 1, fixedStyles.footnote, `${i + 1}. ${reason}`);
  });

  const columnNames = [...nameFields, "N", ...rounds.map((r) => `R${r.number}`)];
  return {
    freezeRow: headerRow,
    colWidths: columnWidthsFor(nameFields.length, rounds.length),
    tableRef: `${cellRef(headerRow, 1)}:${cellRef(lastDataRow, nCol + rounds.length)}`,
    columnNames,
  };
}

function renderSummarySheet(sheet, styles, fixedStyles, data) {
  sheet.setString(1, 1, fixedStyles.title, `${data.year} Hugo Award Nomination Statistics`);
  sheet.setString(2, 1, fixedStyles.plain, `${data.numBallots} ballots cast.`);

  const headerRow = 4;
  sheet.setString(headerRow, 1, fixedStyles.headerLeft, "Category");
  sheet.setString(headerRow, 2, fixedStyles.headerRight, "Ballots cast");
  sheet.setString(headerRow, 3, fixedStyles.headerRight, "Nominees");

  data.categories.forEach((category, index) => {
    const row = headerRow + 1 + index;
    sheet.setString(row, 1, fixedStyles.plainLeft, category.name);
    sheet.setNumber(row, 2, fixedStyles.plainRight, category.numBallots);
    sheet.setNumber(row, 3, fixedStyles.plainRight, category.numNominees);
  });

  return {
    freezeRow: headerRow,
    colWidths: [40, 14, 12],
    tableRef: `${cellRef(headerRow, 1)}:${cellRef(headerRow + data.categories.length, 3)}`,
    columnNames: ["Category", "Ballots cast", "Nominees"],
  };
}

function columnWidthsFor(nameFieldCount, roundCount) {
  const widths = [];
  for (let i = 0; i < nameFieldCount; i++) {
    widths.push(i === 0 ? 40 : 30);
  }
  widths.push(6);
  for (let i = 0; i < roundCount; i++) {
    widths.push(10);
  }
  return widths;
}

async function buildXlsxBuffer(data) {
  const styles = createStyleRegistry();
  const fixedStyles = createFixedStyles(styles);
  const usedSheetNames = new Set();
  const usedTableNames = new Set();

  const sections = [
    { name: "Summary", render: (sheet) => renderSummarySheet(sheet, styles, fixedStyles, data) },
    ...data.categories.map((category) => ({
      name: category.name,
      render: (sheet) => renderCategorySheet(sheet, styles, fixedStyles, category),
    })),
  ];

  const sheetEntries = sections.map((section, i) => {
    const sheetNum = i + 1;
    const sheet = createSheetBuilder();
    const layout = section.render(sheet);
    const tableName = safeTableName(section.name, usedTableNames);
    return {
      sheetNum,
      sheetName: safeSheetName(section.name, usedSheetNames),
      sheetXml: sheet.toXml({ freezeRow: layout.freezeRow, colWidths: layout.colWidths, tableRelId: "rId1" }),
      tableXml: buildTableXml({
        id: sheetNum,
        displayName: tableName,
        ref: layout.tableRef,
        columnNames: layout.columnNames,
      }),
    };
  });

  const enc = new TextEncoder();
  const files = {};
  const addFile = (path, xml) => {
    files[path] = enc.encode(xml);
  };

  sheetEntries.forEach((entry) => {
    addFile(`xl/worksheets/sheet${entry.sheetNum}.xml`, entry.sheetXml);
    addFile(`xl/worksheets/_rels/sheet${entry.sheetNum}.xml.rels`, worksheetRelsXml(entry.sheetNum));
    addFile(`xl/tables/table${entry.sheetNum}.xml`, entry.tableXml);
  });
  addFile("xl/styles.xml", styles.toXml());

  const worksheetOverrides = sheetEntries
    .map(
      (e) =>
        `<Override PartName="/xl/worksheets/sheet${e.sheetNum}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join("\n");
  const tableOverrides = sheetEntries
    .map(
      (e) =>
        `<Override PartName="/xl/tables/table${e.sheetNum}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>`
    )
    .join("\n");
  addFile(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${worksheetOverrides}
${tableOverrides}
</Types>`
  );

  addFile(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
  );

  const workbookSheets = sheetEntries
    .map((e) => `<sheet name="${escapeXml(e.sheetName)}" sheetId="${e.sheetNum}" r:id="rId${e.sheetNum}"/>`)
    .join("");
  addFile(
    "xl/workbook.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets>${workbookSheets}</sheets>
</workbook>`
  );

  const worksheetRels = sheetEntries
    .map(
      (e) =>
        `<Relationship Id="rId${e.sheetNum}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${e.sheetNum}.xml"/>`
    )
    .join("\n");
  addFile(
    "xl/_rels/workbook.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${worksheetRels}
<Relationship Id="rId${sheetEntries.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
  );

  return fflate.zipSync(files, { level: 6 });
}
