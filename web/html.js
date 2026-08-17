// Renders a nomination-statistics document as a standalone HTML page, one
// table per category.

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

function renderNomineeNameCells(nominee, nameFields, footnotes) {
  const cells = [];

  let marker = "";
  if (nominee.removed && nominee.removedReason) {
    footnotes.push(nominee.removedReason);
    marker = ` <sup>${footnotes.length}</sup>`;
  }

  nameFields.forEach((_field, i) => {
    const text = escapeHtml(nominee.name[i]);
    if (i === 0) {
      cells.push(`<td><span>${text}</span>${marker}</td>`);
    } else {
      cells.push(`<td>${text}</td>`);
    }
  });
  return cells;
}

function renderCategoryTable(category) {
  const nameFields = category.nameFields;
  const nominees = category.nominees;
  const rounds = category.rounds;

  const footnotes = [];
  const lines = [];

  lines.push("<table>");
  lines.push("<thead><tr>");
  for (const field of nameFields) {
    lines.push(`<th>${escapeHtml(field)}</th>`);
  }
  lines.push("<th>N</th>");
  for (const round of rounds) {
    lines.push(`<th>R${round.number}</th>`);
  }
  lines.push("</tr></thead>");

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

  lines.push("<tbody>");
  nominees.forEach((nominee, index) => {
    const rowClasses = [];
    if (nominee.finalist) {
      rowClasses.push("finalist");
    }
    if (nominee.removed) {
      rowClasses.push("removed");
    }
    if (index === lastFinalistIndex) {
      rowClasses.push("last-finalist");
    }
    const rowClass = rowClasses.length ? ` class="${rowClasses.join(" ")}"` : "";
    lines.push(`<tr${rowClass}>`);
    lines.push(...renderNomineeNameCells(nominee, nameFields, footnotes));
    lines.push(`<td>${nominee.numNominations}</td>`);
    for (const activeByIndex of roundsByIndex) {
      const entry = activeByIndex.get(index);
      if (entry === undefined) {
        lines.push('<td class="blank"></td>');
      } else {
        const cellClass = "status" in entry ? ' class="elimination-candidate"' : "";
        lines.push(`<td${cellClass}>${(entry.scaledPoints / 60).toFixed(2)}</td>`);
      }
    }
    lines.push("</tr>");
  });
  lines.push("</tbody>");
  lines.push("</table>");

  if (footnotes.length) {
    lines.push('<ol class="footnotes">');
    for (const reason of footnotes) {
      lines.push(`<li>${escapeHtml(reason)}</li>`);
    }
    lines.push("</ol>");
  }

  return lines.join("\n");
}

const STYLE = `
body { font-family: sans-serif; }
table { border-collapse: collapse; margin-bottom: 1em; }
th, td { border: 1px solid #999; padding: 0.25em 0.5em; text-align: right; white-space: nowrap; }
th:first-child, th:nth-child(2), td:first-child, td:nth-child(2) { text-align: left; white-space: normal; }
thead th { background-color: #333; color: #fff; }
tbody tr:nth-child(even) td:not(.blank) { background-color: #f0f0f0; }
tr.finalist td { font-weight: bold; }
tr.removed td { text-decoration: line-through; }
tr.removed td sup { text-decoration: none; display: inline-block; }
td.elimination-candidate,
tbody tr:nth-child(even) td.elimination-candidate { background-color: #fdd; color: #900; }
td.blank { border: none; }
tr.last-finalist td:not(.blank) { border-bottom: 1px solid #111; }
.footnotes { font-size: 0.9em; }
`;

function buildHtmlDocument(data) {
  const lines = [];
  lines.push("<!doctype html>");
  lines.push('<html lang="en"><head><meta charset="utf-8">');
  lines.push(`<title>${data.year} Hugo Award Nomination Statistics</title>`);
  lines.push(`<style>${STYLE}</style>`);
  lines.push("</head><body>");
  lines.push(`<h1>${data.year} Hugo Award Nomination Statistics</h1>`);
  lines.push(`<p>${data.numBallots} ballots cast.</p>`);
  for (const category of data.categories) {
    lines.push(`<h2>${escapeHtml(category.name)}</h2>`);
    lines.push(
      `<p>${category.numBallots} ballots cast, ${category.numNominees} nominees.</p>`
    );
    lines.push(renderCategoryTable(category));
  }
  lines.push("</body></html>");
  return lines.join("\n");
}
