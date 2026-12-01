// Shared helpers for the SecureCode Classroom pages.
// All text from the API is put on the page with textContent (never innerHTML),
// because the code students submit is full of things like <script> on purpose.

const SC = (() => {
  // The API address comes from config.js (written by the deploy). It may be a
  // plain global such as `const API_URL = "..."` or a property of a config object.
  const guess = (f) => {
    try {
      return f();
    } catch {
      return undefined;
    }
  };
  const API_ROOT = String(
    guess(() => API_URL) ||
      guess(() => API_BASE) ||
      guess(() => apiUrl) ||
      guess(() => apiBase) ||
      guess(() => CONFIG.apiUrl) ||
      guess(() => CONFIG.API_URL) ||
      guess(() => config.apiUrl) ||
      guess(() => window.API_URL) ||
      ""
  ).replace(/\/+$/, "");

  const TOKEN_KEY = "securecode.token";

  const getToken = () => {
    try {
      return sessionStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  };
  const setToken = (t) => {
    try {
      sessionStorage.setItem(TOKEN_KEY, t);
    } catch {
      /* storage unavailable: the user will just have to log in again */
    }
  };
  const clearToken = () => {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
  };

  // The token's middle part is readable (it is only signed, not secret), so the
  // page can show the user's name. The server still does the real checking.
  const user = () => {
    const t = getToken();
    if (!t) return null;
    try {
      const payload = t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const claims = JSON.parse(atob(payload));
      return { name: claims.sub, role: claims.role };
    } catch {
      return null;
    }
  };

  // Returns { status, data }. Never throws for HTTP errors.
  async function request(path, { method = "GET", body } = {}) {
    if (!API_ROOT) {
      return { status: 0, data: { error: "The API address is not set. Check frontend/config.js." } };
    }
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const token = getToken();
    if (token) headers["Authorization"] = `Bearer ${token}`;
    try {
      const res = await fetch(API_ROOT + path, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      let data = {};
      try {
        data = await res.json();
      } catch {
        /* empty or non-JSON body */
      }
      return { status: res.status, data };
    } catch {
      return { status: 0, data: { error: "Could not reach the server. Check your connection and try again." } };
    }
  }

  // Pages that need a login call this first. Returns false (and redirects) if not logged in.
  function requireLogin() {
    if (!getToken()) {
      location.replace("login.html");
      return false;
    }
    return true;
  }

  // If the server says our token is no good, go back to the login page.
  function handleExpired(status) {
    if (status === 401 || status === 403) {
      clearToken();
      location.replace("login.html?expired=1");
      return true;
    }
    return false;
  }

  // el("div", { class: "x", onclick: fn }, "text", childElement)
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat()) {
      if (c === undefined || c === null || c === false) continue;
      node.append(c.nodeType ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  function formatDate(iso) {
    const d = new Date(iso);
    return isNaN(d) ? String(iso) : d.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  }

  function renderNav(active) {
    const u = user();
    const link = (href, label, key) =>
      el("a", { href, class: key === active ? "active" : "", "aria-current": key === active ? "page" : undefined }, label);
    const nav = el(
      "header",
      { class: "topbar" },
      el(
        "div",
        { class: "topbar-inner" },
        el("a", { href: "submit.html", class: "brand" }, "SecureCode Classroom"),
        el(
          "nav",
          { "aria-label": "Main" },
          link("submit.html", "Submit code", "submit"),
          link("history.html", "My history", "history")
        ),
        el(
          "div",
          { class: "who" },
          u ? el("span", {}, u.name) : null,
          el(
            "button",
            {
              type: "button",
              class: "link-button",
              onclick: () => {
                clearToken();
                location.href = "login.html";
              },
            },
            "Log out"
          )
        )
      )
    );
    document.body.prepend(nav);
  }

  return { request, requireLogin, handleExpired, getToken, setToken, clearToken, user, el, formatDate, renderNav };
})();