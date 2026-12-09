// =====================================================================
// utils.js – small helper functions used by the dashboard.
// (dates, warranty status, categories, safe text, pop-up messages)
// =====================================================================

// The six categories. Sidebar, dropdowns and icons are all built from
// this ONE list, so to add a category you only change it here.
const CATEGORIES = [
  { name: "Electronics",    icon: "💻" },
  { name: "Home & Kitchen", icon: "🏠" },
  { name: "Fashion",        icon: "👗" },
  { name: "Kids & Toys",    icon: "🧸" },
  { name: "Fitness",        icon: "🏋️" },
  { name: "Car & Moto",     icon: "🚗" },
];

// Currency symbol shown before prices. Change it to "₹", "£", "Rs " etc.
const CURRENCY = "$";

// A product is "expiring soon" when 30 days or less are left.
const EXPIRING_DAYS = 30;

// Receipt upload rules
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB in bytes
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];


// ---------- Categories ----------
function categoryIcon(name) {
  const found = CATEGORIES.find((c) => c.name === name);
  return found ? found.icon : "📦"; // 📦 = unknown category
}


// ---------- Dates ----------
// The database gives dates as text "YYYY-MM-DD".
// We build the Date ourselves so the time zone can't shift it by a day.
function parseDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

// Date object → "YYYY-MM-DD"
function toISO(date) {
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${mm}-${dd}`;
}

function todayISO() {
  return toISO(new Date());
}

// purchase date + warranty months = expiry date (same rule as the database:
// 31 Jan + 1 month = 28/29 Feb, not 3 March)
function addMonths(iso, months) {
  const [y, m, d] = iso.split("-").map(Number);
  const result = new Date(y, m - 1 + months, 1);          // 1st day of target month
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(d, lastDay));                    // don't go past month end
  return toISO(result);
}

// How many days from today until a date (negative = already past)
function daysUntil(iso) {
  const ms = parseDate(iso) - parseDate(todayISO());
  return Math.round(ms / 86400000); // 86 400 000 ms in one day
}

// "2027-03-12" → "12 Mar 2027"
function formatDate(iso) {
  if (!iso) return "—";
  return parseDate(iso).toLocaleDateString(undefined, {
    day: "numeric", month: "short", year: "numeric",
  });
}

function formatMoney(value) {
  if (value === null || value === undefined || value === "") return "—";
  return CURRENCY + Number(value).toFixed(2);
}


// ---------- Warranty status ----------
// Returns "active", "expiring" or "expired"
function getStatus(product) {
  const days = daysUntil(product.expiry_date);
  if (days < 0) return "expired";
  if (days <= EXPIRING_DAYS) return "expiring";
  return "active";
}

// Text shown inside the coloured tag
const STATUS_LABELS = {
  active: "Active",
  expiring: "Expiring soon",
  expired: "Expired",
};

// Friendly "in 5 days" / "today" / "3 days ago"
function daysText(iso) {
  const days = daysUntil(iso);
  if (days === 0) return "expires today";
  if (days === 1) return "expires tomorrow";
  if (days > 1) return `in ${days} days`;
  if (days === -1) return "expired yesterday";
  return `expired ${-days} days ago`;
}


// ---------- Safety ----------
// Turn user text into SAFE text before putting it in innerHTML.
// Stops someone typing <script> in a product name to attack the page (XSS).
function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}


// ---------- Toast (small pop-up message at the bottom) ----------
let toastTimer;
function showToast(text, type = "success") {
  const toast = document.getElementById("toast");
  toast.textContent = text;
  toast.className = "toast show " + type;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.className = "toast"), 3500);
}
