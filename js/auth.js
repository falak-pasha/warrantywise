// =====================================================================
// auth.js – sign up, log in, log out and page protection.
// Used by index.html (login), signup.html and dashboard.html.
// =====================================================================

// Small helper: show a message inside the <p id="message"> box.
// type is "error" (red) or "success" (green).
function showMessage(text, type) {
  const box = document.getElementById("message");
  if (!box) return;
  box.textContent = text;
  box.className = "message " + type;
}

// ---------- SIGN UP ----------
async function handleSignup(event) {
  event.preventDefault(); // stop the form from reloading the page

  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;
  const confirm = document.getElementById("confirm-password").value;

  // Simple checks before we contact Supabase
  if (password.length < 6) {
    showMessage("Password must be at least 6 characters.", "error");
    return;
  }
  if (password !== confirm) {
    showMessage("Passwords do not match.", "error");
    return;
  }

  // Ask Supabase Auth to create the account
  const { data, error } = await db.auth.signUp({ email, password });

  if (error) {
    showMessage(error.message, "error");
    return;
  }

  if (data.session) {
    // Email confirmation is OFF → user is logged in straight away
    window.location.href = "dashboard.html";
  } else {
    // Email confirmation is ON → user must click the link in their inbox
    showMessage("Account created! Check your email and click the confirmation link, then log in.", "success");
    event.target.reset(); // clear the form
  }
}

// ---------- LOG IN ----------
async function handleLogin(event) {
  event.preventDefault();

  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;

  const { error } = await db.auth.signInWithPassword({ email, password });

  if (error) {
    showMessage(error.message, "error");
    return;
  }
  // Success → go to the dashboard
  window.location.href = "dashboard.html";
}

// ---------- LOG OUT ----------
async function handleLogout() {
  await db.auth.signOut();
  window.location.href = "index.html";
}

// ---------- PAGE PROTECTION ----------
// Call on private pages (like the dashboard).
// If nobody is logged in, send them to the login page.
// If someone is logged in, return their user object.
async function requireLogin() {
  const { data } = await db.auth.getSession();
  if (!data.session) {
    window.location.href = "index.html";
    return null;
  }
  return data.session.user;
}

// Call on login/signup pages: an already logged-in user skips to the dashboard.
async function redirectIfLoggedIn() {
  const { data } = await db.auth.getSession();
  if (data.session) {
    window.location.href = "dashboard.html";
  }
}
