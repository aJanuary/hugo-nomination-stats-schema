const dropzone = document.getElementById("dropzone");
const fileInput = document.getElementById("file-input");
const statusEl = document.getElementById("status");
const downloadsEl = document.getElementById("downloads");
const downloadCsvEl = document.getElementById("download-csv");
const downloadHtmlEl = document.getElementById("download-html");
const downloadXlsxEl = document.getElementById("download-xlsx");

let activeObjectUrls = [];

function revokeActiveObjectUrls() {
  for (const url of activeObjectUrls) {
    URL.revokeObjectURL(url);
  }
  activeObjectUrls = [];
}

function setStatus(message, isError) {
  statusEl.textContent = message;
  statusEl.classList.toggle("error", Boolean(isError));
}

function setDownloadHref(anchorEl, blob, filename) {
  const url = URL.createObjectURL(blob);
  activeObjectUrls.push(url);
  anchorEl.href = url;
  anchorEl.download = filename;
}

function validateDocument(data) {
  if (typeof data !== "object" || data === null) {
    throw new Error("Not a JSON object.");
  }
  if (typeof data.year !== "number") {
    throw new Error('Missing or invalid "year" field.');
  }
  if (typeof data.numBallots !== "number") {
    throw new Error('Missing or invalid "numBallots" field.');
  }
  if (!Array.isArray(data.categories)) {
    throw new Error('Missing or invalid "categories" field.');
  }
}

async function handleFile(file) {
  revokeActiveObjectUrls();
  downloadsEl.hidden = true;
  setStatus(`Converting ${file.name}...`, false);

  let data;
  try {
    const text = await file.text();
    data = JSON.parse(text);
    validateDocument(data);
  } catch (err) {
    setStatus(`Could not read that file: ${err.message}`, true);
    return;
  }

  try {
    const year = data.year;

    const csvFiles = buildCsvFiles(data);
    const zipInput = {};
    for (const [name, content] of Object.entries(csvFiles)) {
      zipInput[name] = fflate.strToU8(content);
    }
    const zipped = fflate.zipSync(zipInput);
    setDownloadHref(
      downloadCsvEl,
      new Blob([zipped], { type: "application/zip" }),
      `hugo-nominations-${year}.csv.zip`
    );

    const htmlDocument = buildHtmlDocument(data);
    setDownloadHref(
      downloadHtmlEl,
      new Blob([htmlDocument], { type: "text/html" }),
      `hugo-nominations-${year}.html`
    );

    const xlsxBuffer = await buildXlsxBuffer(data);
    setDownloadHref(
      downloadXlsxEl,
      new Blob([xlsxBuffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
      `hugo-nominations-${year}.xlsx`
    );

    downloadsEl.hidden = false;
    setStatus(`Converted ${file.name}.`, false);
  } catch (err) {
    setStatus(`Conversion failed: ${err.message}`, true);
  }
}

fileInput.addEventListener("change", () => {
  const file = fileInput.files[0];
  if (file) {
    handleFile(file);
  }
});

dropzone.addEventListener("click", () => fileInput.click());

dropzone.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    fileInput.click();
  }
});

dropzone.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropzone.classList.add("dragover");
});

dropzone.addEventListener("dragleave", () => {
  dropzone.classList.remove("dragover");
});

dropzone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropzone.classList.remove("dragover");
  const file = event.dataTransfer.files[0];
  if (file) {
    handleFile(file);
  }
});
