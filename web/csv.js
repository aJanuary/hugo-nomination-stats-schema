// Builds the three CSV files (categories/nominees/rounds) for a single
// nomination-statistics document.

function csvField(value) {
  const text = String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function writeCsv(fieldnames, rows) {
  const lines = [fieldnames.map(csvField).join(",")];
  for (const row of rows) {
    lines.push(fieldnames.map((name) => csvField(row[name] ?? "")).join(","));
  }
  return lines.join("\n") + "\n";
}

function boolStr(value) {
  return value ? "TRUE" : "FALSE";
}

// Always shows a decimal point, even for whole numbers (e.g. 36 -> "36.0"),
// for consistency with the other, non-whole values in the same column.
function floatStr(value) {
  return Number.isInteger(value) ? `${value}.0` : String(value);
}

function maxNameFields(document) {
  let maxFields = 1;
  for (const category of document.categories) {
    maxFields = Math.max(maxFields, category.nameFields.length);
  }
  return maxFields;
}

function buildCategoriesRows(document, maxFields) {
  const fieldnames = [
    "year",
    "category",
    "category_order",
    "num_ballots",
    "total_num_ballots",
    "num_nominees",
  ];
  for (let i = 1; i <= maxFields; i++) {
    fieldnames.push(`name_field_${i}`);
  }

  const rows = [];
  const year = document.year;
  const totalNumBallots = document.numBallots;
  document.categories.forEach((category, index) => {
    const row = {
      year,
      category: category.name,
      category_order: index + 1,
      num_ballots: category.numBallots,
      total_num_ballots: totalNumBallots,
      num_nominees: category.numNominees,
    };
    for (let i = 0; i < maxFields; i++) {
      row[`name_field_${i + 1}`] = i < category.nameFields.length ? category.nameFields[i] : "";
    }
    rows.push(row);
  });
  return { fieldnames, rows };
}

function buildNomineesRows(document, maxFields) {
  const fieldnames = ["year", "category", "nominee_index", "name"];
  for (let i = 1; i <= maxFields; i++) {
    fieldnames.push(`name_${i}`);
  }
  fieldnames.push("num_nominations", "rank", "finalist", "removed", "removed_reason");

  const rows = [];
  const year = document.year;
  for (const category of document.categories) {
    category.nominees.forEach((nominee, index) => {
      const nameParts = nominee.name;
      const row = {
        year,
        category: category.name,
        nominee_index: index,
        name: nameParts.join(" - "),
        num_nominations: nominee.numNominations,
        rank: nominee.rank,
        finalist: boolStr(nominee.finalist ?? false),
        removed: boolStr(nominee.removed ?? false),
        removed_reason: nominee.removedReason ?? "",
      };
      for (let i = 0; i < maxFields; i++) {
        row[`name_${i + 1}`] = i < nameParts.length ? nameParts[i] : "";
      }
      rows.push(row);
    });
  }
  return { fieldnames, rows };
}

function buildRoundsRows(document) {
  const fieldnames = ["year", "category", "nominee_index", "round", "points", "status"];
  const rows = [];
  const year = document.year;
  for (const category of document.categories) {
    for (const round of category.rounds) {
      for (const active of round.activeNominees) {
        rows.push({
          year,
          category: category.name,
          nominee_index: active.nomineeIndex,
          round: round.number,
          points: floatStr(active.scaledPoints / 60),
          status: active.status ?? "",
        });
      }
    }
  }
  return { fieldnames, rows };
}

function buildCsvFiles(document) {
  const maxFields = maxNameFields(document);

  const categories = buildCategoriesRows(document, maxFields);
  const nominees = buildNomineesRows(document, maxFields);
  const rounds = buildRoundsRows(document);

  return {
    "categories.csv": writeCsv(categories.fieldnames, categories.rows),
    "nominees.csv": writeCsv(nominees.fieldnames, nominees.rows),
    "rounds.csv": writeCsv(rounds.fieldnames, rounds.rows),
  };
}
