(function () {
  "use strict";

  const QUALIFICATIONS = ["10th Pass", "12th Pass", "Diploma / ITI", "Graduate", "Engineering", "Post Graduate", "Other"];
  const CATEGORIES = ["Bank", "Railways", "SSC", "UPSC", "State PSC", "Defence", "Insurance", "Teaching", "Police", "Engineering Services", "PSU"];
  const STATUSES = ["Planning", "Applied", "Admit Card Out", "Appeared", "Result Awaited"];
  const CHIPS = ["All", "Primary Targets", "Applications Open", "10th Pass", "12th Pass", "Diploma / ITI", "Graduate", "Engineering", "Post Graduate"];

  const $ = (id) => document.getElementById(id);
  const state = { exams: [], chip: "All", openId: null, editId: null };

  /* ---------- helpers ---------- */
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const safeUrl = (v) => (/^https?:\/\//i.test(v || "") ? v : "");

  function parseDate(v) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; // local time, no UTC shift
  }

  function daysLeft(v) {
    const d = parseDate(v);
    if (!d) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.round((d - today) / 86400000);
  }

  function fmt(v) {
    const d = parseDate(v);
    return d ? d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "To be announced";
  }

  function countdown(v, pastText) {
    const n = daysLeft(v);
    if (n === null) return "";
    if (n < 0) return `<em class="tag muted">${pastText}</em>`;
    const tone = n <= 7 ? "urgent" : n <= 30 ? "soon" : "ok";
    const text = n === 0 ? "Today" : n === 1 ? "1 day left" : `${n} days left`;
    return `<em class="tag ${tone}">${text}</em>`;
  }

  function isOpen(x) {
    const end = daysLeft(x.applyEnd);
    const start = daysLeft(x.applyStart);
    return end !== null && end >= 0 && (start === null || start <= 0);
  }

  let toastTimer;
  function toast(message, isError) {
    const el = $("toast");
    el.textContent = message;
    el.className = `toast${isError ? " error" : ""}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 4000);
  }

  async function call(action, data = {}) {
    const res = await api(action, { userId: getUserId(), ...data });
    if (res.error === "Invalid action") throw new Error("Backend not updated. Deploy a new Apps Script version.");
    if (!res.success) throw new Error(res.message || "Request failed");
    return res;
  }

  async function busy(btn, label, work) {
    const original = btn.textContent;
    btn.disabled = true;
    btn.textContent = label;
    try {
      await work();
    } catch (err) {
      console.error(err);
      toast(err.message || "Something went wrong", true);
    } finally {
      btn.disabled = false;
      btn.textContent = original;
    }
  }

  /* ---------- load + render ---------- */
  async function loadExams() {
    try {
      state.exams = (await call("getExams")).exams;
      render();
    } catch (err) {
      console.error(err);
      $("examGrid").innerHTML = `<div class="empty"><h3>Couldn't load exams</h3><p>${esc(err.message)}</p><button class="btn primary" data-retry>Retry</button></div>`;
    }
  }

  function visibleExams() {
    const q = $("searchInput").value.trim().toLowerCase();
    const cat = $("categoryFilter").value;
    const sort = $("sortSelect").value;

    const list = state.exams.filter((x) => {
      if (q && !`${x.name} ${x.category} ${x.conductingBody}`.toLowerCase().includes(q)) return false;
      if (cat && x.category.toLowerCase() !== cat.toLowerCase()) return false;
      if (state.chip === "All") return true;
      if (state.chip === "Primary Targets") return x.isPrimary;
      if (state.chip === "Applications Open") return isOpen(x);
      return x.qualification === state.chip;
    });

    // upcoming first, then undated, then past
    const rank = (v) => {
      const n = daysLeft(v);
      return n === null ? 1e6 : n < 0 ? 2e6 - n : n;
    };
    const byName = (a, b) => a.name.localeCompare(b.name);
    const sorters = {
      az: byName,
      za: (a, b) => byName(b, a),
      recent: (a, b) => b.createdAt.localeCompare(a.createdAt),
      examDate: (a, b) => rank(a.examDate) - rank(b.examDate) || byName(a, b),
      deadline: (a, b) => rank(a.applyEnd) - rank(b.applyEnd) || byName(a, b),
    };
    // primary targets are pinned on top, except in pure A-Z / Z-A order
    const pin = sort === "az" || sort === "za" ? () => 0 : (a, b) => b.isPrimary - a.isPrimary;
    return list.sort((a, b) => pin(a, b) || sorters[sort](a, b));
  }

  function renderStats() {
    $("statTotal").textContent = state.exams.length;
    $("statPrimary").textContent = state.exams.filter((x) => x.isPrimary).length;
    $("statOpen").textContent = state.exams.filter(isOpen).length;

    const next = state.exams
      .filter((x) => daysLeft(x.applyEnd) >= 0 && x.applyEnd)
      .sort((a, b) => daysLeft(a.applyEnd) - daysLeft(b.applyEnd))[0];
    $("statNext").textContent = next ? `${next.name} · ${fmt(next.applyEnd)}` : "None";
  }

  function renderFilters() {
    const current = $("categoryFilter").value;
    const all = [...new Set([...CATEGORIES, ...state.exams.map((x) => x.category).filter(Boolean)])];
    $("categoryFilter").innerHTML = `<option value="">All categories</option>` +
      all.map((c) => `<option>${esc(c)}</option>`).join("");
    $("categoryFilter").value = current;
    $("categoryList").innerHTML = all.map((c) => `<option value="${esc(c)}"></option>`).join("");
    $("chips").innerHTML = CHIPS.map((c) =>
      `<button class="chip${c === state.chip ? " active" : ""}" data-chip="${esc(c)}">${esc(c)}</button>`).join("");
  }

  function renderGrid() {
    const list = visibleExams();
    if (!list.length) {
      $("examGrid").innerHTML = state.exams.length
        ? `<div class="empty"><h3>No matching exams</h3><p>Try a different search or filter.</p></div>`
        : `<div class="empty"><h3>No exams yet</h3><p>Click “Add Exam” to track your first one.</p></div>`;
      return;
    }
    $("examGrid").innerHTML = list.map((x) => `
      <article class="exam-card${x.isPrimary ? " primary-target" : ""}" data-id="${esc(x.examId)}" tabindex="0">
        <div class="card-top">
          <span class="badge">${esc(x.category)}</span>
          <button class="star${x.isPrimary ? " on" : ""}" data-star title="${x.isPrimary ? "Remove from" : "Set as"} Primary Target" aria-label="Toggle primary target">${x.isPrimary ? "★" : "☆"}</button>
        </div>
        <h3>${esc(x.name)}</h3>
        <p class="sub">${esc(x.qualification)}${x.conductingBody ? " · " + esc(x.conductingBody) : ""}</p>
        <div class="date-row"><span>Apply by</span><b>${fmt(x.applyEnd)}</b>${countdown(x.applyEnd, "Closed")}</div>
        <div class="date-row"><span>Exam on</span><b>${fmt(x.examDate)}</b>${countdown(x.examDate, "Over")}</div>
        <div class="card-foot">${esc(x.status || "Planning")}</div>
      </article>`).join("");
  }

  function render() {
    renderStats();
    renderFilters();
    renderGrid();
  }

  /* ---------- modals ---------- */
  function openModal(id) {
    $(id).classList.remove("hidden");
    document.body.classList.add("no-scroll");
  }

  function closeModal(id) {
    $(id).classList.add("hidden");
    if (!document.querySelector(".modal:not(.hidden)")) document.body.classList.remove("no-scroll");
  }

  const findExam = (id) => state.exams.find((x) => x.examId === id);

  function openForm(exam) {
    const form = $("examForm");
    form.reset();
    state.editId = exam ? exam.examId : null;
    $("formTitle").textContent = exam ? "Update Exam" : "Add Exam";
    $("formError").textContent = "";
    if (exam) {
      [...form.elements].forEach((el) => {
        if (el.name) el.value = exam[el.name] || (el.name === "status" ? STATUSES[0] : "");
      });
    }
    openModal("formModal");
    form.elements.name.focus();
  }

  function youtubeId(url) {
    const m = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/.exec(url || "");
    return m ? m[1] : null;
  }

  function detailRows(x) {
    return [
      ["Category", x.category], ["Qualification", x.qualification],
      ["Conducting body", x.conductingBody], ["My status", x.status || "Planning"],
      ["Vacancies", x.vacancies], ["Age limit", x.ageLimit], ["Application fee", x.fee],
    ];
  }

  function openDetails(id) {
    const x = findExam(id);
    if (!x) return;
    state.openId = id;

    const video = youtubeId(x.youtubeLink);
    const links = [["▶ YouTube", x.youtubeLink], ["📄 Exam details", x.detailsLink], ["📝 Apply online", x.applyLink]]
      .filter(([, url]) => safeUrl(url))
      .map(([label, url]) => `<a class="btn ghost" href="${esc(url)}" target="_blank" rel="noopener">${label}</a>`)
      .join("");

    $("detailTitle").textContent = `${x.isPrimary ? "★ " : ""}${x.name}`;
    $("primaryBtn").textContent = x.isPrimary ? "★ Remove Target" : "☆ Set as Primary Target";
    $("detailBody").innerHTML = `
      <div class="timeline">
        <div><span>Application opens</span><b>${fmt(x.applyStart)}</b></div>
        <div><span>Application closes</span><b>${fmt(x.applyEnd)}</b>${countdown(x.applyEnd, "Closed")}</div>
        <div><span>Exam date</span><b>${fmt(x.examDate)}</b>${countdown(x.examDate, "Over")}</div>
      </div>
      <dl class="facts">${detailRows(x).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v || "—")}</dd></div>`).join("")}</dl>
      ${links ? `<div class="links">${links}</div>` : ""}
      ${video ? `<iframe class="video" src="https://www.youtube.com/embed/${video}" title="Exam video" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>` : ""}
      ${x.notes ? `<h4>Notes</h4><p class="notes">${esc(x.notes)}</p>` : ""}`;
    openModal("detailModal");
  }

  function closeDetails() {
    $("detailBody").innerHTML = ""; // stops the video
    closeModal("detailModal");
  }

  /* ---------- actions ---------- */
  async function saveExam(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData($("examForm")));
    Object.keys(data).forEach((k) => (data[k] = data[k].trim()));

    let error = "";
    if (!data.name || !data.category) error = "Name and category can't be blank.";
    else if (data.applyStart && data.applyEnd && data.applyEnd < data.applyStart) error = "Application last date is before the start date.";
    else if (["youtubeLink", "detailsLink", "applyLink"].some((k) => data[k] && !safeUrl(data[k]))) error = "Links must start with http:// or https://";
    $("formError").textContent = error;
    if (error) return;

    if (state.editId) data.examId = state.editId;

    await busy($("saveExamBtn"), "Saving…", async () => {
      const { examId } = await call("saveExam", data);
      const wasEdit = Boolean(state.editId);
      closeModal("formModal");
      await loadExams();
      if (wasEdit) openDetails(examId);
      toast(wasEdit ? "Exam updated" : "Exam added");
    });
  }

  const pendingStars = new Set();
  async function togglePrimary(id) {
    const x = findExam(id);
    if (!x || pendingStars.has(id)) return;
    pendingStars.add(id);
    const next = !x.isPrimary;
    x.isPrimary = next; // update the screen first
    render();
    if (state.openId === id && !$("detailModal").classList.contains("hidden")) openDetails(id);
    try {
      await call("setPrimaryExam", { examId: id, isPrimary: next });
      toast(next ? "Set as Primary Target" : "Removed from Primary Targets");
    } catch (err) {
      x.isPrimary = !next;
      render();
      if (state.openId === id && !$("detailModal").classList.contains("hidden")) openDetails(id);
      toast(err.message, true);
    } finally {
      pendingStars.delete(id);
    }
  }

  async function removeExam() {
    const x = findExam(state.openId);
    if (!x || !confirm(`Delete "${x.name}"? This can't be undone.`)) return;
    await busy($("deleteBtn"), "Deleting…", async () => {
      await call("deleteExam", { examId: x.examId });
      state.exams = state.exams.filter((e) => e.examId !== x.examId);
      closeDetails();
      render();
      toast("Exam deleted");
    });
  }

  // Prints a clean sheet from a hidden frame; choose "Save as PDF" in the dialog
  function downloadExam() {
    const x = findExam(state.openId);
    if (!x) return;
    const rows = [
      ["Application opens", fmt(x.applyStart)], ["Application closes", fmt(x.applyEnd)], ["Exam date", fmt(x.examDate)],
      ...detailRows(x),
      ["YouTube", x.youtubeLink], ["Exam details", x.detailsLink], ["Apply online", x.applyLink],
    ];
    const html = `<!DOCTYPE html><meta charset="utf-8"><title>${esc(x.name)}</title>
      <style>body{font-family:'Segoe UI',sans-serif;color:#111;padding:24px}h1{border-bottom:3px solid #22c55e;padding-bottom:8px}
      table{width:100%;border-collapse:collapse}td{border:1px solid #ddd;padding:8px;vertical-align:top;word-break:break-word}
      td:first-child{width:32%;font-weight:600;background:#f8fafc}p{white-space:pre-wrap}</style>
      <h1>${esc(x.name)}${x.isPrimary ? " ★ Primary Target" : ""}</h1>
      <table>${rows.map(([k, v]) => `<tr><td>${k}</td><td>${esc(v || "—")}</td></tr>`).join("")}</table>
      ${x.notes ? `<h3>Notes</h3><p>${esc(x.notes)}</p>` : ""}`;

    document.getElementById("printFrame")?.remove();
    const frame = document.createElement("iframe");
    frame.id = "printFrame";
    frame.style.cssText = "position:fixed;width:0;height:0;border:0";
    frame.onload = () => {
      frame.contentWindow.focus();
      frame.contentWindow.print();
    };
    frame.srcdoc = html;
    document.body.appendChild(frame);
  }

  /* ---------- events ---------- */
  function init() {
    if (!getUserId()) return logout();

    const options = (list) => list.map((v) => `<option>${v}</option>`).join("");
    const form = $("examForm");
    form.elements.qualification.innerHTML = `<option value="">Select…</option>` + options(QUALIFICATIONS);
    form.elements.status.innerHTML = options(STATUSES);
    renderFilters();
    $("examGrid").innerHTML = `<div class="empty"><div class="spinner"></div><p>Loading exams…</p></div>`;

    $("addExamBtn").onclick = () => openForm();
    form.addEventListener("submit", saveExam);
    $("searchInput").addEventListener("input", renderGrid);
    $("categoryFilter").onchange = renderGrid;
    $("sortSelect").onchange = renderGrid;

    $("chips").onclick = (e) => {
      const chip = e.target.closest("[data-chip]");
      if (!chip) return;
      state.chip = chip.dataset.chip;
      renderFilters();
      renderGrid();
    };

    $("examGrid").onclick = (e) => {
      if (e.target.closest("[data-retry]")) return loadExams();
      const card = e.target.closest(".exam-card");
      if (!card) return;
      if (e.target.closest("[data-star]")) return togglePrimary(card.dataset.id);
      openDetails(card.dataset.id);
    };
    $("examGrid").onkeydown = (e) => {
      if (e.key === "Enter" && e.target.classList.contains("exam-card")) openDetails(e.target.dataset.id);
    };

    $("primaryBtn").onclick = () => togglePrimary(state.openId);
    $("deleteBtn").onclick = removeExam;
    $("downloadBtn").onclick = downloadExam;
    $("updateBtn").onclick = () => {
      const x = findExam(state.openId);
      closeDetails();
      openForm(x);
    };

    const close = (modal) => (modal.id === "detailModal" ? closeDetails() : closeModal(modal.id));
    document.querySelectorAll(".modal").forEach((modal) => {
      modal.addEventListener("click", (e) => {
        // the form ignores backdrop clicks so typed data isn't lost
        if (e.target.closest("[data-close]") || (e.target === modal && modal.id === "detailModal")) close(modal);
      });
    });
    document.addEventListener("keydown", (e) => {
      const open = document.querySelector(".modal:not(.hidden)");
      if (e.key === "Escape" && open) close(open);
    });

    loadExams();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
