// =====================================================================
// dashboard.js – draws the dashboard and reacts to clicks.
// Uses: auth.js (login check), utils.js (helpers), api.js (Supabase calls)
// =====================================================================


// ---------- STATE: what the page remembers right now ----------
let currentUser = null;     // the logged-in user
let products = [];          // ALL products of this user (loaded once, then filtered here)
let filterCategory = "all"; // chosen in the sidebar
let filterStatus = "all";   // chosen in the dropdown / count boxes
let searchText = "";        // typed in the search bar
let openProduct = null;     // product shown in the details panel
let editingProduct = null;  // product being edited in the modal (null = adding new)
let bannerClosed = false;   // user clicked × on the warning banner

// Short helper so we can write $("id") instead of document.getElementById("id")
const $ = (id) => document.getElementById(id);


// =====================================================================
// 1. START
// =====================================================================
async function startDashboard() {
  currentUser = await requireLogin();  // not logged in? → back to login page
  if (!currentUser) return;
  $("user-email").textContent = currentUser.email;

  buildCategoryMenus();
  setupEvents();
  await loadProducts();
}

// Load products from Supabase, then redraw everything
async function loadProducts() {
  try {
    products = await fetchProducts();
  } catch (error) {
    showToast("Could not load products: " + error.message, "error");
    products = [];
  }
  renderAll();

  // If the details panel is open, refresh it with the new data
  if (openProduct) {
    const fresh = products.find((p) => p.id === openProduct.id);
    if (fresh) fillDetails(fresh); else closeDetails();
  }
}

function renderAll() {
  renderSidebar();
  renderSummary();
  renderAlerts();
  renderList();
}


// =====================================================================
// 2. SIDEBAR + CATEGORY DROPDOWN
// =====================================================================
function buildCategoryMenus() {
  // Category <select> in the add/edit form
  $("p-category").innerHTML =
    `<option value="">Choose…</option>` +
    CATEGORIES.map((c) => `<option value="${c.name}">${c.icon} ${c.name}</option>`).join("");
}

// Sidebar buttons, with how many products are in each category
function renderSidebar() {
  const items = [{ name: "all", label: "All products", icon: "📦" }]
    .concat(CATEGORIES.map((c) => ({ name: c.name, label: c.name, icon: c.icon })));

  $("category-nav").innerHTML = items.map((item) => {
    const count = item.name === "all"
      ? products.length
      : products.filter((p) => p.category === item.name).length;
    const activeClass = item.name === filterCategory ? "active" : "";
    return `
      <button class="cat-btn ${activeClass}" data-category="${item.name}">
        <span class="cat-icon">${item.icon}</span>
        <span class="cat-label">${item.label}</span>
        <span class="cat-count">${count}</span>
      </button>`;
  }).join("");
}


// =====================================================================
// 3. SUMMARY CARDS
// =====================================================================
function renderSummary() {
  // Count how many products have each status
  const counts = { active: 0, expiring: 0, expired: 0 };
  products.forEach((p) => counts[getStatus(p)]++);

  $("count-active").textContent = counts.active;
  $("count-expiring").textContent = counts.expiring;
  $("count-expired").textContent = counts.expired;

  // (a) Progress ring: % of products still under warranty
  const total = products.length;
  const covered = counts.active + counts.expiring;
  const percent = total === 0 ? 0 : Math.round((covered / total) * 100);
  $("ring-percent").textContent = percent + "%";

  // The ring is an SVG circle. Its border is a dashed line as long as the
  // circle; "dashoffset" hides part of it, so only <percent>% is drawn.
  const circumference = 2 * Math.PI * 52; // 52 = radius in the HTML
  const ring = $("ring-value");
  ring.style.strokeDasharray = circumference;
  ring.style.strokeDashoffset = circumference * (1 - percent / 100);

  // (b) Pay attention: the 2 not-yet-expired products expiring soonest
  //     (products are already sorted by expiry date)
  const soonest = products.filter((p) => getStatus(p) !== "expired").slice(0, 2);
  if (soonest.length === 0) {
    $("attention-list").innerHTML = `<p class="muted">Nothing to worry about 🎉</p>`;
  } else {
    $("attention-list").innerHTML = soonest.map((p) => `
      <button class="attention-item" data-id="${p.id}">
        <span class="cat-icon">${categoryIcon(p.category)}</span>
        <span class="attention-text">
          <strong>${escapeHtml(p.name)}</strong>
          <small>${daysText(p.expiry_date)}</small>
        </span>
        <span class="tag tag-${getStatus(p)}">${STATUS_LABELS[getStatus(p)]}</span>
      </button>`).join("");
  }
}


// =====================================================================
// 4. IN-APP ALERTS (bell count + banner)
// =====================================================================
function renderAlerts() {
  const expiring = products.filter((p) => getStatus(p) === "expiring");

  // Bell number
  const bell = $("bell-count");
  bell.textContent = expiring.length;
  bell.classList.toggle("hidden", expiring.length === 0);

  // Banner at the top
  const banner = $("alert-banner");
  if (expiring.length === 0 || bannerClosed) {
    banner.classList.add("hidden");
    return;
  }
  const names = expiring.slice(0, 3).map((p) => escapeHtml(p.name)).join(", ");
  const more = expiring.length > 3 ? ` and ${expiring.length - 3} more` : "";
  const word = expiring.length === 1 ? "product expires" : "products expire";
  $("banner-text").innerHTML =
    `⏰ <strong>${expiring.length} ${word} within ${EXPIRING_DAYS} days:</strong> ${names}${more}`;
  banner.classList.remove("hidden");
}


// =====================================================================
// 5. PRODUCT LIST (with search + filters)
// =====================================================================
function getFilteredProducts() {
  const text = searchText.toLowerCase();
  return products.filter((p) => {
    const matchCategory = filterCategory === "all" || p.category === filterCategory;
    const matchStatus = filterStatus === "all" || getStatus(p) === filterStatus;
    const matchSearch = text === "" ||
      p.name.toLowerCase().includes(text) ||
      (p.brand || "").toLowerCase().includes(text);
    return matchCategory && matchStatus && matchSearch;
  });
}

function renderList() {
  const list = getFilteredProducts();
  $("list-title").textContent = filterCategory === "all" ? "All products" : filterCategory;

  // Empty state: no products at all, OR none match the filters
  const isEmpty = list.length === 0;
  $("empty-state").classList.toggle("hidden", !isEmpty);
  document.querySelector(".row-head").classList.toggle("hidden", isEmpty);
  if (products.length === 0) {
    $("empty-text").textContent = "You have no products yet. Add one to start tracking its warranty!";
    $("empty-add-btn").classList.remove("hidden");
  } else {
    $("empty-text").textContent = "No products match your search or filters.";
    $("empty-add-btn").classList.add("hidden");
  }

  // One clickable row per product. escapeHtml() keeps user text safe.
  $("product-list").innerHTML = list.map((p) => {
    const status = getStatus(p);
    return `
      <button class="product-row" data-id="${p.id}">
        <span class="cat-icon" title="${escapeHtml(p.category)}">${categoryIcon(p.category)}</span>
        <span class="row-name">
          <strong>${escapeHtml(p.name)}</strong>
          <small>${escapeHtml(p.brand || "")}</small>
        </span>
        <span class="row-date">${formatDate(p.expiry_date)}</span>
        <span><span class="tag tag-${status}">${STATUS_LABELS[status]}</span></span>
      </button>`;
  }).join("");
}


// =====================================================================
// 6. DETAILS PANEL
// =====================================================================
function openDetails(id) {
  const product = products.find((p) => p.id === id);
  if (!product) return;
  fillDetails(product);
  $("details").classList.add("open");
  $("details").setAttribute("aria-hidden", "false");
  $("overlay").classList.add("show");
}

function closeDetails() {
  openProduct = null;
  $("details").classList.remove("open");
  $("details").setAttribute("aria-hidden", "true");
  $("overlay").classList.remove("show");
}

// Put one product's information into the panel
function fillDetails(product) {
  const isNewProduct = !openProduct || openProduct.id !== product.id;
  openProduct = product;
  const status = getStatus(product);

  $("d-name").textContent = product.name;
  $("d-tag").className = "tag tag-" + status;
  $("d-tag").textContent = STATUS_LABELS[status] + " · " + daysText(product.expiry_date);

  // Label/value pairs. escapeHtml() keeps user text safe.
  const rows = [
    ["Brand", product.brand || "—"],
    ["Category", `${categoryIcon(product.category)} ${product.category || "—"}`],
    ["Purchase date", formatDate(product.purchase_date)],
    ["Warranty", product.warranty_months + " months"],
    ["Expiry date", formatDate(product.expiry_date)],
    ["Price", formatMoney(product.price)],
    ["Shop", product.shop_name || "—"],
  ];
  $("d-info").innerHTML = rows
    .map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`)
    .join("");

  $("d-alerts").checked = product.alerts_on;

  showReceipt(product);
  if (isNewProduct) {
    // Reset the service form and load this product's services
    $("service-form").reset();
    $("s-date").value = todayISO();
    $("s-date").max = todayISO();
    $("service-message").textContent = "";
    loadServices(product.id);
  }
}

// Show the receipt image / PDF link using a temporary signed URL
async function showReceipt(product) {
  const box = $("d-receipt");
  if (!product.receipt_url) {
    box.innerHTML = `<p class="muted">No receipt uploaded yet.</p>`;
    return;
  }
  box.innerHTML = `<p class="muted">Loading receipt…</p>`;
  try {
    const link = await getReceiptLink(product.receipt_url);
    if (openProduct?.id !== product.id) return; // user already opened another product

    if (product.receipt_url.toLowerCase().endsWith(".pdf")) {
      box.innerHTML = `<a class="btn btn-outline btn-small" href="${link}" target="_blank" rel="noopener">📄 Open PDF receipt</a>`;
    } else {
      box.innerHTML = `<a href="${link}" target="_blank" rel="noopener">
                         <img src="${link}" alt="Receipt for ${escapeHtml(product.name)}">
                       </a>`;
    }
  } catch (error) {
    box.innerHTML = `<p class="message error">Could not load receipt: ${escapeHtml(error.message)}</p>`;
  }
}


// =====================================================================
// 7. SERVICE RECORDS (inside the details panel)
// =====================================================================
async function loadServices(productId) {
  $("d-services").innerHTML = `<li class="muted">Loading…</li>`;
  try {
    const services = await fetchServices(productId);
    if (openProduct?.id !== productId) return;
    renderServices(services);
  } catch (error) {
    $("d-services").innerHTML = `<li class="message error">${escapeHtml(error.message)}</li>`;
  }
}

function renderServices(services) {
  // Total cost = add up every record's cost
  const total = services.reduce((sum, s) => sum + Number(s.cost || 0), 0);
  $("d-service-total").textContent = formatMoney(total);

  if (services.length === 0) {
    $("d-services").innerHTML = `<li class="muted">No service records yet.</li>`;
    return;
  }
  $("d-services").innerHTML = services.map((s) => `
    <li class="service-item">
      <div>
        <strong>${escapeHtml(s.issue)}</strong>
        <small>${formatDate(s.service_date)} · ${formatMoney(s.cost)}</small>
        ${s.notes ? `<p>${escapeHtml(s.notes)}</p>` : ""}
      </div>
      <button class="icon-btn delete-service" data-id="${s.id}" aria-label="Delete service record">🗑</button>
    </li>`).join("");
}

async function handleAddService(event) {
  event.preventDefault();
  const msg = $("service-message");
  const values = {
    product_id: openProduct.id,
    service_date: $("s-date").value,
    issue: $("s-issue").value.trim(),
    cost: $("s-cost").value === "" ? 0 : Number($("s-cost").value),
    notes: $("s-notes").value.trim() || null,
  };

  // Validation
  if (!values.service_date) return showFormError(msg, "Please choose the service date.");
  if (values.service_date > todayISO()) return showFormError(msg, "Service date can't be in the future.");
  if (!values.issue) return showFormError(msg, "Please describe the issue.");
  if (values.cost < 0) return showFormError(msg, "Cost can't be negative.");

  try {
    await addService(values);
    $("service-form").reset();
    $("s-date").value = todayISO();
    msg.textContent = "";
    showToast("Service record added");
    loadServices(openProduct.id);
  } catch (error) {
    showFormError(msg, error.message);
  }
}

async function handleDeleteService(id) {
  if (!confirm("Delete this service record?")) return;
  try {
    await deleteService(id);
    showToast("Service record deleted");
    loadServices(openProduct.id);
  } catch (error) {
    showToast(error.message, "error");
  }
}


// =====================================================================
// 8. ADD / EDIT PRODUCT MODAL
// =====================================================================
function openModal(product = null) {
  editingProduct = product;           // null = add, otherwise = edit
  $("product-form").reset();
  $("form-message").textContent = "";
  $("modal-title").textContent = product ? "Edit product" : "Add product";
  $("p-purchase").max = todayISO();   // can't buy something in the future

  if (product) {
    // Fill the form with the current values
    $("p-name").value = product.name;
    $("p-brand").value = product.brand || "";
    $("p-category").value = product.category || "";
    $("p-purchase").value = product.purchase_date;
    $("p-warranty").value = product.warranty_months;
    $("p-price").value = product.price ?? "";
    $("p-shop").value = product.shop_name || "";
  }
  updateExpiryPreview();
  $("product-modal").classList.remove("hidden");
  $("p-name").focus();
}

function closeModal() {
  $("product-modal").classList.add("hidden");
  editingProduct = null;
}

// Expiry date = purchase date + warranty months (shown live while typing)
function updateExpiryPreview() {
  const purchase = $("p-purchase").value;
  const months = parseInt($("p-warranty").value, 10);
  $("p-expiry").textContent =
    purchase && months >= 0 ? formatDate(addMonths(purchase, months)) : "—";
}

// Read the form into an object that matches the database columns
function readProductForm() {
  return {
    name: $("p-name").value.trim(),
    brand: $("p-brand").value.trim() || null,
    category: $("p-category").value,
    purchase_date: $("p-purchase").value,
    warranty_months: $("p-warranty").value === "" ? NaN : Number($("p-warranty").value),
    price: $("p-price").value === "" ? null : Number($("p-price").value),
    shop_name: $("p-shop").value.trim() || null,
  };
}

// Returns an error message, or "" if everything is fine
function validateProduct(v, file) {
  if (!v.name) return "Please enter the product name.";
  if (!v.category) return "Please choose a category.";
  if (!v.purchase_date) return "Please choose the purchase date.";
  if (v.purchase_date > todayISO()) return "Purchase date can't be in the future.";
  if (!Number.isInteger(v.warranty_months) || v.warranty_months < 0 || v.warranty_months > 240)
    return "Warranty must be a whole number of months between 0 and 240.";
  if (v.price !== null && (isNaN(v.price) || v.price < 0)) return "Price can't be negative.";
  if (file) return checkReceiptFile(file);
  return "";
}

async function handleSaveProduct(event) {
  event.preventDefault();
  const msg = $("form-message");
  const values = readProductForm();
  const file = $("p-receipt").files[0];

  const error = validateProduct(values, file);
  if (error) return showFormError(msg, error);

  // Disable the button so the user can't click twice
  const saveBtn = $("save-btn");
  saveBtn.disabled = true;
  saveBtn.textContent = "Saving…";

  try {
    // 1. Save the product row
    const saved = editingProduct
      ? await updateProduct(editingProduct.id, values)
      : await createProduct(values);

    // 2. Upload the receipt (if one was chosen)
    if (file) {
      try {
        await uploadReceipt(saved, file);
      } catch (uploadError) {
        showToast("Product saved, but receipt upload failed: " + uploadError.message, "error");
      }
    }

    showToast(editingProduct ? "Product updated" : "Product added");
    closeModal();
    await loadProducts();
  } catch (saveError) {
    showFormError(msg, saveError.message);
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = "Save product";
  }
}

function showFormError(box, text) {
  box.textContent = text;
  box.className = "message error";
}


// =====================================================================
// 9. DELETE PRODUCT, ALERTS TOGGLE, RECEIPT UPLOAD (from the panel)
// =====================================================================
async function handleDeleteProduct() {
  const ok = confirm(`Delete "${openProduct.name}"?\nIts receipt and service records will also be deleted.`);
  if (!ok) return;
  try {
    await deleteProduct(openProduct);
    closeDetails();
    showToast("Product deleted");
    await loadProducts();
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function handleAlertsToggle() {
  const isOn = $("d-alerts").checked;
  try {
    await setAlerts(openProduct.id, isOn);
    openProduct.alerts_on = isOn;
    showToast(isOn ? "Email reminders ON" : "Email reminders OFF");
  } catch (error) {
    $("d-alerts").checked = !isOn; // put the switch back
    showToast(error.message, "error");
  }
}

async function handleReceiptUpload(event) {
  const file = event.target.files[0];
  event.target.value = ""; // allow choosing the same file again later
  if (!file) return;

  const error = checkReceiptFile(file);
  if (error) return showToast(error, "error");

  $("d-receipt").innerHTML = `<p class="muted">Uploading…</p>`;
  try {
    await uploadReceipt(openProduct, file);
    showToast("Receipt uploaded");
    await loadProducts(); // refreshes the panel too
  } catch (uploadError) {
    showToast("Upload failed: " + uploadError.message, "error");
    showReceipt(openProduct);
  }
}


// =====================================================================
// 10. MOBILE MENU
// =====================================================================
function toggleMenu(open) {
  $("sidebar").classList.toggle("open", open);
  $("overlay").classList.toggle("show", open);
}


// =====================================================================
// 11. CONNECT BUTTONS TO FUNCTIONS
// =====================================================================
function setupEvents() {
  $("logout-btn").addEventListener("click", handleLogout);

  // Add buttons
  $("add-btn").addEventListener("click", () => openModal());
  $("empty-add-btn").addEventListener("click", () => openModal());

  // Search: filter while typing
  $("search").addEventListener("input", (e) => {
    searchText = e.target.value.trim();
    renderList();
  });

  // Status dropdown
  $("status-filter").addEventListener("change", (e) => {
    filterStatus = e.target.value;
    renderList();
  });

  // Count boxes and bell set the status filter
  document.querySelectorAll(".count-box").forEach((box) =>
    box.addEventListener("click", () => setStatusFilter(box.dataset.status)));
  $("bell-btn").addEventListener("click", () => setStatusFilter("expiring"));

  // Sidebar categories ("event delegation": one listener for all buttons)
  $("category-nav").addEventListener("click", (e) => {
    const btn = e.target.closest(".cat-btn");
    if (!btn) return;
    filterCategory = btn.dataset.category;
    renderSidebar();
    renderList();
    toggleMenu(false); // close menu on mobile
  });

  // Click a product row / "pay attention" item → open details
  $("product-list").addEventListener("click", (e) => {
    const row = e.target.closest(".product-row");
    if (row) openDetails(row.dataset.id);
  });
  $("attention-list").addEventListener("click", (e) => {
    const item = e.target.closest(".attention-item");
    if (item) openDetails(item.dataset.id);
  });

  // Banner close
  $("banner-close").addEventListener("click", () => {
    bannerClosed = true;
    renderAlerts();
  });

  // Mobile menu + overlay
  $("menu-btn").addEventListener("click", () => toggleMenu(true));
  $("overlay").addEventListener("click", () => {
    toggleMenu(false);
    closeDetails();
  });

  // Details panel
  $("drawer-close").addEventListener("click", closeDetails);
  $("d-alerts").addEventListener("change", handleAlertsToggle);
  $("d-receipt-input").addEventListener("change", handleReceiptUpload);
  $("d-edit").addEventListener("click", () => openModal(openProduct));
  $("d-delete").addEventListener("click", handleDeleteProduct);
  $("service-form").addEventListener("submit", handleAddService);
  $("d-services").addEventListener("click", (e) => {
    const btn = e.target.closest(".delete-service");
    if (btn) handleDeleteService(btn.dataset.id);
  });

  // Modal
  $("product-form").addEventListener("submit", handleSaveProduct);
  $("modal-close").addEventListener("click", closeModal);
  $("modal-cancel").addEventListener("click", closeModal);
  $("p-purchase").addEventListener("input", updateExpiryPreview);
  $("p-warranty").addEventListener("input", updateExpiryPreview);

  // Escape key closes the modal first, then the panel
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!$("product-modal").classList.contains("hidden")) closeModal();
    else if (openProduct) closeDetails();
    else toggleMenu(false);
  });
}

function setStatusFilter(status) {
  filterStatus = status;
  $("status-filter").value = status;
  renderList();
  $("list-section").scrollIntoView({ behavior: "smooth" });
}


// Go!
startDashboard();
