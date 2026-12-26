/* GAAP paper counts are reviewed in the browser. This tool does not write to Firestore. */
(() => {
  const get = id => document.getElementById("gaap" + id);
  const photo = get("Image");
  const cx = photo.getContext("2d");
  const pages = [];
  const formatter = new Intl.NumberFormat("en-ZA", { maximumFractionDigits: 6 });
  const asset = name => new URL("ocr/" + name, document.baseURI).href;
  let busy = false;
  let loader;
  const current = () => pages[Number(get("Page").value)];
  const status = (message, page = current()) => {
    if (page) page.message = message;
    if (page === current()) get("ScanStatus").textContent = message;
  };

  function controls() {
    const page = current();
    get("Files").disabled = busy;
    get("Page").disabled = busy || !page;
    get("Rotate").disabled = busy || !page;
    get("Scan").disabled = busy || !page;
    get("Delete").disabled = busy || !page;
  }

  function draw() {
    const page = current();
    get("Align").hidden = !page;
    if (!page) {
      photo.width = 0;
      photo.height = 0;
      return;
    }
    const { image, angle } = page;
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    const width = Math.round(image.width * scale);
    const height = Math.round(image.height * scale);
    photo.width = angle % 180 ? height : width;
    photo.height = angle % 180 ? width : height;
    cx.save();
    cx.translate(photo.width / 2, photo.height / 2);
    cx.rotate(angle * Math.PI / 180);
    cx.drawImage(image, -width / 2, -height / 2, width, height);
    cx.restore();
  }

  async function decode(file) {
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      return { file, image, angle: 0, message: "Waiting to read…", rows: null };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  get("Files").addEventListener("change", async event => {
    const files = Array.from(event.target.files);
    if (!files.length) return;
    get("FileStatus").textContent = "";
    busy = true;
    controls();
    const results = await Promise.allSettled(files.map(decode));
    results.forEach(result => {
      if (result.status !== "fulfilled") return;
      const page = result.value;
      pages.push(page);
      get("Page").add(new Option(page.file.name, pages.length - 1));
    });
    const added = results.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
    event.target.value = "";
    get("FileStatus").textContent = added.length < files.length ? "Some photos could not be opened. Try JPEG or PNG." : "";
    if (added.length) await scanPages(added);
    else {
      busy = false;
      controls();
    }
  });

  function selectPage() {
    get("ScanStatus").textContent = current()?.message ?? "";
    draw();
    controls();
    renderReview();
  }

  get("Page").addEventListener("change", selectPage);
  get("Delete").addEventListener("click", () => {
    const page = current();
    if (busy || !page || !window.confirm(`Delete "${page.file.name}" and all its scanned counts from the Hub?`)) return;

    const picker = get("Page");
    const index = picker.selectedIndex;
    pages.splice(index, 1);
    picker.remove(index);
    Array.from(picker.options).forEach((option, i) => { option.value = i; });
    picker.selectedIndex = Math.min(index, pages.length - 1);
    selectPage();
    get("FileStatus").textContent = "Photo and its counts deleted.";
    (pages.length ? picker : get("Files")).focus();
  });

  get("Rotate").addEventListener("click", () => {
    const page = current();
    page.angle = (page.angle + 90) % 360;
    scanPages([page]);
  });

  function rowCrop(bounds, left, right, inset = true) {
    left = Math.max(0, Math.round(left));
    right = Math.min(photo.width, Math.round(right));
    const width = right - left;
    const height = bounds.end - bounds.start;
    const pad = inset ? Math.max(1, Math.round(height * .08)) : 0;
    const crop = document.createElement("canvas");
    crop.width = width * 2 + 20;
    crop.height = (height - pad * 2) * 2 + 16;
    const ctx = crop.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, crop.width, crop.height);
    for (let x = 0; x < width; x++) {
      const y = Math.round(bounds.start + pad + (left + x - bounds.origin) * bounds.slope);
      ctx.drawImage(photo, left + x, y, 1, height - pad * 2, x * 2 + 10, 8, 2, crop.height - 16);
    }
    return crop;
  }

  function quantity(value) {
    const normalized = value.trim().replace(",", ".").replace("−", "-");
    return /^-?\d+(?:\.\d+)?$/.test(normalized) && Number.isFinite(Number(normalized))
      ? Number(normalized) : null;
  }

  function loadEngine() {
    if (loader) return loader;
    loader = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = asset("tesseract.min.js");
      script.onload = () => resolve(window.Tesseract);
      script.onerror = () => { script.remove(); loader = null; reject(new Error("OCR script unavailable")); };
      document.head.append(script);
    });
    return loader;
  }

  async function openWorker() {
    const engine = await loadEngine();
    const workerReady = engine.createWorker("eng", 1, {
      workerPath: asset("worker.min.js"),
      corePath: asset("tesseract-core-lstm.wasm.js"),
      langPath: asset(".").replace(/\/$/, ""),
      workerBlobURL: false
    });
    let timeout;
    try {
      return await Promise.race([workerReady, new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error("OCR startup timed out")), 45000);
      })]);
    } catch (error) {
      workerReady.then(lateWorker => lateWorker.terminate(), () => {});
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  async function scanPages(queue) {
    busy = true;
    controls();
    let worker;
    try {
      for (const [index, page] of queue.entries()) {
        get("Page").value = pages.indexOf(page);
        selectPage();
        status(`Photo ${index + 1} of ${queue.length} · Finding the GAAP table…`);
        // Yield once so the progress text can paint before the image analysis.
        await new Promise(resolve => setTimeout(resolve, 25));
        const grid = window.detectGaapGrid(cx.getImageData(0, 0, photo.width, photo.height));
        if (!grid) {
          status("Could not find the GAAP table. Try a clear, upright photo with the whole table visible.");
          continue;
        }
        status(`Found ${grid.length} rows · Preparing the photo reader…`);
        worker ??= await openWorker();
        const pitch = (grid.at(-1).end - grid[0].end) / (grid.length - 1);
        const rows = [];
        for (const [row, bounds] of grid.entries()) {
          status(`Photo ${index + 1} of ${queue.length} · Reading row ${row + 1} of ${grid.length}…`);
          const itemCrop = rowCrop(bounds, bounds.left - pitch * 20, bounds.left - pitch * .2);
          const stockCrop = rowCrop(bounds, bounds.right + pitch * .9, bounds.right + pitch * 4.6);
          const totalCrop = rowCrop(bounds, bounds.right - pitch * 2.9, bounds.right - pitch * .12);
          const photo = rowCrop(bounds, bounds.right - pitch * 3.2, bounds.right + pitch * 4.6, false).toDataURL("image/jpeg", .9);
          const labelPhoto = itemCrop.toDataURL("image/jpeg", .85);
          const item = await read(worker, itemCrop, "", "7");
          const stock = await readQuantity(worker, stockCrop);
          const total = await readQuantity(worker, totalCrop, true);
          rows.push(makeRow(item, stock, total, photo, labelPhoto));
        }
        page.rows = rows;
        status(`Read ${rows.length} rows. Compare flagged readings with the photo.`);
        renderReview();
      }
      const first = queue.find(page => page.rows);
      if (first) {
        get("Page").value = pages.indexOf(first);
        selectPage();
      }
    } catch (error) {
      console.warn("GAAP photo reading failed", error);
      status("The reader stopped. Try Read again to retry this photo.");
    } finally {
      if (worker) await worker.terminate().catch(() => {});
      busy = false;
      controls();
    }
  }

  function boostContrast(crop, handwriting) {
    const context = crop.getContext("2d");
    const pixels = context.getImageData(0, 0, crop.width, crop.height);
    const levels = new Uint32Array(256);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const gray = Math.round((pixels.data[i] * 3 + pixels.data[i + 1] * 6 + pixels.data[i + 2]) / 10);
      pixels.data[i] = gray;
      if (gray < 250) levels[gray]++;
    }
    const target = levels.reduce((sum, count) => sum + count, 0) * .7;
    let level = 0;
    let seen = 0;
    while (seen < target && level < 255) seen += levels[level++];
    const white = Math.max(65, level - (handwriting ? 64 : 8));
    for (let i = 0; i < pixels.data.length; i += 4) {
      const ink = Math.max(0, 255 - (white - pixels.data[i]) * (handwriting ? 7 : 5));
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = Math.min(255, ink);
    }
    context.putImageData(pixels, 0, 0);
  }

  async function readQuantity(worker, crop, handwriting = false) {
    const whitelist = handwriting ? "0123456789.," : "-0123456789.,";
    const enhanced = document.createElement("canvas");
    enhanced.width = crop.width;
    enhanced.height = crop.height;
    enhanced.getContext("2d").drawImage(crop, 0, 0);
    boostContrast(enhanced, handwriting);
    const first = await read(worker, enhanced, whitelist, "8");
    const valid = text => handwriting ? quantity(text) !== null : /^-?\d+[.,]\d{2}$/.test(text);
    if (valid(first.text)) return first;
    const retry = await read(worker, crop, whitelist, "7");
    // Readings recovered only on the second pass still need review.
    return valid(retry.text) ? {...retry, confidence: Math.min(retry.confidence, 70)} : first;
  }

  async function read(worker, crop, whitelist, mode) {
    if (!whitelist) boostContrast(crop, false);
    await worker.setParameters({ tessedit_pageseg_mode: mode, tessedit_char_whitelist: whitelist });
    const { data } = await worker.recognize(crop);
    return { text: data.text.trim(), confidence: data.confidence };
  }

  function makeRow(item, stock, total, photo, labelPhoto) {
    return {
      item: item.text,
      stock: stock.text,
      total: total.text,
      flags: {
        item: !/^\d+\s+\S/.test(item.text) || item.confidence < 75,
        stock: stock.confidence < 85 || !/^-?\d+[.,]\d{2}$/.test(stock.text),
        total: total.confidence < 90
      },
      photo,
      labelPhoto
    };
  }

  get("Scan").addEventListener("click", () => {
    if (!busy && current()) scanPages([current()]);
  });

  function issues(row) {
    const flags = [];
    if (!row.item.trim() || row.flags.item) flags.push("Check item");
    if (quantity(row.stock) === null || row.flags.stock) flags.push("Check printed stock");
    const total = quantity(row.total);
    if (!row.total.trim()) flags.push("Count unread or blank");
    else if (total === null || total < 0 || row.flags.total) flags.push("Check counted total");
    return flags;
  }

  function variance(row) {
    const total = quantity(row.total);
    const stock = quantity(row.stock);
    return total === null || total < 0 || stock === null ? null
      : Number((total - stock).toFixed(6));
  }

  function updateExport() {
    const scanned = pages.filter(page => page.rows);
    const remaining = pages.length - scanned.length;
    get("Export").disabled = !scanned.length;
    get("ExportStatus").textContent = remaining
      ? `${remaining} photo(s) still to read. The download includes scanned pages only.`
      : "";
  }

  function rowInput(row, key, index) {
    const input = document.createElement("input");
    input.value = row[key];
    input.setAttribute("aria-label", `Row ${index + 1} ${{item:"item and unit", stock:"printed stock", total:"counted total"}[key]}`);
    if (key !== "item") input.inputMode = "decimal";
    input.addEventListener("input", () => {
      if (row[key] === input.value) return;
      row[key] = input.value;
      row.flags[key] = false;
      const tr = input.closest("tr");
      updateRow(tr, row);
    });
    return input;
  }

  function updateRow(tr, row) {
    const value = variance(row);
    const flags = issues(row);
    tr.cells[4].textContent = value === null ? "—" : formatter.format(value) + (flags.length ? " *" : "");
    tr.cells[5].querySelector("summary").textContent = flags.join(" · ") || "View photo";
  }

  function renderReview() {
    const page = current();
    get("Review").hidden = !page?.rows;
    get("ReviewRows").replaceChildren();
    page?.rows?.forEach((row, index) => {
      if (get("Flagged").checked && !issues(row).length && !variance(row)) return;
      const tr = get("ReviewRows").insertRow();
      tr.insertCell().textContent = index + 1;
      ["item", "stock", "total"].forEach(key => tr.insertCell().append(rowInput(row, key, index)));
      tr.insertCell();
      const detail = document.createElement("details");
      detail.className = "gaap-source";
      const summary = document.createElement("summary");
      const image = new Image();
      image.src = row.photo;
      image.alt = `Original photo, row ${index + 1}`;
      const confirm = document.createElement("button");
      confirm.type = "button";
      confirm.className = "btn";
      confirm.textContent = "Confirm readings";
      confirm.addEventListener("click", () => {
        for (const key of Object.keys(row.flags)) row.flags[key] = false;
        updateRow(tr, row);
      });
      const labelPhoto = new Image();
      labelPhoto.src = row.labelPhoto;
      labelPhoto.alt = `Printed item and unit, row ${index + 1}`;
      detail.append(summary, labelPhoto, image, confirm);
      tr.insertCell().append(detail);
      updateRow(tr, row);
    });
    updateExport();
  }

  function csv(value) {
    const text = String(value ?? "");
    const safe = typeof value === "string" && /^[\s]*[=+\-@]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  }

  get("Flagged").addEventListener("change", renderReview);
  get("Export").addEventListener("click", () => {
    const records = [["Photo", "Row", "Item and unit", "GAAP stock", "Counted total", "Variance", "Review"]];
    for (const page of pages) {
      page.rows?.forEach((row, i) => records.push([
        page.file.name, i + 1, row.item, quantity(row.stock), quantity(row.total),
        variance(row), issues(row).join("; ")
      ]));
    }
    const contents = records.map(record => record.map(csv).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", contents], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "ou-meul-gaap-photo-variances.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
})();
