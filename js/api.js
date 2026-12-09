// =====================================================================
// api.js – EVERY conversation with Supabase (database + storage) is here.
// The dashboard calls these functions; it never talks to Supabase directly.
//
// Each function "throws" an error if Supabase says something went wrong,
// so the dashboard can catch it with try { } catch { } and show a message.
// "db" comes from config.js.
// =====================================================================


// ======================= PRODUCTS =======================

// Get all products of the logged-in user, soonest expiry first.
// RLS in the database makes sure we only ever get OUR rows.
async function fetchProducts() {
  const { data, error } = await db
    .from("products")
    .select("*")
    .order("expiry_date", { ascending: true });
  if (error) throw error;
  return data;
}

// Add a new product. We do NOT send expiry_date – the database calculates it.
// user_id is filled in automatically by the database (default auth.uid()).
async function createProduct(values) {
  const { data, error } = await db
    .from("products")
    .insert(values)
    .select()      // give us back the new row (with its id and expiry_date)
    .single();
  if (error) throw error;
  return data;
}

async function updateProduct(id, values) {
  const { data, error } = await db
    .from("products")
    .update(values)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

// Delete a product. Its receipt file is removed from Storage first.
// Its service records are deleted automatically ("on delete cascade").
async function deleteProduct(product) {
  if (product.receipt_url) {
    await db.storage.from("receipts").remove([product.receipt_url]);
  }
  const { error } = await db.from("products").delete().eq("id", product.id);
  if (error) throw error;
}

// Switch email reminders on or off for one product
async function setAlerts(id, isOn) {
  return updateProduct(id, { alerts_on: isOn });
}


// ======================= RECEIPTS (Storage) =======================

// Check the file BEFORE uploading. Returns an error message, or "" if OK.
function checkReceiptFile(file) {
  if (!ALLOWED_TYPES.includes(file.type)) {
    return "Receipt must be an image (JPG, PNG, WEBP, GIF) or a PDF.";
  }
  if (file.size > MAX_FILE_SIZE) {
    return "Receipt is too big. Maximum size is 5 MB.";
  }
  return "";
}

// Upload (or replace) the receipt of a product.
// File path = <user id>/<product id>/<time>-<file name>
// The first folder MUST be the user id – the Storage policy checks it.
async function uploadReceipt(product, file) {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_"); // remove spaces / odd characters
  const path = `${product.user_id}/${product.id}/${Date.now()}-${safeName}`;

  const { error } = await db.storage
    .from("receipts")
    .upload(path, file, { contentType: file.type });
  if (error) throw error;

  // Save the path on the product row
  const updated = await updateProduct(product.id, { receipt_url: path });

  // If there was an old receipt, delete the old file
  if (product.receipt_url) {
    await db.storage.from("receipts").remove([product.receipt_url]);
  }
  return updated;
}

// The bucket is PRIVATE, so files have no public link.
// A "signed URL" is a temporary link that works for 1 hour only.
async function getReceiptLink(path) {
  const { data, error } = await db.storage
    .from("receipts")
    .createSignedUrl(path, 60 * 60); // seconds
  if (error) throw error;
  return data.signedUrl;
}


// ======================= SERVICE RECORDS =======================

async function fetchServices(productId) {
  const { data, error } = await db
    .from("service_records")
    .select("*")
    .eq("product_id", productId)
    .order("service_date", { ascending: false }); // newest first
  if (error) throw error;
  return data;
}

async function addService(values) {
  const { error } = await db.from("service_records").insert(values);
  if (error) throw error;
}

async function deleteService(id) {
  const { error } = await db.from("service_records").delete().eq("id", id);
  if (error) throw error;
}
