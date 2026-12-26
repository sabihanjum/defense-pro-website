const loginView = document.querySelector("#login-view");
const appView = document.querySelector("#app-view");
const loginForm = document.querySelector("#login-form");
const loginError = document.querySelector("#login-error");
const loginSubmit = document.querySelector("#login-submit");
const adminUserLabel = document.querySelector("#admin-user-label");
const refreshBtn = document.querySelector("#refresh-btn");
const logoutBtn = document.querySelector("#logout-btn");
const filterSearch = document.querySelector("#filter-search");
const filterStatus = document.querySelector("#filter-status");
const filterInterest = document.querySelector("#filter-interest");
const enquiriesList = document.querySelector("#enquiries-list");
const emptyState = document.querySelector("#empty-state");
const toastEl = document.querySelector("#dash-toast");

let toastTimer = null;

function showToast(msg, isError = false) {
  toastEl.textContent = msg;
  toastEl.classList.toggle("is-error", isError);
  toastEl.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.hidden = true;
  }, 3600);
}

function formatDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function showLogin() {
  appView.hidden = true;
  loginView.hidden = false;
}

function showApp(username) {
  adminUserLabel.textContent = username || "admin";
  loginView.hidden = true;
  appView.hidden = false;
}

async function checkSession() {
  try {
    const res = await fetch("/api/admin/session", { credentials: "same-origin" });
    const data = await res.json();
    if (data.authenticated) {
      showApp(data.username);
      await loadEnquiries();
    } else {
      showLogin();
    }
  } catch {
    showLogin();
  }
}

async function loadEnquiries() {
  const params = new URLSearchParams();
  if (filterSearch.value.trim()) params.set("q", filterSearch.value.trim());
  if (filterStatus.value) params.set("status", filterStatus.value);
  if (filterInterest.value) params.set("interest", filterInterest.value);

  try {
    const res = await fetch(`/api/enquiries?${params.toString()}`, { credentials: "same-origin" });
    if (res.status === 401) {
      showLogin();
      return;
    }
    const data = await res.json();
    if (!data.ok) {
      showToast(data.error || "Could not load enquiries.", true);
      return;
    }
    renderCounts(data.counts || {});
    renderEnquiries(data.enquiries || []);
  } catch {
    showToast("Network error while loading enquiries.", true);
  }
}

function renderCounts(counts) {
  document.querySelector("#stat-total").textContent = counts.total ?? 0;
  document.querySelector("#stat-new").textContent = counts.new ?? 0;
  document.querySelector("#stat-contacted").textContent = counts.contacted ?? 0;
  document.querySelector("#stat-scheduled").textContent = counts.scheduled ?? 0;
  document.querySelector("#stat-completed").textContent = counts.completed ?? 0;
}

function renderEnquiries(items) {
  enquiriesList.innerHTML = "";
  emptyState.hidden = items.length > 0;
  items.forEach((item) => enquiriesList.append(buildCard(item)));
}

function buildCard(item) {
  const card = el("article", "enq-card");

  const head = el("div", "enq-head");
  const idGroup = el("div", "enq-id-group");
  idGroup.append(
    el("span", "enq-ref", item.reference),
    el("span", `status-badge status-${item.status}`, item.status),
    el("span", "enq-cat", item.interest)
  );
  if (item.service_detail) {
    idGroup.append(el("span", "enq-service", `· ${item.service_detail}`));
  }
  head.append(idGroup, el("span", "enq-date", formatDate(item.created_at)));

  const body = el("div", "enq-body");
  const info = el("div");
  info.append(el("h2", "enq-name", item.name));

  const contact = el("div", "enq-contact");
  const phoneLink = el("a", "", item.phone);
  phoneLink.href = `tel:${item.phone.replace(/[^+\d]/g, "")}`;
  contact.append(phoneLink);
  if (item.email) {
    const emailLink = el("a", "", item.email);
    emailLink.href = `mailto:${item.email}`;
    contact.append(emailLink);
  }
  info.append(contact);

  if (item.message) {
    info.append(el("p", "enq-message", item.message));
  }
  if (item.source_page) {
    info.append(el("div", "enq-meta", `Source: ${item.source_page}`));
  }

  const controls = el("div", "enq-controls");
  const statusLabel = el("label", "", "Status");
  const statusSelect = el("select");
  ["new", "contacted", "scheduled", "completed", "archived"].forEach((s) => {
    const opt = el("option", "", s.charAt(0).toUpperCase() + s.slice(1));
    opt.value = s;
    if (s === item.status) opt.selected = true;
    statusSelect.append(opt);
  });
  statusSelect.addEventListener("change", async () => {
    await updateEnquiry(item.id, { status: statusSelect.value }, `Updated ${item.reference} to ${statusSelect.value}.`);
  });

  const notesLabel = el("label", "", "Internal notes");
  const notesArea = el("textarea");
  notesArea.placeholder = "Add callback time, vehicle model, quote sent, etc.";
  notesArea.value = item.notes || "";

  const btnRow = el("div", "enq-control-row");
  const saveNoteBtn = el("button", "btn btn-ghost", "Save note");
  saveNoteBtn.type = "button";
  saveNoteBtn.addEventListener("click", async () => {
    saveNoteBtn.disabled = true;
    await updateEnquiry(item.id, { notes: notesArea.value }, `Saved notes for ${item.reference}.`);
    saveNoteBtn.disabled = false;
  });

  const deleteBtn = el("button", "btn btn-danger", "Delete");
  deleteBtn.type = "button";
  deleteBtn.addEventListener("click", async () => {
    if (!window.confirm(`Delete enquiry ${item.reference} from ${item.name}?`)) return;
    await deleteEnquiry(item.id, item.reference);
  });

  btnRow.append(saveNoteBtn, deleteBtn);
  controls.append(statusLabel, statusSelect, notesLabel, notesArea, btnRow);

  body.append(info, controls);
  card.append(head, body);
  return card;
}

async function updateEnquiry(id, payload, successMessage) {
  try {
    const res = await fetch(`/api/enquiries/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(payload)
    });
    if (res.status === 401) {
      showLogin();
      return;
    }
    const data = await res.json();
    if (!data.ok) {
      showToast(data.error || "Update failed.", true);
      return;
    }
    showToast(successMessage);
    await loadEnquiries();
  } catch {
    showToast("Network error while updating enquiry.", true);
  }
}

async function deleteEnquiry(id, reference) {
  try {
    const res = await fetch(`/api/enquiries/${id}`, {
      method: "DELETE",
      credentials: "same-origin"
    });
    if (res.status === 401) {
      showLogin();
      return;
    }
    const data = await res.json();
    if (!data.ok) {
      showToast(data.error || "Delete failed.", true);
      return;
    }
    showToast(`Deleted ${reference}.`);
    await loadEnquiries();
  } catch {
    showToast("Network error while deleting enquiry.", true);
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginError.textContent = "";
  const username = document.querySelector("#login-username").value.trim();
  const password = document.querySelector("#login-password").value;
  if (!username || !password) {
    loginError.textContent = "Please enter both username and password.";
    return;
  }
  loginSubmit.disabled = true;
  try {
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ username, password })
    });
    const data = await res.json();
    if (!data.ok) {
      loginError.textContent = data.error || "Sign in failed.";
      return;
    }
    loginForm.reset();
    showApp(data.username);
    await loadEnquiries();
  } catch {
    loginError.textContent =
      window.location.protocol === "file:"
        ? "Please open http://127.0.0.1:8000/admin.html (not a local file) while python server.py is running."
        : "Could not reach server. Make sure python server.py is running at http://127.0.0.1:8000 and try again.";
  } finally {
    loginSubmit.disabled = false;
  }
});

logoutBtn.addEventListener("click", async () => {
  await fetch("/api/admin/logout", { method: "POST", credentials: "same-origin" });
  showLogin();
});

refreshBtn.addEventListener("click", loadEnquiries);

let searchTimer = null;
filterSearch.addEventListener("input", () => {
  window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(loadEnquiries, 220);
});
filterStatus.addEventListener("change", loadEnquiries);
filterInterest.addEventListener("change", loadEnquiries);

checkSession();
