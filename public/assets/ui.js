"use strict";
const page = document.body.dataset.page,
  main = document.querySelector("#main"),
  q = new URLSearchParams(location.search);
const $ = (s, e = document) => e.querySelector(s),
  $$ = (s, e = document) => [...e.querySelectorAll(s)];
const esc = (s = "") =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

const money = (n) =>
  "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
let mapProvider = {},
  csrf = "",
  me = null,
  orders = [],
  artists = [],
  categories = [],
  users = [],
  reviews = [],
  weeklySlots = {},
  leaveDates = {},
  log = [],
  profile = {};
const bookingId = (value) => {
  const m = /^(?:FMA|FYA)-(\d+)$/i.exec(value || "");
  return m ? "FYA-" + m[1].padStart(8, "0") : value;
};
async function api(url, method = "GET", body) {
  const headers = { Accept: "application/json" };
  if (method !== "GET") {
    headers["Content-Type"] = "application/json";
    headers["X-CSRF-Token"] = csrf;
  }
  const res = await fetch("/api" + url, {
    method,
    headers,
    ...(method === "GET"
      ? { signal: AbortSignal.timeout(15000) }
      : { body: JSON.stringify(body || {}) }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok)
    throw Object.assign(
      Error(out.error || "Request failed. Please try again."),
      { status: res.status, code: out.code, reference: out.reference },
    );
  return out;
}
async function refresh() {
  ({
    mapProvider = {},
    csrf = "",
    me = null,
    orders = [],
    artists = [],
    categories = [],
    users = [],
    reviews = [],
    weeklySlots = {},
    leaveDates = {},
    log = [],
  } = await api(
    "/state?" +
      new URLSearchParams({
        page,
        ...(q.has("id") ? { id: q.get("id") } : {}),
      }),
  ));
  profile = me || {};
  orders = orders.map((o) => ({ ...o, id: bookingId(o.id) }));
}
const supportBlock = () => {
  const t = $("#booking-support");
  if (!t) return "";
  const nodes = t.content.cloneNode(true);
  $$(".support-line", nodes)
    .filter((x) => !x.querySelector('a[href^="tel:"]'))
    .forEach((x) => x.remove());
  return $(".support-line", nodes) ? nodes.firstElementChild.outerHTML : "";
};
const bookingStatuses = ["Confirmed", "Completed", "Cancelled"];
const paidStatuses = ["Confirmed", "Completed"];
const advancePaid = (o) => o.advancePaid ?? 0;
const balanceRemaining = (o) =>
  o.balanceRemaining ??
  (o.status === "Cancelled" || o.balance
    ? 0
    : Math.max(0, o.total - advancePaid(o)));
const partnerIncome = (id) =>
  orders
    .filter((o) => o.artist === id && o.status === "Completed")
    .reduce(
      (n, o) =>
        n +
        Math.max(
          0,
          advancePaid(o) +
            (o.balance ? Math.max(0, o.total - advancePaid(o)) : 0) -
            Number(o.refundAmount || 0),
        ),
      0,
    );
const orderMonth = (o) => o.dateKey?.slice(0, 7) || "";
const personFor = (o) => o.customer || { name: o.name };
const dateISO = (d) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
const puneDate = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const safeURL = (v) => typeof v === "string" && /^https:\/\/[^\s]+$/i.test(v);
const listedCategories = () =>
  categories.filter((c) => c.visible).map((c) => c.name);
const DEFAULT_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const PERIODS = ["Morning", "Afternoon", "Evening"];
const minOf = (v) => {
  const m = /^(\d{2}):(\d{2})$/.exec(v || "");
  if (!m) return NaN;
  const h = Number(m[1]),
    n = Number(m[2]);
  return h < 24 && n < 60 ? h * 60 + n : NaN;
};
const clockValue = (n) =>
  String(Math.floor(n / 60)).padStart(2, "0") +
  ":" +
  String(n % 60).padStart(2, "0");
const displayTime = (n) =>
  String(Math.floor(n / 60) % 12 || 12).padStart(2, "0") +
  ":" +
  String(n % 60).padStart(2, "0") +
  (n < 720 ? " AM" : " PM");
const workdays = (a) => a.days ?? DEFAULT_DAYS;
const hoursFor = (a) => weeklySlots[a.id] || a.slots || [];
const slotTime = (w) =>
  displayTime(minOf(w.start)) + "–" + displayTime(minOf(w.end));
const slotText = (w) => (w.period ? esc(w.period) + " · " : "") + slotTime(w);
const availabilityStatus = (a) =>
  a.banned
    ? "Banned"
    : !workdays(a).length
      ? "Unavailable"
      : !(a.slotCount || hoursFor(a).length)
        ? "No hours set"
        : "Active";
const canBook = (a) => availabilityStatus(a) === "Active";
const artistBy = (id) =>
  artists.find((a) => a.id === id) || {
    id,
    name: "Artist",
    services: [],
    days: [],
    banned: true,
  };
const currentArtist = () => artistBy(q.get("id"));
const status = (s) =>
  `<span class="tag ${["Confirmed", "Completed", "Active", "Visible", "Available", "Approved"].includes(s) ? "good" : ["Unavailable", "No hours set"].includes(s) ? "wait" : ""}">${esc(s)}</span>`;
const btn = (text, url, kind = "primary") =>
  `<a class="btn ${kind}" href="${esc(url)}">${text}</a>`;
const action = (text, data, kind = "") =>
  `<button type="button" class="btn ${kind}" data-action="${esc(data)}">${text}</button>`;
const img = (name, alt = "", cls = "", eager = false) =>
  `<img class="${cls}" decoding="async" src="assets/images/${["hero", "makeup", "mehndi", "nails", "hair", "team"].includes(name) ? name : "makeup"}.webp" alt="${esc(alt)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'}>`;
const localPhoto = (uri, alt, cls = "", eager = false) =>
  `<img class="${cls}" src="${esc(uri)}" alt="${esc(alt)}" decoding="async" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'}>`;
const initials = (a) =>
  (a.name || "Artist")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((x) => x[0])
    .join("");
const photoButton = (photo, alt, cls = "") =>
  `<button type="button" class="photo-trigger ${cls}" data-preview-photo aria-haspopup="dialog" aria-label="Enlarge ${esc(alt)}">${photo}<span class="photo-zoom">${icon("expand")}</span></button>`;
const artistPortrait = (a, cls, eager = false, zoom = false) => {
  const alt = a.name + " — artist photo";
  const photo = profileImage(a, alt, "", eager);
  const content =
    zoom && safeURL(a.profilePhoto) ? photoButton(photo, alt) : photo;
  return `<div class="artist-portrait ${cls}" data-portrait-initials="${esc(initials(a))}">${content}</div>`;
};
const profileImage = (a, alt, cls = "", eager = false) =>
  safeURL(a.profilePhoto)
    ? localPhoto(a.profilePhoto, alt, cls, eager)
    : `<div class="artist-placeholder ${esc(cls)}" aria-label="${esc(alt)} not provided"><span aria-hidden="true">${esc(
        (a.name || "Artist")
          .split(/\s+/)
          .slice(0, 2)
          .map((x) => x[0])
          .join(""),
      )}</span></div>`;
const portfolioImages = (a) => {
  const photos = (a.portfolioPhotos || []).filter(safeURL);
  return photos.length
    ? photos
        .map((uri, i) =>
          localPhoto(uri, "Portfolio photo " + (i + 1), "profile-art"),
        )
        .join("")
    : '<p class="muted">No portfolio photos yet.</p>';
};
const intro = (title, detail = "", kicker = "") =>
  `<div class="intro">${kicker ? `<p class="eyebrow">${kicker}</p>` : ""}<h1>${title}</h1>${detail ? `<p class="muted">${detail}</p>` : ""}</div>`;
const table = (heads, rows) =>
  `<div class="scroll"><table><thead><tr>${heads.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows.length ? rows.map((r) => `<tr>${r.map((c) => `<td>${c ?? ""}</td>`).join("")}</tr>`).join("") : `<tr><td colspan="${heads.length}">No records to show.</td></tr>`}</tbody></table></div>`;
const field = (label, name, type = "text", v = "", attrs = "") =>
  `<label>${label}<input name="${name}" type="${type}" value="${esc(v)}" ${attrs}></label>`;
const select = (label, name, options, v) =>
  `<label>${label}<select name="${name}">${options.map((o) => (Array.isArray(o) ? `<option value="${esc(o[0])}" ${o[0] === v ? "selected" : ""}>${esc(o[1])}</option>` : `<option ${o === v ? "selected" : ""}>${esc(o)}</option>`)).join("")}</select></label>`;
const artistLink = (a, p = "artist") =>
  p + ".html?id=" + encodeURIComponent(a.id);
const sections = {
  admin: [
    ["admin-dashboard", "Dashboard"],
    ["admin-partners", "Partners"],
    ["admin-categories", "Categories"],
    ["admin-orders", "Orders"],
    ["admin-users", "Customers"],
    ["admin-reviews", "Reviews"],
  ],
  partner: [
    ["partner-orders", "Orders"],
    ["partner-schedule", "Schedule"],
    ["partner-profile", "Profile"],
  ],
};
const role = page.startsWith("admin-")
  ? "admin"
  : page.startsWith("partner-")
    ? "partner"
    : "public";
const active =
  {
    "admin-partner-form": "admin-partners",
    "admin-slots": "admin-partners",
    "partner-order": "partner-orders",
    artist: "artists",
    book: "artists",
    booking: "bookings",
  }[page] || page;
const symbols = {
  instagram:
    '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".7" fill="currentColor"/>',
  email:
    '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  phone:
    '<path d="M8 3H4a1 1 0 0 0-1 1c0 9 8 17 17 17a1 1 0 0 0 1-1v-4l-5-2-2 2a12 12 0 0 1-6-6l2-2Z"/>',
  expand: '<path d="M9 3H3v6m12-6h6v6m0 6v6h-6m-6 0H3v-6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  home: '<path d="m3 10 9-7 9 7v10H3zM9 20v-6h6v6"/>',
  artists:
    '<circle cx="9" cy="8" r="3"/><path d="M2 20v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2m1-15a3 3 0 0 1 0 6m1 2a5 5 0 0 1 4 5v2"/>',
  calendar:
    '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 5 3 3 5-5"/>',
  profile:
    '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2"/>',
  pin: '<path d="M20 10c0 5-8 11-8 11s-8-6-8-11a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  shield:
    '<path d="m12 22-4-2c-3-2-5-5-5-10V5l9-3 9 3v5c0 5-2 8-5 10zm-4-11 3 3 5-5"/>',
  sparkle:
    '<path d="M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z"/>',
  heart:
    '<path d="M20.8 8.6c0 4-8.8 10.5-8.8 10.5S3.2 12.6 3.2 8.6A4.6 4.6 0 0 1 12 6.7a4.6 4.6 0 0 1 8.8 1.9z"/>',
  wallet:
    '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M21 10h-6a2 2 0 0 0 0 4h6m-6-2h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
};
const icon = (name) =>
  `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${symbols[name] || symbols.sparkle}</svg>`;
const contactEmail = "findyourartist.in@gmail.com";
const contactLinks = [
  [
    "instagram",
    "@findyourartist.in",
    "https://www.instagram.com/findyourartist.in/",
  ],
  ["email", contactEmail, "mailto:" + contactEmail],
  ["phone", "+91 97668 87759", "tel:+919766887759"],
];
const contactChannels = () =>
  `<ul class="contact-channels">${contactLinks.map(([glyph, label, url]) => `<li><a href="${url}" aria-label="${{ instagram: "Instagram", email: "Email", phone: "Call" }[glyph]} ${label}"><span class="channel-icon">${icon(glyph)}</span><span class="channel-label">${label}</span></a></li>`).join("")}</ul>`;
const navLink = ([key, lab], withIcon = false) =>
  `<a href="${key}.html" ${active === key ? 'aria-current="page"' : ""}>${withIcon ? icon({ index: "home", artists: "artists", bookings: "calendar", account: "profile" }[key]) : ""}<span>${lab}</span></a>`;
const logo = `<a class="brand" href="index.html"><img src="assets/logo.webp" alt="" width="41" height="41"><span class="wordmark">Find Your <i>Artist</i><small>Your artist. Your style. Your choice.</small></span></a>`;
const profileRoute = (account = me) =>
  ({ admin: "admin-profile", partner: "partner-profile", customer: "account" })[
    account?.role
  ] || "account";
const isInternal = role !== "public";
document.body.classList.toggle("internal", isInternal);
function mobileNavigation() {
  const links =
    role === "admin"
      ? [
          ["admin-dashboard", "Dashboard", "home"],
          ["admin-partners", "Partners", "artists"],
          ["admin-orders", "Orders", "calendar"],
        ]
      : role === "partner"
        ? [
            ["partner-orders", "Orders", "calendar"],
            ["partner-schedule", "Schedule", "clock"],
          ]
        : [
            ["index", "Home", "home"],
            ["artists", "Artists", "artists"],
            ["bookings", "Bookings", "calendar"],
          ];
  links.push([
    me ? profileRoute() : "login",
    me ? "Profile" : "Sign in",
    me ? "profile" : "signin",
  ]);
  return `<nav class="mobile" aria-label="Mobile">${links.map(([key, label, glyph]) => `<a href="${key}.html"${active === key ? ' aria-current="page"' : ""}>${glyph === "signin" ? '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-5M5 12h11m-4-4 4 4-4 4"/></svg>' : icon(glyph)}<span>${label}</span></a>`).join("")}</nav>`;
}
function renderShell() {
  $("#header").className = "top";
  $("#header").innerHTML = `<div class="wrap">${logo}${
    isInternal
      ? `<span class="tag">${role === "admin" ? "Admin" : "Partner"}</span>`
      : `<nav class="nav" aria-label="Main">${[
          ["index", "Home"],
          ["artists", "Artists"],
          ["about", "About"],
          ["contact", "Contact"],
          ["bookings", "Bookings"],
        ]
          .map((k) => navLink(k))
          .join("")}</nav>`
  }${me ? `<div class="header-account">${btn(icon("profile") + " Profile", profileRoute() + ".html", "header-profile")}${action("Sign out", "logout")}</div>` : btn("Sign in", "login.html", "header-signin")}</div>`;
  if (isInternal && !$("#layout .side")) {
    $("#layout").className = "console";
    const sidebar = document.createElement("nav");
    sidebar.className = "side";
    sidebar.setAttribute("aria-label", role + " pages");
    sidebar.innerHTML = `<div class="eyebrow">${role} workspace</div>${sections[role].map((k) => navLink(k)).join("")}`;
    $("#layout").prepend(sidebar);
    main.className = "workspace";
  } else if (!isInternal) {
    const narrow = ["login", "register", "booking", "account", "404"].includes(
      page,
    );
    main.className =
      (narrow ? "narrow" : "wrap") + " " + (page === "index" ? "" : "pad");
  }
  $("#footer").className = "footer";
  $("#footer").innerHTML = `<div class="wrap site-footer-wrap">
 <div class="site-footer-brand">${logo}<p>At-home beauty services in Pune. Find an artist for everyday care or your next special occasion.</p></div>
 <nav class="site-footer-links" aria-label="Footer">
  <div><h2>Explore</h2><ul><li><a href="artists.html">Find an artist</a></li><li><a href="index.html#fya-how-title">How it works</a></li><li><a href="about.html">About us</a></li></ul></div>
  <div><h2>Support</h2><ul><li><a href="contact.html">Contact</a></li><li><a href="${me ? profileRoute() + ".html" : "login.html"}">${me ? "My profile" : "Sign in"}</a></li><li><a href="policy.html#cancellations">Cancellations and refunds</a></li></ul></div>
  <div><h2>Policies</h2><ul><li><a href="policy.html#terms">Terms and conditions</a></li><li><a href="policy.html#privacy">Privacy</a></li></ul></div>
 </nav>
 <section class="site-footer-contact" aria-labelledby="footer-contact-title"><h2 id="footer-contact-title">Get in touch</h2>${contactChannels()}</section>
 </div><div class="wrap site-footer-bottom"><small>© ${new Date().getFullYear()} Find Your Artist</small><small>At-home beauty in Pune</small></div>
 ${mobileNavigation()}`;
}
const artistCard = (a) =>
  `<article class="card listing">${artistPortrait(a, "listing-portrait")}<div><div class="row between"><strong>${esc(a.name)}</strong></div><div class="rating">★ ${esc(a.rating ?? "New")} <small>(${esc(a.reviews || 0)} reviews)</small></div><small>${esc(a.category)} · ${esc(a.area)}</small>${canBook(a) ? "" : status("Unavailable")}<div class="price">${money(a.services.length ? Math.min(...a.services.map((s) => s[1])) : 0)} <small>onwards</small></div>${btn("View profile →", artistLink(a), "")}</div></article>`;
const adminStatuses = bookingStatuses;
const adminOrderStatus = (s) => s;
const bookingRows = (items = orders, context = "admin") =>
  items.map((o) => [
    context === "partner"
      ? `<a href="partner-order.html?id=${encodeURIComponent(o.id)}">${esc(o.id)}</a>`
      : esc(o.id),
    context === "partner"
      ? o.customer?.name
        ? `<strong>${esc(o.customer.name)}</strong>${o.customer.address ? `<br><small class="muted">${esc(o.customer.address)}</small>` : ""}`
        : "Hidden until confirmed"
      : esc(o.name),
    esc(o.service),
    esc(o.date + " · " + o.time),
    money(o.total),
    ...(context === "admin"
      ? [money(advancePaid(o)), money(balanceRemaining(o))]
      : []),
    status(context === "admin" ? adminOrderStatus(o.status) : o.status),
    ...(context === "admin"
      ? [
          `<div class="row">${action("Details", "order:" + o.id)}${o.status === "Completed" && !o.balance ? action("Record balance", "balance:" + o.id) : ""}</div>`,
        ]
      : []),
  ]);
// Order history expands below the directory row, not inside a table cell.
const chevron =
  '<svg class="ico disclosure-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const historyItems = (items, isPartner) =>
  items
    .map((o) => {
      const url = "admin-orders.html?id=" + encodeURIComponent(o.id);
      return `<li class="history-entry"><div class="history-service"><strong>${esc(o.service)}</strong><small>${esc(o.id)} · ${esc(isPartner ? o.name : artistBy(o.artist).name)}</small></div>
 <div class="history-appointment">${icon("calendar")}<div><span>${esc(o.date)}</span><small>${esc(o.time)}</small></div></div>
 <div class="history-payment"><strong>${money(o.total)}</strong><small>Booking total</small></div><div class="history-status">${status(adminOrderStatus(o.status))}</div>
 <a class="history-link" href="${url}" aria-label="Open order ${esc(o.id)}">Open order <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5"/></svg></a></li>`;
    })
    .join("");
function directory(heads, rows, isPartner) {
  const itemName = isPartner ? "orders" : "bookings",
    title = isPartner ? "Order history" : "Booking history";
  const body = rows
    .map(({ name, cells, items, actions }, i) => {
      const id = "history-" + i,
        label =
          items.length +
          (items.length === 1
            ? isPartner
              ? " order"
              : " booking"
            : " " + itemName);
      return `<tr class="directory-row" role="row"><th class="directory-name" scope="row" role="rowheader"><strong>${esc(name)}</strong></th>
  ${cells.map(([heading, content]) => `<td role="cell"><span class="directory-mobile-label" aria-hidden="true">${heading}</span>${content}</td>`).join("")}
  <td role="cell" class="directory-history"><button class="history-toggle" type="button" data-history aria-expanded="false" aria-controls="${id}" aria-label="View ${itemName} for ${esc(name)} (${label})"><span data-toggle-copy>View ${itemName}</span><span class="history-count" aria-hidden="true">${items.length}</span>${chevron}</button></td>
  <td role="cell" class="directory-actions">${actions}</td></tr>
  <tr class="directory-detail" role="row" hidden><td role="cell" colspan="${heads.length}"><section id="${id}" class="history-panel" aria-labelledby="${id}-title"><header><h3 id="${id}-title">${title}<span> · ${esc(name)}</span></h3><small>${label}</small></header>
  ${items.length ? `<ul class="history-list">${historyItems(items, isPartner)}</ul>` : `<p class="history-empty">No ${itemName} yet.</p>`}</section></td></tr>`;
    })
    .join("");
  return `<table class="directory-table" role="table" aria-label="${isPartner ? "Artist directory" : "Customer directory"}"><thead role="rowgroup"><tr role="row">${heads.map((h) => `<th role="columnheader" scope="col">${h}</th>`).join("")}</tr></thead><tbody role="rowgroup">${body || `<tr role="row"><td role="cell" colspan="${heads.length}">No records to show.</td></tr>`}</tbody></table>`;
}

const categoryArtwork = {
  makeup: [784, 449],
  mehndi: [786, 420],
  nails: [784, 420],
  hair: [786, 449],
};
const categoryKey = (name) =>
  ({
    makeup: "makeup",
    mehndi: "mehndi",
    nail: "nails",
    nails: "nails",
    hair: "hair",
  })[String(name).trim().toLowerCase()];
const categoryTile = (name) => {
  const key = categoryKey(name),
    url = "artists.html?category=" + encodeURIComponent(name);
  if (!Object.hasOwn(categoryArtwork, key))
    return `<a class="card tile category-text-tile" href="${url}"><div class="inside row between"><strong>${esc(name)}</strong><span aria-hidden="true">→</span></div></a>`;
  const [width, height] = categoryArtwork[key];
  return `<a class="card tile category-original" href="${url}" aria-label="Browse ${esc(name)} artists"><img src="assets/images/category-${key}.webp" srcset="assets/images/category-${key}-400.webp 400w, assets/images/category-${key}.webp ${width}w" sizes="(max-width: 880px) 47vw, 24vw" width="${width}" height="${height}" alt="" loading="lazy" decoding="async"></a>`;
};
const categoryFilterIcon = (name) => {
  const key = categoryKey(name);
  return Object.hasOwn(categoryArtwork, key)
    ? `<img class="category-filter-icon" src="assets/images/category-icon-${key}.webp" width="24" height="24" alt="" loading="lazy" decoding="async">`
    : "";
};
const views = {};
const featuredHomeArtists = () =>
  artists.filter(
    (a) =>
      a.featured === true &&
      !a.banned &&
      listedCategories().includes(a.category),
  );
views.index =
  () => `<section class="hero">${img("hero", "Indian bride in traditional red attire", "", true)}<div class="hero-copy"><p class="eyebrow">At-home beauty services</p><h1>Your artist.<br>Your <em>style.</em></h1><p>Find makeup, mehndi, nail and hair artists for the moments that matter.</p><form class="search" action="artists.html"><input aria-label="Search artists or services" name="q" placeholder="Search makeup, mehndi, nails or hair"><button class="btn primary">Search</button></form><div class="row trust"><span>${icon("pin")} At-home service</span><span>${icon("calendar")} Choose your time</span><span>${icon("shield")} 20% advance</span></div></div></section>
<section class="section"><div class="row between"><h2>Explore <em>services</em></h2><a href="artists.html">See all artists →</a></div><div class="grid g4 category-grid">${listedCategories().map(categoryTile).join("")}</div></section>
${
  featuredHomeArtists().length
    ? `<section class="section" aria-labelledby="featured-artists-title"><div class="row between"><h2 id="featured-artists-title">Featured <em>artists</em></h2><a href="artists.html">View all →</a></div><div class="grid g2">${featuredHomeArtists()
        .map((a) => artistCard(a))
        .join("")}</div></section>`
    : ""
}
<section class="section fya-how" aria-labelledby="fya-how-title"><div class="fya-how-copy"><h2 id="fya-how-title">How It Works</h2><ol class="fya-how-steps"><li><span class="fya-how-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg></span><strong>1. Search</strong><p>Find the right artist for your needs.</p></li><li><span class="fya-how-icon" aria-hidden="true">${icon("calendar")}</span><strong>2. Book</strong><p>Choose your artist and book your slot.</p></li><li><span class="fya-how-icon" aria-hidden="true">${icon("heart")}</span><strong>3. Get Glamorous</strong><p>Sit back and enjoy your beauty service.</p></li></ol></div><div class="fya-how-cta"><img src="assets/images/team.webp" width="900" height="600" loading="lazy" decoding="async" alt=""><div><h3>Your Beauty,<br>Our Priority</h3><p>Beauty services, at your address.</p><a class="btn primary" href="artists.html">Browse artists <span aria-hidden="true">→</span></a></div></div></section>`;
let selectedCat = q.get("category") || "All",
  nearby = null,
  pinState = null,
  servicePicker = null,
  partnerPicker = null;
function pointOf(lat, lng) {
  if (
    lat == null ||
    lng == null ||
    String(lat).trim() === "" ||
    String(lng).trim() === ""
  )
    return null;
  lat = Number(lat);
  lng = Number(lng);
  return Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
    ? { lat, lng }
    : null;
}
try {
  const saved = JSON.parse(sessionStorage.getItem("fya-service-pin") || "null"),
    pt = pointOf(saved?.lat, saved?.lng);
  if (pt)
    pinState = { ...pt, pin: /^\d{6}$/.test(saved?.pin) ? saved.pin : "" };
} catch {}
const pinInput = () => $("#pin");
function persistServicePin() {
  if (!pinState) return;
  const pin = pinInput()?.value.trim();
  if (pin != null) pinState.pin = /^\d{6}$/.test(pin) ? pin : "";
  try {
    sessionStorage.setItem("fya-service-pin", JSON.stringify(pinState));
  } catch {}
}
function pinPanel() {
  return `<div class="place-map" id="serviceMap" aria-label="Service address map"></div><p class="muted" id="pinLabel" aria-live="polite">${pinState ? "Service location selected." : "Click the map to select the service address."}</p><div class="row">${action("Use my location", "geolocate")}<button class="btn" id="serviceCenter" type="button" hidden>Use map center</button></div><details id="serviceFallback"><summary>Enter coordinates instead</summary><div class="grid g2">${field("Service latitude", "serviceLat", "number", pinState?.lat ?? "", 'step="any" min="-90" max="90"')}${field("Service longitude", "serviceLng", "number", pinState?.lng ?? "", 'step="any" min="-180" max="180"')}</div>${action("Use these coordinates", "service-coordinate")}</details>`;
}
function partnerMapPanel() {
  return `<div class="place-map" id="partnerMap" aria-label="Partner base location map"></div><p class="muted" id="partnerPinLabel" aria-live="polite">Select the partner base on the map or enter latitude and longitude.</p><div class="row"><button class="btn" id="partnerCenter" type="button" hidden>Use map center</button></div>`;
}
function setPin(lat, lng) {
  const point = pointOf(lat, lng);
  if (!point) return;
  pinState = { ...point, pin: pinState?.pin || "" };
  persistServicePin();
  servicePicker?.set(point);
  const la = $("[name=serviceLat]"),
    lo = $("[name=serviceLng]");
  if (la && lo) {
    la.value = point.lat;
    lo.value = point.lng;
  }
  if ($("#pinLabel"))
    $("#pinLabel").textContent = servicePicker?.isUsable()
      ? "Service location selected."
      : "Service location selected from your coordinates.";
  if (page === "book") {
    picked = -1;
    loadSlots({ findNext: true });
  }
}
const partnerLat = () => $("form[data-form=partner] [name=lat]");
const partnerLng = () => $("form[data-form=partner] [name=lng]");
function setPartnerPin(lat, lng) {
  const p = pointOf(lat, lng);
  if (!p) return;
  partnerLat().value = Number(p.lat.toFixed(6));
  partnerLng().value = Number(p.lng.toFixed(6));
  partnerPicker?.set(p);
  $("#partnerPinLabel").textContent = "Partner base location selected.";
}
function newPicker(node, point, onPick, notice, centerButton, fallback) {
  let blocked = false,
    usable = false,
    rendered = false,
    layer = null,
    disposed = false;
  const off = () => {
    usable = false;
    notice.textContent =
      "Map imagery is unavailable. Enter coordinates" +
      (fallback ? " or use your location instead." : " instead.");
    if (fallback) fallback.open = true;
    if (centerButton) centerButton.hidden = true;
  };
  if (!window.L || !node || mapProvider.provider === "off") {
    if (node) node.hidden = true;
    off();
    return null;
  }
  const center = point ? [point.lat, point.lng] : [18.5204, 73.8567];
  const map = L.map(node, { scrollWheelZoom: false }).setView(center, 13);
  let marker = null;
  const set = (p) => {
    if (marker) marker.setLatLng([p.lat, p.lng]);
    else marker = L.marker([p.lat, p.lng]).addTo(map);
    map.setView([p.lat, p.lng], Math.max(map.getZoom(), 13));
  };
  if (point) set(point);
  const osm =
    '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';
  const alt = mapProvider.provider === "maptiler" && mapProvider.key;
  const attribution = alt
    ? '<a href="https://www.maptiler.com/copyright/">© MapTiler</a> ' + osm
    : osm;
  const tileURL = (c) =>
    alt
      ? `https://api.maptiler.com/maps/streets-v4/256/${c.z}/${c.x}/${c.y}.png?key=${encodeURIComponent(mapProvider.key)}`
      : `https://tile.openstreetmap.org/${c.z}/${c.x}/${c.y}.png`;
  // Fetch only visible tiles, so a provider's 403 image is not rendered or treated as usable map data.
  const Grid = L.GridLayer.extend({
    createTile(c, done) {
      const im = document.createElement("img");
      im.alt = "";
      if (blocked) {
        queueMicrotask(() => done(new Error("Tile access denied"), im));
        return im;
      }
      const ctl = new AbortController();
      im.fyaAbort = ctl;
      const finish = (err) => {
        if (im.fyaBlob) {
          URL.revokeObjectURL(im.fyaBlob);
          im.fyaBlob = null;
        }
        if (!ctl.signal.aborted) done(err, im);
      };
      fetch(tileURL(c), {
        mode: "cors",
        credentials: "omit",
        referrerPolicy: "strict-origin-when-cross-origin",
        signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(8000)]),
      })
        .then(async (res) => {
          if (res.status === 401 || res.status === 403 || res.status === 429) {
            blocked = true;
            if (!disposed) {
              off();
              queueMicrotask(() => {
                if (!disposed && layer && map.hasLayer(layer)) {
                  map.removeLayer(layer);
                  node.classList.add("map-offline");
                }
              });
            }
          }
          if (
            blocked ||
            !res.ok ||
            !/^(image\/)/i.test(res.headers.get("content-type") || "")
          )
            throw Error("Tile unavailable");
          const blob = await res.blob();
          if (ctl.signal.aborted || disposed) return;
          im.fyaBlob = URL.createObjectURL(blob);
          im.onload = () => finish(null);
          im.onerror = () => finish(Error("Tile could not be displayed"));
          im.src = im.fyaBlob;
        })
        .catch((e) => finish(e));
      return im;
    },
  });
  layer = new Grid({ maxZoom: 19, attribution })
    .on("loading", () => {
      rendered = false;
    })
    .on("tileload", () => {
      if (blocked) return;
      rendered = true;
      usable = true;
      if (centerButton) centerButton.hidden = false;
      if (notice.textContent.startsWith("Map imagery"))
        notice.textContent =
          "Select an exact location on the map or enter coordinates.";
    })
    .on("tileerror", () => {
      if (!rendered && !blocked) off();
    })
    .on("load", () => {
      if (!rendered) off();
    })
    .on("tileunload", (e) => {
      const t = e.tile;
      t.fyaAbort?.abort();
      if (t.fyaBlob) URL.revokeObjectURL(t.fyaBlob);
    })
    .addTo(map);
  map.on("click", (e) => {
    if (usable) onPick(e.latlng.lat, e.latlng.lng);
  });
  if (centerButton)
    centerButton.onclick = () => {
      if (usable) {
        const c = map.getCenter();
        onPick(c.lat, c.lng);
      }
    };
  return {
    set,
    remove: () => {
      disposed = true;
      map.remove();
    },
    isUsable: () => usable,
  };
}
let vectorScripts = null,
  mapRevision = 0;
function loadVectorMap() {
  if (window.maplibregl) return Promise.resolve();
  if (!vectorScripts)
    vectorScripts = new Promise((resolve, reject) => {
      const css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = "/vendor/maplibre/maplibre-gl.css";
      document.head.append(css);
      const js = document.createElement("script");
      js.src = "/vendor/maplibre/maplibre-gl-csp.js";
      const fail = () => {
        clearTimeout(timer);
        js.remove();
        css.remove();
        vectorScripts = null;
        reject(Error("Map could not load."));
      };
      const timer = setTimeout(fail, 10000);
      js.onload = () => {
        clearTimeout(timer);
        if (window.maplibregl) resolve();
        else fail();
      };
      js.onerror = fail;
      document.head.append(js);
    });
  return vectorScripts;
}
function vectorPicker(node, point, onPick, notice, centerButton, fallback) {
  const maplibre = window.maplibregl;
  maplibre.setWorkerUrl("/vendor/maplibre/maplibre-gl-csp-worker.js");
  let usable = false,
    disposed = false,
    marker = null;
  const setOff = () => {
    usable = false;
    notice.textContent =
      "Map imagery is unavailable. Enter coordinates" +
      (fallback ? " or use your location instead." : " instead.");
    if (centerButton) centerButton.hidden = true;
    if (fallback) fallback.open = true;
  };
  const map = new maplibre.Map({
    container: node,
    style: "https://tiles.openfreemap.org/styles/liberty",
    center: point ? [point.lng, point.lat] : [73.8567, 18.5204],
    zoom: 13,
    maxZoom: 19,
    scrollZoom: false,
    attributionControl: true,
  });
  map.addControl(
    new maplibre.NavigationControl({ showCompass: false }),
    "top-left",
  );
  const set = (p) => {
    if (!marker)
      marker = new maplibre.Marker({ color: "#a12d64" })
        .setLngLat([p.lng, p.lat])
        .addTo(map);
    else marker.setLngLat([p.lng, p.lat]);
    map.jumpTo({ center: [p.lng, p.lat], zoom: Math.max(map.getZoom(), 13) });
  };
  if (point) set(point);
  const timer = setTimeout(() => {
    if (!disposed && !usable) setOff();
  }, 9000);
  map.on("load", () => {
    if (disposed) return;
    clearTimeout(timer);
    usable = true;
    if (centerButton) centerButton.hidden = false;
    if (notice.textContent.startsWith("Map imagery"))
      notice.textContent =
        "Select an exact location on the map or enter coordinates.";
  });
  map.on("error", () => {
    if (!disposed && !usable) setOff();
  });
  map.on("click", (e) => {
    if (usable) onPick(e.lngLat.lat, e.lngLat.lng);
  });
  if (centerButton)
    centerButton.onclick = () => {
      if (usable) {
        const c = map.getCenter();
        onPick(c.lat, c.lng);
      }
    };
  return {
    set,
    remove: () => {
      disposed = true;
      clearTimeout(timer);
      map.remove();
    },
    isUsable: () => usable,
  };
}
function bindMap() {
  const revision = ++mapRevision;
  servicePicker?.remove();
  partnerPicker?.remove();
  servicePicker = partnerPicker = null;
  const service = $("#serviceMap"),
    partner = $("#partnerMap");
  if (!service && !partner) return;
  const bind = (make) => {
    if (revision !== mapRevision) return;
    if (service)
      servicePicker = make(
        service,
        pinState,
        setPin,
        $("#pinLabel"),
        $("#serviceCenter"),
        $("#serviceFallback"),
      );
    if (partner)
      partnerPicker = make(
        partner,
        pointOf(partnerLat()?.value, partnerLng()?.value),
        setPartnerPin,
        $("#partnerPinLabel"),
        $("#partnerCenter"),
      );
  };
  if (mapProvider.provider !== "openfreemap") {
    bind(newPicker);
    return;
  }
  loadVectorMap()
    .then(() =>
      bind((...args) => {
        try {
          return vectorPicker(...args);
        } catch {
          return newPicker(...args);
        }
      }),
    )
    .catch(() => bind(newPicker));
}
views.artists = () =>
  intro(
    "Find an <em>artist</em>",
    "Browse Pune artists or use your location to see who can come to you.",
    "Discover",
  ) +
  `<div class="card form">${field("Search artists or services", "query", "search", q.get("q") || "", 'id="searchArtists" placeholder="Try bridal makeup"')}<div class="row">${action("Find artists near you", "nearby", "primary")}<button type="button" class="btn" id="browseAll" data-action="browse-all" hidden>Show all artists</button></div><p class="muted" id="nearbyStatus" role="status">Use your location where the appointment will take place.</p><div class="row" id="filters" aria-label="Categories">${["All", ...listedCategories()].map((c) => `<button class="chip" data-category="${esc(c)}" aria-pressed="${selectedCat === c}">${categoryFilterIcon(c)}<span>${esc(c)}</span></button>`).join("")}</div></div><p class="section muted" id="resultCount" aria-live="polite"></p><div class="grid g2" id="artistList"></div>`;
function updateArtists() {
  const input = $("#searchArtists");
  if (!input) return;
  const query = input.value.trim().toLowerCase();
  const list = (nearby ?? artists).filter(
    (a) =>
      !a.banned &&
      listedCategories().includes(a.category) &&
      (selectedCat === "All" || a.category === selectedCat) &&
      [a.name, a.category, a.area, ...a.services.map((s) => s[0])]
        .join(" ")
        .toLowerCase()
        .includes(query),
  );
  $("#browseAll").hidden = nearby === null;
  $("#resultCount").textContent = list.length
    ? list.length +
      (nearby === null ? " Pune" : " nearby") +
      " artist" +
      (list.length === 1 ? "" : "s")
    : nearby?.length === 0
      ? "No artists cover this location yet."
      : "No artists match your filters.";
  $("#artistList").innerHTML = list.map((a) => artistCard(a)).join("");
}
async function findNearby(button) {
  const status = $("#nearbyStatus");
  if (!navigator.geolocation || !window.isSecureContext) {
    status.textContent =
      "Location search needs HTTPS or localhost. You can still browse Pune artists.";
    return;
  }
  button.disabled = true;
  status.textContent = "Getting your location…";
  try {
    const position = await new Promise((resolve, reject) =>
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        timeout: 10000,
        maximumAge: 0,
        enableHighAccuracy: true,
      }),
    );
    const point = pointOf(position.coords.latitude, position.coords.longitude);
    if (!point) throw Error("Location unavailable.");
    status.textContent = "Finding artists who cover your location…";
    $("#artistList").setAttribute("aria-busy", "true");
    $("#artistList").innerHTML = skeletonCards(4);
    const result = await api(
      "/nearby?" + new URLSearchParams({ lat: point.lat, lng: point.lng }),
    );
    nearby = result.artists || [];
    if (nearby.length) {
      pinState = { ...point, pin: "" };
      persistServicePin();
    }
    status.textContent = nearby.length
      ? "Showing artists who cover your location, closest first."
      : "No artists cover this location yet. You can still browse all Pune artists.";
    updateArtists();
  } catch (e) {
    nearby = null;
    updateArtists();
    status.textContent =
      e.code === 1
        ? "Location access was denied. You can still browse artists by name, service, or area."
        : e.code === 2 || e.code === 3
          ? "Could not get your location. Try again or browse all artists."
          : "Could not finish the nearby search. Try again or browse all artists.";
  } finally {
    $("#artistList").removeAttribute("aria-busy");
    button.disabled = false;
  }
}
function artistPortfolio(a) {
  const photos = (a.portfolioPhotos || []).filter(safeURL);
  return `<section class="card section artist-portfolio" aria-label="Portfolio photos"><p class="eyebrow">Portfolio photos</p>
 <div class="grid g2 portfolio-grid" id="artist-portfolio-grid">${photos.length ? photos.map((url, i) => photoButton(localPhoto(url, a.name + " portfolio photo " + (i + 1)), a.name + " portfolio photo " + (i + 1), i >= 4 ? "portfolio-extra" : "")).join("") : '<p class="muted">No portfolio photos yet.</p>'}</div>
 ${photos.length > 4 ? `<button type="button" class="btn portfolio-more" data-action="portfolio-more" aria-expanded="false" aria-controls="artist-portfolio-grid"><span>View all</span>${chevron}</button>` : ""}</section>`;
}
views.artist = () => {
  const a = currentArtist();
  if (!artists.some((x) => x.id === a.id)) return views["404"]();
  return `<div class="grid g2"><div>${artistPortrait(a, "profile-portrait", true, true)}${artistPortfolio(a)}</div><div class="stack"><div class="card"><p class="eyebrow">${esc(a.category)} artist · ${esc(a.area)}</p><h1>${esc(a.name)}</h1><p class="rating">★ ${esc(a.rating ?? "New")} (${a.reviews} reviews)</p><p class="muted">${a.years} years of experience. At-home appointments for special occasions.</p>${canBook(a) ? btn("Book now →", artistLink(a, "book")) : status("Not taking bookings")}</div><div class="card"><h2>Services</h2>${a.services.map((s, i) => `<div class="panel row between"><div><strong>${esc(s[0])}</strong></div>${canBook(a) ? btn(money(s[1]), artistLink(a, "book") + "&service=" + i, "") : `<strong>${money(s[1])}</strong>`}</div>`).join("")}</div><div class="card"><h2>Reviews</h2>${
    reviews
      .filter((r) => r.artist === a.name && !r.hidden)
      .map(
        (r) =>
          `<p><strong class="rating">${"★".repeat(r.rating)}</strong> ${esc(r.text)} <small>· ${esc(r.name)}</small></p>`,
      )
      .join("") || '<p class="muted">No reviews yet.</p>'
  }</div></div></div>`;
};
const loginNext = () => {
  const v = q.get("next") || "";
  return /^(?:book|booking|bookings|account)\.html(?:\?[^#]*)?$/.test(v)
    ? v
    : "account.html";
};
const authLink = (pageName) =>
  pageName +
  ".html" +
  (q.has("next") ? "?next=" + encodeURIComponent(loginNext()) : "");
const postAuthRoute = () =>
  me?.role === "customer" ? loginNext() : profileRoute() + ".html";
views.login = () =>
  intro(
    "Welcome <em>back</em>",
    "Sign in to your account.",
    "Find Your Artist",
  ) +
  `<div class="card"><form class="form" data-form="login">${field("Email or phone", "identity", "text", "", 'required autocomplete="username"')}${field("Password", "password", "password", "", 'required autocomplete="current-password"')}<button class="btn primary">Sign in</button></form><hr class="divider"><p class="auth-alt">New to Find Your Artist? <a href="${authLink("register")}">Create a customer account</a></p></div>`;
views.register = () =>
  intro(
    "Create an <em>account</em>",
    "Register to book and manage your appointments.",
    "Find Your Artist",
  ) +
  `<div class="card"><form class="form" data-form="register">${field("Full name", "name", "text", "", 'required autocomplete="name"')}${field("Email", "email", "email", "", 'required autocomplete="email"')}${field("Phone", "phone", "tel", "", 'required autocomplete="tel"')}${field("Password", "password", "password", "", 'required minlength="10" autocomplete="new-password"')}<p class="muted">Use at least 10 characters.</p><button class="btn primary">Create account</button></form><hr class="divider"><p class="auth-alt">Already registered? <a href="${authLink("login")}">Sign in</a></p></div>`;
views["admin-profile"] = () =>
  intro("Admin profile", "Your signed-in account.", "Admin workspace") +
  `<section class="card"><h2>Account details</h2><dl class="admin-account-info"><dt>Name</dt><dd>${esc(me?.name || "Not provided")}</dd><dt>Email</dt><dd>${esc(me?.email || "Not provided")}</dd><dt>Phone</dt><dd>${esc(me?.phone || "Not provided")}</dd><dt>Role</dt><dd>Administrator</dd></dl><div class="row">${btn("Open dashboard", "admin-dashboard.html")}${action("Sign out", "logout")}</div></section>`;
views.about = () =>
  intro(
    "Beauty, on <em>your terms.</em>",
    "An at-home beauty marketplace for special events and everyday appointments.",
    "About Find Your Artist",
  ) +
  `<div class="grid g2"><div class="card">${img("team", "A professional kit of makeup brushes and tools", "profile-art")}</div><div class="stack"><article class="card"><h2>From search to appointment</h2><p>Browse a portfolio, check the artist can reach your address, and select an available slot.</p></article><article class="card"><h2>Made for your occasion</h2><p>Explore at-home makeup, mehndi, nail and hair services in Pune.</p>${btn("Browse artists", "artists.html", "")}</article></div></div>`;
views.contact = () =>
  intro(
    "Let’s <em>talk.</em>",
    "Questions about a booking, a service or joining as an artist? Send us a message.",
    "Contact Find Your Artist",
  ) +
  `
 <div class="contact-layout"><section class="card contact-form"><h2>Send a message</h2>
 <form class="form" data-form="contact" action="/api/contact" method="post">
   ${field("Your name", "name", "text", profile.name, 'required minlength="2" maxlength="100" autocomplete="name"')}
   ${field("Email address", "email", "email", profile.email, 'required maxlength="254" autocomplete="email"')}
   <label>Message<textarea name="message" rows="6" required minlength="10" maxlength="3000" aria-describedby="contact-message-tip"></textarea></label>
   <small id="contact-message-tip">For booking questions, include your booking reference. Don’t include passwords or payment details.</small>
   <label class="contact-trap" aria-hidden="true">Leave blank<input name="website" tabindex="-1" autocomplete="off" maxlength="200"></label>
   <div><button class="btn primary" type="submit">${icon("email")} Send message</button></div>
   <p class="contact-result" role="status" tabindex="-1" hidden></p>
 </form></section>
 <aside class="card contact-aside"><p class="eyebrow">Find Your Artist</p><h2>Get in touch</h2><p>Prefer to call or email directly? You can also find us on Instagram.</p>${contactChannels()}<hr class="divider"><a href="bookings.html">My bookings →</a></aside>
 </div>`;
views.policy = () =>
  intro("Policies", "Information about availability, bookings, and payments.") +
  `<div class="stack">
 <section class="card form" id="cancellations"><h2>Cancellation and refunds</h2>
 <p>The cancellation window starts when your booking is <strong>confirmed</strong>, not when your appointment is scheduled. For customer cancellations, any refund is calculated on the amount you paid through Find Your Artist, not the unpaid balance.</p>
 <dl class="refund-tiers"><div><dt>Less than 48 hours after confirmation</dt><dd>100% refund</dd></div><div><dt>48 hours to less than 7 days after confirmation</dt><dd>50% refund</dd></div><div><dt>7 days or more after confirmation</dt><dd>No refund</dd></div></dl>
 <p>Open <a href="bookings.html">My bookings</a>, select the booking, and choose <strong>Request cancellation</strong>. If you can’t cancel there, contact support using your booking details or receipt. An admin reviews every request, including those with no refund due. The booking stays confirmed until Razorpay accepts an applicable refund or an admin approves a no-refund cancellation.</p>
 <p>If the artist or platform cancels, contact support. The customer-cancellation terms above do not apply to that case.</p></section>
 <section class="card" id="privacy"><h2>Privacy</h2><p>We use your account and service address to arrange your booking. If you send a message through our contact form, we use your name, email address and message to respond. After confirmation, your assigned artist can see your name and service address. Your phone number and email address are not shown to the artist.</p></section>
 <section class="card" id="terms"><h2>Terms and conditions</h2><p>Pay the 20% advance at checkout. Pay the remaining balance directly to your service partner after the appointment. Availability is confirmed when your advance is verified.</p></section></div>`;
views["404"] = () =>
  `<div class="card center"><p class="eyebrow">404</p><h1>That page moved</h1><p>Let’s get you back to the artists.</p>${btn("Back to home", "index.html")}</div>`;
let bookingDay = puneDate(),
  picked = -1,
  availableSlots = [],
  confirmedSlots = [],
  slotsRevision = 0,
  checkoutPending = false;
let slotMessage = "",
  nextOpenDate = "";
const chosenService = () =>
  currentArtist().services.find(
    (item) => item[0] === $("input[name=bookingService]:checked", main)?.value,
  );
const dayLabel = (d) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(new Date(d + "T12:00:00+05:30"));
async function loadSlots({ findNext = false } = {}) {
  const revision = ++slotsRevision;
  availableSlots = [];
  confirmedSlots = [];
  picked = -1;
  nextOpenDate = "";
  if (!$("#slotChoices")) return;
  if (!pinState || !bookingDay) {
    slotMessage = "";
    updateBook();
    return;
  }
  slotMessage = "Checking available times…";
  updateBook();
  const pid = encodeURIComponent(currentArtist().id);
  const coordinates = { lat: pinState.lat, lng: pinState.lng };
  try {
    if (findNext) {
      const cal = await api(
        "/artists/" + pid + "/availability?" + new URLSearchParams(coordinates),
      );
      if (revision !== slotsRevision) return;
      const dateInput = $("[name=appointmentDate]");
      if (cal.minDate) dateInput.min = cal.minDate;
      if (cal.maxDate) dateInput.max = cal.maxDate;
      const available =
        cal.dates?.find((x) => x.date === bookingDay) || cal.dates?.[0];
      if (available) {
        const moved = bookingDay !== available.date;
        bookingDay = available.date;
        dateInput.value = bookingDay;
        availableSlots = available.slots || [];
        confirmedSlots = available.confirmedSlots || [];
        slotMessage = moved
          ? "Showing the next available day: " + dayLabel(bookingDay) + "."
          : "";
      } else {
        slotMessage =
          cal.message ||
          "There are no open dates for this address in the next 30 days.";
        const result = await api(
          "/artists/" +
            pid +
            "/slots?" +
            new URLSearchParams({ date: bookingDay, ...coordinates }),
        );
        if (revision !== slotsRevision) return;
        availableSlots = result.slots || [];
        confirmedSlots = result.confirmedSlots || [];
      }
    } else {
      const result = await api(
        "/artists/" +
          pid +
          "/slots?" +
          new URLSearchParams({ date: bookingDay, ...coordinates }),
      );
      if (revision !== slotsRevision) return;
      availableSlots = result.slots || [];
      confirmedSlots = result.confirmedSlots || [];
      slotMessage = result.message || "";
      if (!availableSlots.length) {
        const cal = await api(
          "/artists/" +
            pid +
            "/availability?" +
            new URLSearchParams(coordinates),
        );
        if (revision !== slotsRevision) return;
        nextOpenDate =
          (cal.dates?.find((d) => d.date > bookingDay) || cal.dates?.[0])
            ?.date || "";
      }
    }
  } catch (error) {
    if (revision !== slotsRevision) return;
    slotMessage = availableSlots.length
      ? ""
      : slotMessage && slotMessage !== "Checking available times…"
        ? slotMessage
        : error.message;
  }
  if (revision === slotsRevision) updateBook();
}
views.book = () => {
  const a = currentArtist(),
    requested = Number(q.get("service")),
    i =
      Number.isInteger(requested) &&
      requested >= 0 &&
      requested < a.services.length
        ? requested
        : 0;
  if (!canBook(a) || !a.services.length)
    return (
      intro(
        "Booking unavailable",
        "This artist is not taking new bookings right now.",
        "Booking",
      ) + btn("Browse other artists", "artists.html", "")
    );
  const max = new Date(bookingDay + "T00:00:00Z");
  max.setUTCDate(max.getUTCDate() + 30);
  return (
    intro(
      "Book your <em>appointment</em>",
      "Choose one service, an address, and your appointment time.",
      "Booking",
    ) +
    `<div class="grid g2"><div class="stack"><section class="card row">${artistPortrait(a, "booking-portrait", false, true)}<div><strong>${esc(a.name)}</strong><p class="muted">${esc(a.category)} · ${esc(a.area)}</p></div></section><section class="card form"><h2>Service address</h2>${field("House and street", "street", "text", profile.address || "", 'id="street" required')}${field("PIN code", "pin", "text", pinState?.pin || "", 'id="pin" inputmode="numeric" maxlength="6" required')}${field("Contact phone", "bookingPhone", "tel", profile.phone, 'id="bookingPhone" required autocomplete="tel"')}${pinPanel()}</section><section class="card form"><fieldset class="form service-picker"><legend>Choose one service</legend>${a.services.map((item, n) => `<label class="panel"><span><input type="radio" name="bookingService" value="${esc(item[0])}" ${i === n ? "checked" : ""}> ${esc(item[0])}</span> <strong>${money(item[1])}</strong></label>`).join("")}</fieldset>${field("Appointment date", "appointmentDate", "date", bookingDay, `min="${puneDate()}" max="${max.toISOString().slice(0, 10)}"`)}<div><h3>Select an appointment slot</h3><p class="muted" id="slotNote" role="status" hidden></p><div class="row" id="slotChoices"></div><p class="muted">Your appointment runs from the start to the end shown.</p></div></section></div><div class="stack"><section class="card" id="paymentSummary"></section><p class="notice" id="checkoutError" role="alert" tabindex="-1" hidden></p>${supportBlock()}</div></div>`
  );
};
function updateBook() {
  const summary = $("#paymentSummary"),
    slots = $("#slotChoices");
  if (!summary || !slots) return;
  const service = chosenService(),
    t = availableSlots[picked];
  const total = Number(service?.[1] || 0) + Number(t?.surcharge || 0);
  const advance = Math.round(total * 20) / 100;
  const note = $("#slotNote");
  note.hidden = !slotMessage || !availableSlots.length;
  note.textContent = slotMessage;
  const empty = pinState
    ? bookingDay
      ? slotMessage || "No open times for this date."
      : "Choose a date."
    : "Select the service location first.";
  const choices = [
    ...availableSlots.map((w, i) => ({ ...w, i })),
    ...confirmedSlots.map((w) => ({ ...w, taken: true })),
  ].sort((a, b) => a.start.localeCompare(b.start));
  slots.innerHTML =
    choices
      .map((w) =>
        w.taken
          ? `<button type="button" disabled class="chip slot-taken">${slotText(w)} · Booked</button>`
          : `<button type="button" class="chip" data-action="slot:${w.i}" aria-pressed="${picked === w.i}">${slotText(w)}</button>`,
      )
      .join("") +
    (!availableSlots.length
      ? `<p class="muted" role="status">${esc(empty)}</p>${nextOpenDate ? action("Show " + dayLabel(nextOpenDate), "next-available") : ""}`
      : "");
  summary.innerHTML = `<h2>Booking summary</h2><p><strong>${service ? esc(service[0]) : "Choose one service."}</strong></p><p class="panel">${t ? slotText(t) : "Choose an available time to continue."}</p><div class="moneyline"><span>Estimated total</span><strong>${money(total)}</strong></div><div class="moneyline"><span>Advance (20%)</span><strong>${money(advance)}</strong></div><div class="moneyline"><span>Balance after service</span><strong>${money(total - advance)}</strong></div><hr class="divider"><button class="btn primary full" type="button" data-action="pay" ${t && service && !checkoutPending ? "" : "disabled"}>Pay advance →</button>${checkoutPhase ? brushLoader(checkoutPhase) : ""}`;
}
let checkoutScript = null,
  checkoutPhase = "";
function keepPaymentReference(id, e) {
  if (/^[a-f0-9-]{12}$/i.test(e?.reference || "")) {
    try {
      sessionStorage.setItem("fya-payment-ref:" + id, e.reference);
    } catch {}
  }
}
function paymentReference() {
  try {
    const ref =
      sessionStorage.getItem("fya-payment-ref:" + bookingId(q.get("id"))) || "";
    return /^[a-f0-9-]{12}$/i.test(ref)
      ? `<p class="muted">Payment check reference: ${esc(ref)}</p>`
      : "";
  } catch {
    return "";
  }
}

function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  if (!checkoutScript)
    checkoutScript = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.async = true;
      const finish = (err) => {
        clearTimeout(timer);
        if (err) {
          script.remove();
          checkoutScript = null;
          reject(Error("Payment checkout is unavailable. Please try again."));
        } else resolve();
      };
      const timer = setTimeout(() => finish(true), 10000);
      script.onload = () => finish(!window.Razorpay);
      script.onerror = () => finish(true);
      document.head.append(script);
    });
  return checkoutScript;
}
async function checkout() {
  const slot = availableSlots[picked],
    service = chosenService();
  const address = $("#street").value.trim(),
    pin = $("#pin").value.trim(),
    phone = $("#bookingPhone").value.trim();
  if (
    !slot ||
    !service ||
    !pinState ||
    !address ||
    !/^\d{6}$/.test(pin) ||
    !phone
  )
    throw Error(
      "Enter a service address, six-digit PIN code and contact phone, then choose one service and a slot.",
    );

  if (checkoutPending) return;
  checkoutPending = true;
  checkoutPhase = "Opening secure checkout…";
  updateBook();
  const problem = $("#checkoutError");
  if (problem) {
    problem.hidden = true;
    problem.textContent = "";
  }
  let closeCreatedAttempt = null;
  try {
    await loadCheckout();
    const result = await api("/bookings", "POST", {
      artistId: currentArtist().id,
      date: bookingDay,
      slotId: slot.id,
      service: service[0],
      address,
      pin,
      lat: pinState.lat,
      lng: pinState.lng,
      phone,
    });
    const bookingUrl =
      "booking.html?id=" + encodeURIComponent(result.bookingId) + "&check=1";
    const orderPath = "/bookings/" + encodeURIComponent(result.bookingId);
    let finishing = false;
    const release = async () => {
      if (finishing) return;
      finishing = true;
      checkoutPhase = "Checking this payment attempt…";
      updateBook();
      try {
        const outcome = await api(orderPath + "/abandon", "POST");
        if (outcome.checking) {
          location.href = bookingUrl;
          return;
        }
        checkoutPhase = "";
        checkoutPending = false;
        await loadSlots();
        toast("Checkout closed. No booking was created.");
      } catch (e) {
        // The provider could still have a payment. Don't encourage a duplicate attempt.
        keepPaymentReference(result.bookingId, e);
        location.href = bookingUrl;
      }
    };
    closeCreatedAttempt = release;
    // const gateway=new Razorpay({...result.razorpay,name:'Find Your Artist',description:'Appointment advance',prefill:{name:profile.name,email:profile.email,contact:phone},modal:{ondismiss:release},
    //  handler:async payment=>{finishing=true;checkoutPhase='Verifying your payment…';updateBook();try{await api(orderPath+'/verify','POST',payment);}catch(e){keepPaymentReference(result.bookingId,e);}finally{location.href=bookingUrl;}}
    // });
    // gateway.on('payment.failed',()=>{
    //  try{gateway.close?.();}catch{}
    //  void release();
    // });
    // checkoutPhase='';updateBook();gateway.open();
    const gateway = new Razorpay({
      ...result.razorpay,
      name: "Find Your Artist",
      description: "Appointment advance",
      prefill: { name: profile.name, email: profile.email, contact: phone },
      modal: { ondismiss: release },
      handler: async (payment) => {
        finishing = true;
        checkoutPhase = "Verifying your payment…";
        updateBook();
        try {
          await api(orderPath + "/verify", "POST", payment);
        } catch (e) {
          keepPaymentReference(result.bookingId, e);
        } finally {
          location.href = bookingUrl;
        }
      },
    });
    checkoutPhase = "";
    updateBook();
    gateway.open();
  } catch (e) {
    if (closeCreatedAttempt) await closeCreatedAttempt();
    checkoutPhase = "";
    checkoutPending = false;
    if (e.status === 409) await loadSlots();
    else updateBook();
    if (problem) {
      problem.textContent =
        e.message +
        (e.code ? " (" + e.code + ")" : "") +
        (e.reference ? " Reference: " + e.reference + "." : "");
      problem.hidden = false;
      problem.focus();
    } else throw e;
  }
}
const currentOrder = () =>
  q.has("id") ? orders.find((o) => o.id === bookingId(q.get("id"))) : orders[0];
const checkingBooking =
  page === "booking" &&
  q.get("check") === "1" &&
  /^FYA-\d{8}$/.test(bookingId(q.get("id")));
let bookingCheckExpired = false,
  bookingCheckMessage = "";
const checkingBookingView = () =>
  bookingCheckExpired
    ? `<section class="card center"><h1>Booking not confirmed</h1><p>${esc(bookingCheckMessage || "If you paid, don’t pay again yet. Check My bookings or contact support with the reference below.")}</p><p>Reference: ${esc(bookingId(q.get("id")))}</p>${paymentReference()}<div class="row">${btn("My bookings", "bookings.html")}${btn("Check again", "booking.html?id=" + encodeURIComponent(bookingId(q.get("id"))) + "&check=1", "")}</div>${supportBlock()}</section>`
    : `<section class="card center"><h1>Checking your payment</h1>${brushLoader("Checking for booking confirmation…")}<p>This page checks for up to two minutes. You can also look in My bookings.</p>${paymentReference()}${btn("My bookings", "bookings.html", "")}</section>`;
views.bookings = () =>
  intro("My <em>bookings</em>", "Review your appointments and their status.") +
  `<div class="grid g2">${orders.map((o) => `<article class="card"><div class="row between">${status(o.status)} <small>${esc(o.id)}</small></div><h3>${esc(o.service)}</h3><p>${esc(o.artistName || artistBy(o.artist).name)} · ${esc(o.date + " · " + o.time)}</p>${btn("View booking", "booking.html?id=" + encodeURIComponent(o.id), "")}</article>`).join("") || '<p class="card">No bookings yet.</p>'}</div>`;
views.booking = () => {
  const o = currentOrder();
  if (!o) return checkingBooking ? checkingBookingView() : views["404"]();
  const done = o.status === "Completed";
  return `<section class="card center">${o.status === "Confirmed" ? '<div class="check" aria-hidden="true">✓</div>' : ""}<p class="eyebrow">Booking ${esc(o.id)}</p><h1>${o.status === "Confirmed" ? "Booking <em>confirmed!</em>" : "Booking details"}</h1><p>${status(o.status)}</p>${o.status === "Confirmed" && o.cancelRequested ? '<p class="notice">Cancellation requested. Your booking stays confirmed while the admin reviews it.</p>' : ""}<div class="panel"><div class="booking-artist-summary">${artistPortrait({ name: o.artistName || artistBy(o.artist).name, profilePhoto: o.artistPhoto }, "booking-portrait", false, true)}<div><h3>${esc(o.service)}</h3><p>${esc(o.artistName || artistBy(o.artist).name)} · ${esc(o.date + " · " + o.time)}</p></div></div><p class="muted">${esc(personFor(o).address || "Address not recorded")}</p><div class="moneyline"><span>Total</span><strong>${money(o.total)}</strong></div><div class="moneyline"><span>Advance paid</span><strong>${money(advancePaid(o))}</strong></div><div class="moneyline"><span>Balance remaining</span><strong>${money(balanceRemaining(o))}</strong></div>${o.refundAmount != null ? `<div class="moneyline"><span>Refund</span><strong>${money(o.refundAmount)}</strong></div>` : ""}</div>${supportBlock()}<hr class="divider"><div class="row" style="justify-content:center">${advancePaid(o) > 0 ? btn("Download receipt", "/api/bookings/" + encodeURIComponent(o.id) + "/receipt", "") : ""}${btn("My bookings", "bookings.html")}${o.status === "Confirmed" && !o.cancelRequested ? action("Request cancellation", "cancel:" + o.id) : ""}</div></section>${done ? `<section class="card section"><h2>Review your service</h2>${o.reviewed || reviews.some((r) => r.order === o.id || r.bookingId === o.id) ? "<p>Your review is saved.</p>" : `<form class="form" data-form="review" data-id="${esc(o.id)}">${select("Rating", "rating", ["5", "4", "3", "2", "1"], "5")}<label>Your review<textarea name="text" required maxlength="250"></textarea></label><button class="btn primary">Save review</button></form>`}</section>` : ""}`;
};
views.account = () =>
  intro("My <em>profile</em>", "Manage your contact information.") +
  `<section class="card"><form class="form" data-form="profile">${field("Name", "name", "text", profile.name, "required")}${field("Email", "email", "email", profile.email, "required")}${field("Phone number", "phone", "tel", profile.phone, 'required autocomplete="tel"')}${field("Service address", "address", "text", profile.address)}<button class="btn primary">Save profile</button></form></section>`;
views["partner-orders"] = () =>
  intro("Partner orders", "Manage your appointments.", "Partner workspace") +
  `<div class="card stack"><div class="row" id="partnerFilters">${["All", ...bookingStatuses].map((s) => `<button class="chip" data-action="partner-filter:${s}" aria-pressed="${s === "All"}">${s}</button>`).join("")}</div><div id="partnerRows"></div></div>`;
const orderHeads = [
  "Booking",
  "Customer",
  "Service",
  "When",
  "Total",
  "Status",
];
const adminOrderHeads = [
  "Booking",
  "Customer",
  "Service",
  "When",
  "Total",
  "Advance paid",
  "Balance remaining",
  "Status",
  "Action",
];
const renderPartner = (filter = "All") => {
  $("#partnerRows").innerHTML = table(
    orderHeads,
    bookingRows(
      orders.filter(
        (o) =>
          o.artist === me?.artistId &&
          (filter === "All" || o.status === filter),
      ),
      "partner",
    ),
  );
};

views["partner-order"] = () => {
  const o = currentOrder();
  if (!o || o.artist !== me?.artistId) return views["404"]();
  const form =
    o.status === "Confirmed" && o.canComplete && !o.cancelRequested
      ? `<form class="form panel" data-form="complete-order" data-id="${esc(o.id)}">
 <label class="row"><span><input type="checkbox" name="balanceReceived" value="yes" required> I confirm I completed the appointment and received the remaining balance.</span></label>
 <div><button class="btn primary">Mark completed</button></div></form>`
      : "";
  return (
    intro("Order " + esc(o.id), "Partner order detail") +
    `<div class="card stack"><div class="row between"><h2>${esc(o.service)}</h2>${status(o.status)}</div>
 <p>${esc(o.date + " · " + o.time)}</p>${personFor(o).address ? `<p>${esc(o.name)} · ${esc(personFor(o).address)}</p>` : ""}
 <p>Balance to collect: <strong>${money(balanceRemaining(o))}</strong></p>
 ${o.status === "Confirmed" && o.cancelRequested ? '<p class="notice">The customer has requested cancellation. An admin is reviewing the request.</p>' : ""}
 ${o.status === "Confirmed" && !o.canComplete && !o.cancelRequested ? '<p class="muted">Mark the appointment complete after the appointment day has ended and the balance is paid.</p>' : ""}${form}
 <div>${btn("Back to orders", "partner-orders.html", "")}</div></div>`
  );
};
const leaveSetFor = (id) => new Set(leaveDates[id] || []);
const isOff = (id, day) => leaveSetFor(id).has(day);
let leaveMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let pendingDays = new Set();
const leaveWidget = () =>
  `<section class="card form"><h2>Time off</h2><p>Choose one or more full days. They block new bookings as soon as you save, with no admin approval. Existing bookings aren’t cancelled.</p><div id="leaveCalendar"></div><div class="row">${action("Save days off", "leave-save", "primary")}</div></section>`;
function renderLeaveCalendar() {
  const node = $("#leaveCalendar");
  if (!node) return;
  const year = leaveMonth.getFullYear(),
    month = leaveMonth.getMonth(),
    today = puneDate(),
    blank = (leaveMonth.getDay() + 6) % 7,
    last = new Date(year, month + 1, 0).getDate();
  const inMonth = Array.from({ length: last }, (_, i) => {
    const d = new Date(year, month, i + 1),
      key = dateISO(d),
      selected = pendingDays.has(key);
    return `<button type="button" class="chip" data-action="leave-day:${key}" aria-label="${esc(d.toLocaleDateString("en-IN", { dateStyle: "full" }))}" aria-pressed="${selected}" ${key < today ? "disabled" : ""}>${i + 1}</button>`;
  }).join("");
  const chosen = [...pendingDays].filter((k) => k >= today).sort();
  node.innerHTML = `<div class="row between"><h3>${esc(leaveMonth.toLocaleDateString("en-IN", { month: "long", year: "numeric" }))}</h3><div class="row">${action("Previous month", "leave-prev")}${action("Next month", "leave-next")}</div></div><div class="day-grid">${["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => `<small>${d}</small>`).join("")}${"<span></span>".repeat(blank)}${inMonth}</div><p>${chosen.length} upcoming day(s) selected.</p>${chosen.map((k) => `<span class="tag leave-date">${esc(k)}</span>`).join("")}`;
}
views["partner-schedule"] = () =>
  intro(
    "My schedule",
    "Upcoming appointments and days off.",
    "Partner workspace",
  ) +
  `<div class="grid g2"><section class="card"><h2>Upcoming</h2><div class="stack">${
    orders
      .filter(
        (o) =>
          o.artist === me?.artistId &&
          o.dateKey >= puneDate() &&
          o.status === "Confirmed",
      )
      .map(
        (o) =>
          `<a class="panel" href="partner-order.html?id=${encodeURIComponent(o.id)}"><strong>${esc(o.service)}</strong><br>${esc(o.date + " · " + o.time)}</a>`,
      )
      .join("") || "<p>No upcoming appointments.</p>"
  }</div></section>${leaveWidget()}</div>`;
views["partner-profile"] = () => {
  const a = artistBy(me?.artistId);
  return (
    intro(
      "My artist profile",
      "Your business profile, earnings and days off.",
      "Partner workspace",
    ) +
    `<div class="grid g2"><section class="card">${profileImage(a, "Photo for " + a.name, "profile-art", true)}<h2>${esc(a.name)}</h2><p>${esc(a.category + " · " + a.area)} · ${esc(a.years || 0)} years</p><p>${esc(a.bio || "")}</p><p><strong>Working days:</strong> ${workdays(a).join(", ") || "None · unavailable"}</p>${
      hoursFor(a)
        .map((w) => `<p>${slotText(w)}</p>`)
        .join("") || "<p>No slot hours configured.</p>"
    }<h3>Portfolio</h3><div class="grid g2">${portfolioImages(a)}</div></section><div class="stack"><section class="card"><h2>Total earnings</h2><p class="price">${money(partnerIncome(a.id))}</p><small>Amounts collected on completed orders, less refunds and before fees. Not a payout balance.</small></section><section class="card"><h2>Services</h2>${a.services.map((s) => `<p>${esc(s[0])} · ${money(s[1])}</p>`).join("")}</section><section class="card"><h2>Reviews</h2>${
      reviews
        .filter((r) => r.artist === a.name && !r.hidden)
        .map((r) => `<p class="panel">${esc(r.text)}</p>`)
        .join("") || "<p>No reviews.</p>"
    }</section></div></div><div class="section">${leaveWidget()}</div>`
  );
};
const metrics = {
  advance: { scope: "total", month: dateISO(new Date()).slice(0, 7) },
  completed: { scope: "total", month: dateISO(new Date()).slice(0, 7) },
};
function metricValue(key, m) {
  const subset = orders.filter(
    (o) =>
      (m.scope === "total" || orderMonth(o) === m.month) &&
      (key === "advance"
        ? paidStatuses.includes(o.status)
        : o.status === "Completed"),
  );
  return subset.reduce(
    (sum, o) => sum + (key === "advance" ? advancePaid(o) : o.total),
    0,
  );
}
const periodLabel = (m) =>
  m.scope === "total"
    ? "All appointments"
    : m.month
      ? new Date(m.month + "-01T00:00:00Z").toLocaleDateString("en-IN", {
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        })
      : "No month selected";
const metricCard = (key, label) => {
  const m = metrics[key];
  return `<section class="card metric-card" aria-labelledby="metric-title-${key}">
  <header><span class="metric-icon">${icon(key === "advance" ? "wallet" : "calendar")}</span><h3 id="metric-title-${key}">${label}</h3></header>
  <div class="metric-result" aria-live="polite" aria-atomic="true"><strong id="metric-${key}">${money(metricValue(key, m))}</strong><span class="muted" id="metric-period-${key}">${periodLabel(m)}</span></div>
  <fieldset class="metric-switch"><legend class="sr-only">${label} period</legend>
   ${[
     ["total", "Total"],
     ["monthly", "Monthly"],
   ]
     .map(
       ([v, copy]) =>
         `<label><input type="radio" name="scope-${key}" value="${v}" ${m.scope === v ? "checked" : ""}><span>${copy}</span></label>`,
     )
     .join("")}
  </fieldset>
  <div class="metric-month" id="metric-month-${key}" ${m.scope === "total" ? "hidden" : ""}>${field("Appointment month", "month-" + key, "month", m.month)}</div></section>`;
};
views["admin-dashboard"] = () =>
  intro(
    "Admin dashboard",
    "A quick look at activity across the marketplace. Monthly figures use appointment month.",
    "Admin workspace",
  ) +
  `<div class="grid g2 dashboard-counts"><div class="card kpi"><small>Appointments today</small><strong>${orders.filter((o) => o.dateKey === puneDate() && paidStatuses.includes(o.status)).length}</strong></div><div class="card kpi"><small>Active partners</small><strong>${artists.filter(canBook).length}</strong></div></div>
<section class="dashboard-financials" aria-labelledby="financial-title"><h2 id="financial-title">Booking totals</h2><div class="grid g2 dashboard-metrics">${metricCard("advance", "Confirmed advance")}${metricCard("completed", "Completed value")}</div></section>
<div class="card section"><div class="row between"><h2>Recent bookings</h2>${btn("All orders", "admin-orders.html", "")}</div>${table(adminOrderHeads, bookingRows(orders.slice(0, 5)))}</div>
<div class="grid g2 section"><div class="card"><h2>Top partners</h2>${artists
    .filter((a) => Number(a.reviews) > 0)
    .sort(
      (a, b) =>
        Number(b.rating) - Number(a.rating) ||
        Number(b.reviews) - Number(a.reviews),
    )
    .slice(0, 3)
    .map(
      (a) =>
        `<p>${esc(a.name)} <span class="rating">★ ${esc(a.rating ?? "New")}</span></p>`,
    )
    .join("")}</div><div class="card"><h2>Recent admin changes</h2>${
    log
      .slice(0, 5)
      .map(
        (e) =>
          `<p>${esc(typeof e === "string" ? e : e.action || "Updated")}</p>`,
      )
      .join("") || '<p class="muted">No recent changes.</p>'
  }</div></div>`;
views["admin-partners"] = () =>
  intro(
    "Partners",
    "Manage artists, choose who appears on the homepage, and see completed-order earnings before fees.",
    "Admin workspace",
  ) +
  `<section class="card"><div class="row between"><h2>Artist directory</h2>${btn("+ Add partner", "admin-partner-form.html")}</div>
${directory(
  [
    "Artist",
    "Category",
    "Base area",
    "Status",
    "Total earnings",
    "Orders",
    "Action",
  ],
  artists.map((a) => ({
    name: a.name,
    cells: [
      ["Category", esc(a.category)],
      ["Base area", esc(a.area)],
      ["Status", status(availabilityStatus(a))],
      [
        "Total earnings",
        `<strong class="directory-money">${money(partnerIncome(a.id))}</strong>`,
      ],
    ],
    items: orders.filter((o) => o.artist === a.id),
    actions: `<div class="row">${btn("Edit", artistLink(a, "admin-partner-form"), "")}${action(a.banned ? "Unban" : "Ban", "ban:" + a.id)}<button type="button" class="btn ${a.featured ? "primary" : ""}" data-action="${esc("featured:" + a.id)}" aria-pressed="${a.featured === true}" aria-label="Feature ${esc(a.name)} on homepage">${a.featured ? "Featured on home" : "Feature on home"}</button></div>`,
  })),
  true,
)}</section>
<section class="card section"><h2>Partner days off</h2>${table(
    ["Partner", "Day off", "Status"],
    artists.flatMap((a) =>
      [...leaveSetFor(a.id)]
        .sort()
        .map((day) => [esc(a.name), esc(day), status("Approved")]),
    ),
  )}</section>`;
const serviceFields = (s = ["", ""]) =>
  `<div class="service-row panel form"><div class="grid g2">${field("Service name", "svc", "text", s[0], "required")}${field("Price (₹)", "price", "number", s[1], 'min="0.01" step="0.01" required')}</div><div>${action("Remove service", "drop-service")}</div></div>`;
const twoDigits = (n) => String(n).padStart(2, "0");
function slotClockFields(label, name, value) {
  const n = minOf(value),
    exists = Number.isFinite(n),
    hh = exists ? Math.floor(n / 60) : 0;
  const opts = (values, selected) =>
    values
      .map(
        (v) =>
          `<option value="${v}" ${v === selected ? "selected" : ""}>${v}</option>`,
      )
      .join("");
  return `<fieldset class="slot-clock"><legend>${label}</legend><div class="slot-clock-parts">
  <label>Hour<select name="${name}Hour" required><option value="">–</option>${opts(
    Array.from({ length: 12 }, (_, i) => String(i + 1)),
    exists ? String(hh % 12 || 12) : "",
  )}</select></label>
  <label>Minute<select name="${name}Minute" required><option value="">–</option>${opts(
    Array.from({ length: 60 }, (_, i) => twoDigits(i)),
    exists ? twoDigits(n % 60) : "",
  )}</select></label>
  <label>AM/PM<select name="${name}Meridiem" required><option value="">–</option>${opts(["AM", "PM"], exists ? (hh < 12 ? "AM" : "PM") : "")}</select></label>
 </div></fieldset>`;
}
function readSlotClock(data, name) {
  const hours = data.getAll(name + "Hour"),
    minutes = data.getAll(name + "Minute"),
    periods = data.getAll(name + "Meridiem");
  return hours.map((h, i) => {
    const hour = Number(h),
      minute = minutes[i],
      period = periods[i];
    if (
      !Number.isInteger(hour) ||
      hour < 1 ||
      hour > 12 ||
      !/^([0-5][0-9])$/.test(minute) ||
      !["AM", "PM"].includes(period)
    )
      return "";
    return twoDigits((hour % 12) + (period === "PM" ? 12 : 0)) + ":" + minute;
  });
}
const slotFields = (w = {}) =>
  `<div class="slot-row panel form"><input type="hidden" name="slotId" value="${esc(w.id || "")}">${select("Time of day (optional)", "slotPeriod", [["", "No label"], ...PERIODS], w.period || "")}<div class="grid g2">${slotClockFields("Start time", "slotStart", w.start)}${slotClockFields("End time", "slotEnd", w.end)}${field("Slot surcharge (₹, optional)", "slotSurcharge", "number", w.surcharge || "", 'min="0" step="0.01"')}</div><div>${action("Remove slot", "drop-slot")}</div></div>`;
views["admin-partner-form"] = () => {
  const a = artists.find((x) => x.id === q.get("id"));
  return (
    intro(
      a ? "Edit partner" : "Add partner",
      "Set the partner’s details, working days, services and slots in one place.",
      "Admin workspace",
    ) +
    `<form class="form" data-form="partner" data-id="${esc(a?.id || "")}"><section class="card form"><h2>1. Partner details</h2><div class="grid g2">${field("Name", "name", "text", a?.name, "required")}${field("Email", "email", "email", a?.email || "", "required")}${field("Phone", "phone", "tel", a?.phone || "", "required")}${field("Password", "password", "password", "", `autocomplete="new-password" minlength="12" ${a ? "" : "required"}`)}${select(
      "Category",
      "category",
      categories.map((c) => c.name),
      a?.category,
    )}${field("Base area", "area", "text", a?.area || "", "required")}${field("Base latitude", "lat", "number", a?.lat ?? "", 'required step="any" min="-90" max="90"')}${field("Base longitude", "lng", "number", a?.lng ?? "", 'required step="any" min="-180" max="180"')}${field("Service radius (km)", "radius", "number", a?.radius || 10, 'min="1" required')}${field("Experience (years)", "years", "number", a?.years || 1, 'min="0" required')}</div>${partnerMapPanel()}<label>Short biography<textarea name="bio" maxlength="300">${esc(a?.bio || "")}</textarea></label></section>${window.FYAPhotos?.markup(a) || ""}<section class="card form"><h2>2. Working days</h2><p class="muted">Uncheck every day to pause new bookings without banning the partner. Existing bookings stay in place.</p><div class="row" aria-label="Working days">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => `<label class="chip"><input type="checkbox" name="day" value="${d}" ${(a ? workdays(a) : DEFAULT_DAYS).includes(d) ? "checked" : ""}>${d}</label>`).join("")}</div></section><section class="card form"><div class="row between"><h2>3. Services</h2>${action("+ Add service", "add-service")}</div><div id="serviceRows" class="stack">${(a ? a.services : [undefined]).map(serviceFields).join("")}</div></section><section class="card form" id="partner-slots"><div class="row between"><h2>4. Appointment slots</h2>${action("+ Add slot", "add-slot")}</div><p class="muted">Customers book the whole start-to-end slot. Slots repeat on checked working days. A time-of-day label is optional.</p><div id="inlineSlots" class="stack">${(a ? hoursFor(a) : [undefined]).map(slotFields).join("")}</div><p id="inlineSlotError" class="notice" tabindex="-1" role="alert" hidden></p></section><div class="row"><button class="btn primary">Save partner</button>${btn("Back to partners", "admin-partners.html", "")}</div></form>`
  );
};
views["admin-categories"] = () =>
  intro(
    "Categories",
    "Organise the services shown in the directory.",
    "Admin workspace",
  ) +
  `<div class="card stack"><form class="form" data-form="category">${field("New category", "category", "text", "", 'required maxlength="35"')}<div><button class="btn primary">Add category</button></div></form>${table(
    ["Category", "Status", "Action"],
    categories.map((c, i) => [
      esc(c.name),
      status(c.visible ? "Visible" : "Hidden"),
      action(c.visible ? "Hide" : "Show", "category:" + i),
    ]),
  )}</div>`;
views["admin-slots"] = () => {
  const a = artists.find((x) => x.id === q.get("id"));
  return (
    intro(
      "Slots are in Partners",
      "Edit slot hours on the same page as the partner’s working days and services.",
      "Admin workspace",
    ) +
    (a
      ? btn(
          "Edit " + esc(a.name) + " slots",
          artistLink(a, "admin-partner-form") + "#partner-slots",
        )
      : btn("Open partners", "admin-partners.html"))
  );
};
function inlineSlotError(text) {
  const el = $("#inlineSlotError");
  el.hidden = false;
  el.textContent = text;
  el.focus();
}
views["admin-orders"] = () =>
  intro(
    "Orders",
    "Filter bookings by status or search for a customer.",
    "Admin workspace",
  ) +
  `<div class="card stack"><div class="grid g2 form">${select("Status", "orderStatus", ["All", ...adminStatuses], "All")}${field("Search order or customer", "orderQuery", "search", "", 'placeholder="Try a booking ID"')}</div><div id="adminRows"></div></div><section class="card section" id="orderPanel" hidden></section>`;
function renderAdminOrders() {
  const k = $("[name=orderStatus]", main).value,
    s = $("[name=orderQuery]", main).value.trim().toLowerCase();
  $("#adminRows").innerHTML = table(
    adminOrderHeads,
    bookingRows(
      orders.filter(
        (o) =>
          (k === "All" || adminOrderStatus(o.status) === k) &&
          [o.id, o.name, o.service].join(" ").toLowerCase().includes(s),
      ),
    ),
  );
}
const staffDateTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  dateStyle: "medium",
  timeStyle: "short",
});
function refundReview(o) {
  const requestedAt = o.cancelRequestedAt || o.cancelledAt;
  const confirmed = new Date(o.confirmedAt || 0),
    cancelled = new Date(requestedAt || 0),
    hours = (+cancelled - +confirmed) / 3600000;
  const max = Math.max(0, advancePaid(o) - (o.refundAmount || 0));
  const isTimed =
    o.cancelReason === "Customer cancelled" &&
    o.confirmedAt &&
    requestedAt &&
    Number.isFinite(hours) &&
    hours >= 0;
  const share = isTimed ? (hours < 48 ? 100 : hours < 168 ? 50 : 0) : null;
  const suggestion =
    share === null
      ? null
      : Math.max(
          0,
          Math.floor((Math.round(advancePaid(o) * 100) * share) / 100) / 100 -
            (o.refundAmount || 0),
        );
  if (o.status === "Confirmed" && o.cancelRequested && share === 0)
    return `<hr class="divider"><p class="muted">This request was made at least seven days after confirmation. No refund is due.</p><div>${action("Approve cancellation without refund", "approve-cancellation:" + o.id)}</div>`;
  if (o.refundStatus === "Requested")
    return `<p class="notice">A refund request was recorded but not yet accepted by Razorpay.</p>${action("Retry this refund", "retry-refund:" + o.id)}`;
  const hint =
    share === null
      ? "Review the cancellation before entering a refund amount."
      : share === 0
        ? "The customer-cancellation policy gives no refund for this window."
        : `The policy calls for ${share}% of the advance. Review the suggested amount before issuing it.`;
  return (
    (o.confirmedAt || o.cancelledAt
      ? `<p class="muted">${o.confirmedAt ? "Confirmed: " + esc(staffDateTime.format(confirmed)) + " IST" : ""}${o.cancelledAt ? "<br>Cancelled: " + esc(staffDateTime.format(cancelled)) + " IST" : ""}</p>`
      : "") +
    (max > 0 && (!o.refundStatus || o.refundStatus === "review")
      ? `<hr class="divider"><form class="form" data-form="refund" data-id="${esc(o.id)}"><p class="muted">${hint}</p>${field("Refund amount (₹)", "refundAmount", "number", suggestion > 0 ? suggestion : "", `required min="0.01" max="${max}" step="0.01"`)}<label>Refund reason<textarea name="reason" required minlength="3" maxlength="280"></textarea></label><div><button class="btn">Issue refund</button></div></form>`
      : "")
  );
}
function showOrder(id) {
  const o = orders.find((x) => x.id === bookingId(id));
  if (!o) return;
  const p = $("#orderPanel");
  if (!p) {
    location.href = "admin-orders.html?id=" + encodeURIComponent(o.id);
    return;
  }
  const customer = personFor(o),
    partner = artistBy(o.artist);
  p.hidden = false;
  p.innerHTML = `<h2>${esc(o.id)} · ${esc(o.service)}</h2><p>${status(adminOrderStatus(o.status))}</p>${o.status === "Confirmed" && o.cancelRequested ? '<p class="notice">Customer cancellation requested. Review it below.</p>' : ""}${o.requiresAdminReview ? '<p class="notice">This booking needs admin review following the partner ban.</p>' : ""}<div class="grid g2"><div class="panel"><h3>Customer</h3><p><strong>${esc(customer.name || o.name)}</strong><br>Phone: ${esc(customer.phone || "Not on record")}<br>Email: ${esc(customer.email || "Not on record")}<br>Service address: ${esc(customer.address || "Address not recorded")}</p></div><div class="panel"><h3>Partner</h3><p><strong>${esc(partner.name)}</strong><br>Phone: ${esc(partner.phone || "Not on record")}<br>Email: ${esc(partner.email || "Not on record")}<br>${esc(partner.category + " · " + partner.area)}</p></div><div class="panel"><h3>Appointment</h3><p>${esc(o.service)}<br>Date: ${esc(o.dateKey || o.date)}<br>Slot: ${esc(o.time)}</p></div><div class="panel"><h3>Payment</h3><p>Status: ${esc(o.paymentStatus || "Pending")}<br>Total: ${money(o.total)}<br>Advance paid: ${money(advancePaid(o))}<br>Balance remaining: ${money(balanceRemaining(o))}${o.refundAmount != null ? `<br>Refund: ${money(o.refundAmount)}` : ""}</p></div></div>${o.refundStatus ? `<p class="notice">Refund status: ${esc(o.refundStatus === "Pending" ? "Processing" : o.refundStatus)}</p>` : ""}${refundReview(o)}`;
  p.scrollIntoView({ block: "nearest" });
}
views["admin-users"] = () => {
  const list = users;
  return (
    intro(
      "Customers",
      "View customer contact numbers and booking history.",
      "Admin workspace",
    ) +
    `<div class="card">${directory(
      ["Customer", "Phone number", "Status", "Bookings", "Action"],
      list.map((u, i) => ({
        name: u.name,
        cells: [
          ["Phone number", esc(u.phone || "Not on record")],
          ["Status", status(u.blocked ? "Blocked" : "Active")],
        ],
        items: orders.filter(
          (o) => o.userId === u.id || (o.userId == null && o.name === u.name),
        ),
        actions: `<div class="row">${action(u.blocked ? "Unblock" : "Block", "block:" + i)}${action("Set password", "password:" + i)}</div>`,
      })),
      false,
    )}</div>`
  );
};
views["admin-reviews"] = () =>
  intro(
    "Reviews",
    "Moderate reviews. Hide abusive or fake content, not honest feedback.",
    "Admin workspace",
  ) +
  `<div class="card">${table(
    ["Customer", "Artist", "Rating", "Review", "Status", "Actions"],
    reviews.map((r, i) => [
      esc(r.name),
      esc(r.artist),
      "★ " + r.rating,
      esc(r.text),
      status(r.hidden ? "Hidden" : "Visible"),
      `<div class="row">${action(r.hidden ? "Show" : "Hide", "hide-review:" + i)}${action("Delete", "delete-review:" + i)}</div>`,
    ]),
  )}</div>`;
let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.hidden = true;
  }, 3700);
}
function render() {
  main.innerHTML = (views[page] || views["404"])();
  window.FYAPhotos?.bind(main);
  bindMap();
  renderLeaveCalendar();
  if (page === "artists") updateArtists();
  if (page === "book" && $("#slotChoices")) loadSlots({ findNext: true });
  if (page === "partner-orders") renderPartner();
  if (page === "admin-orders") renderAdminOrders();
}
async function reloadState(msg) {
  const activeId = $("#orderPanel h2")?.textContent.split(" · ")[0];
  await refresh();
  render();
  if (page === "admin-orders" && activeId) showOrder(activeId);
  if (msg) toast(msg);
}
async function perform(e) {
  const portfolioToggle = e.target.closest('[data-action="portfolio-more"]');
  if (portfolioToggle) {
    const open = portfolioToggle.getAttribute("aria-expanded") !== "true";
    portfolioToggle.setAttribute("aria-expanded", String(open));
    portfolioToggle
      .closest(".artist-portfolio")
      .classList.toggle("is-expanded", open);
    portfolioToggle.querySelector("span").textContent = open
      ? "View fewer"
      : "View all";
    return;
  }
  const toggle = e.target.closest("[data-history]");
  if (toggle) {
    const panel = document.getElementById(toggle.getAttribute("aria-controls"));
    const open = toggle.getAttribute("aria-expanded") !== "true";
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute(
      "aria-label",
      toggle
        .getAttribute("aria-label")
        .replace(/^(View|Hide)/, open ? "Hide" : "View"),
    );
    toggle.querySelector("[data-toggle-copy]").textContent =
      (open ? "Hide " : "View ") +
      (page === "admin-partners" ? "orders" : "bookings");
    panel.closest("tr").hidden = !open;
    return;
  }
  const chip = e.target.closest("[data-category]");
  if (chip) {
    selectedCat = chip.dataset.category;
    $$("[data-category]").forEach((b) =>
      b.setAttribute("aria-pressed", String(b === chip)),
    );
    updateArtists();
    return;
  }
  const b = e.target.closest("[data-action]");
  if (!b) return;
  const [act, val = ""] = b.dataset.action.split(":"),
    n = Number(val),
    o = orders.find((x) => x.id === val);
  if (act === "close-dialog") {
    b.closest("dialog")?.close();
    return;
  }
  if (act === "logout") {
    await api("/auth/logout", "POST");
    location.href = "index.html";
    return;
  }
  if (act === "service-coordinate") {
    const p = pointOf(
      $("[name=serviceLat]").value,
      $("[name=serviceLng]").value,
    );
    if (!p) throw Error("Enter valid latitude and longitude.");
    setPin(p.lat, p.lng);
    return;
  }
  if (act === "geolocate") {
    if (!navigator.geolocation)
      throw Error(
        "Location is unavailable. Select the address on the map or enter coordinates.",
      );
    navigator.geolocation.getCurrentPosition(
      (p) => setPin(p.coords.latitude, p.coords.longitude),
      () =>
        toast(
          "Location permission unavailable. Select the address on the map or enter coordinates.",
        ),
      { timeout: 8000 },
    );
    return;
  }
  if (act === "nearby") {
    await findNearby(b);
    return;
  }
  if (act === "browse-all") {
    nearby = null;
    $("#nearbyStatus").textContent = "Browsing all Pune artists.";
    updateArtists();
    $("[data-action=nearby]").focus();
    return;
  }
  if (act === "next-available" && nextOpenDate) {
    bookingDay = nextOpenDate;
    $("[name=appointmentDate]").value = bookingDay;
    await loadSlots();
    $("#slotChoices button")?.focus();
    return;
  }
  if (act === "slot") {
    picked = n;
    updateBook();
    $('[data-action="slot:' + n + '"]')?.focus();
    return;
  }
  if (act === "pay") {
    await checkout();
    return;
  }
  if (act === "order") {
    showOrder(val);
    return;
  }
  if (
    act === "cancel" &&
    o?.status === "Confirmed" &&
    !o.cancelRequested &&
    confirm(
      "Request cancellation? The booking stays confirmed while an admin reviews it.",
    )
  ) {
    await api("/bookings/" + encodeURIComponent(val) + "/cancel", "POST");
    await reloadState("Cancellation requested.");
    return;
  }
  if (
    act === "approve-cancellation" &&
    o?.cancelRequested &&
    confirm("Approve this cancellation without issuing a refund?")
  ) {
    await api(
      "/bookings/" + encodeURIComponent(val) + "/approve-cancellation",
      "POST",
      {},
    );
    await reloadState("Cancellation approved.");
    return;
  }
  if (
    act === "retry-refund" &&
    o?.refundStatus === "Requested" &&
    confirm("Retry the same refund request?")
  ) {
    await api("/bookings/" + encodeURIComponent(val) + "/refund", "POST", {
      reason: "Retry recorded refund",
    });
    await reloadState("Refund checked.");
    return;
  }
  if (act === "partner-filter") {
    $$("#partnerFilters button").forEach((x) =>
      x.setAttribute("aria-pressed", String(x === b)),
    );
    renderPartner(val);
    return;
  }
  if (act === "featured") {
    const a = artists.find((x) => x.id === val);
    if (!a) return;
    b.disabled = true;
    try {
      await api(
        "/admin/partners/" + encodeURIComponent(val) + "/featured",
        "PATCH",
        { featured: !a.featured },
      );
      await reloadState(
        a.featured
          ? "Artist removed from homepage."
          : "Artist featured on homepage.",
      );
    } finally {
      b.disabled = false;
      [...main.querySelectorAll("[data-action]")]
        .find((x) => x.dataset.action === "featured:" + val)
        ?.focus();
    }
    return;
  }
  if (act === "ban") {
    const a = artistBy(val);
    if (confirm((a.banned ? "Unban " : "Ban ") + a.name + "?")) {
      await api("/admin/partners/" + encodeURIComponent(val) + "/ban", "POST", {
        banned: !a.banned,
      });
      await reloadState("Partner status changed.");
    }
    return;
  }
  if (act === "add-service") {
    $("#serviceRows").insertAdjacentHTML("beforeend", serviceFields());
    $$("#serviceRows [name=svc]").at(-1).focus();
    return;
  }
  if (act === "drop-service") {
    if ($$(".service-row").length > 1) b.closest(".service-row").remove();
    else toast("Keep at least one service.");
    return;
  }
  if (act === "add-slot") {
    $("#inlineSlots").insertAdjacentHTML("beforeend", slotFields());
    $$("#inlineSlots [name=slotStartHour]").at(-1).focus();
    return;
  }
  if (act === "drop-slot") {
    b.closest(".slot-row").remove();
    return;
  }
  if (act === "category" && categories[n]) {
    const c = categories[n];
    await api("/admin/categories/" + encodeURIComponent(c.name), "PATCH", {
      visible: !c.visible,
    });
    await reloadState("Category updated.");
    return;
  }
  if (act === "block" && users[n]) {
    const u = users[n];
    await api("/admin/users/" + encodeURIComponent(u.id) + "/block", "POST", {
      blocked: !u.blocked,
    });
    await reloadState("Customer access updated.");
    return;
  }
  if (act === "password" && users[n]) {
    const u = users[n],
      dialog = document.createElement("dialog");
    dialog.className = "card";
    dialog.innerHTML = `<h2>Set customer password</h2><p>Verify ${esc(u.name)}’s identity before resetting their password.</p><form class="form" data-form="password" data-id="${esc(u.id)}">${field("New temporary password", "password", "password", "", 'required minlength="12" autocomplete="new-password"')}<div class="row"><button class="btn primary">Set password</button><button type="button" class="btn" data-action="close-dialog">Cancel</button></div></form>`;
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    main.append(dialog);
    dialog.showModal();
    return;
  }
  if (act === "hide-review" && reviews[n]) {
    const r = reviews[n];
    await api(
      "/admin/reviews/" + encodeURIComponent(r.id) + "/visibility",
      "POST",
      { hidden: !r.hidden },
    );
    await reloadState("Review visibility updated.");
    return;
  }
  if (
    act === "delete-review" &&
    reviews[n] &&
    confirm("Permanently delete this review?")
  ) {
    await api("/admin/reviews/" + encodeURIComponent(reviews[n].id), "DELETE");
    await reloadState("Review deleted.");
    return;
  }
  if (act === "leave-prev" || act === "leave-next") {
    leaveMonth = new Date(
      leaveMonth.getFullYear(),
      leaveMonth.getMonth() + (act === "leave-next" ? 1 : -1),
      1,
    );
    renderLeaveCalendar();
    return;
  }
  if (act === "leave-day" && val >= puneDate()) {
    if (pendingDays.has(val)) pendingDays.delete(val);
    else pendingDays.add(val);
    renderLeaveCalendar();
    $('[data-action="leave-day:' + val + '"]')?.focus();
    return;
  }
  if (act === "leave-save") {
    await api("/partner/leave", "PATCH", {
      days: [...pendingDays].filter((d) => d >= puneDate()).sort(),
    });
    toast("Days off saved. Existing bookings remain.");
    return;
  }
  if (
    act === "balance" &&
    o &&
    confirm(
      "Record that the remaining balance was paid directly to the partner?",
    )
  ) {
    await api("/bookings/" + encodeURIComponent(val) + "/balance", "POST");
    await reloadState("Balance payment recorded.");
    return;
  }
}
function showPhoto(trigger) {
  const source = trigger.querySelector("img");
  if (!source || document.querySelector(".photo-preview[open]")) return;
  const dialog = document.createElement("dialog");
  dialog.className = "photo-preview";
  dialog.setAttribute("aria-label", source.alt);
  const close = document.createElement("button");
  close.type = "button";
  close.className = "photo-close";
  close.setAttribute("aria-label", "Close photo");
  close.autofocus = true;
  close.innerHTML = icon("close");
  const picture = new Image();
  picture.alt = source.alt;
  const fallback = document.createElement("p");
  fallback.className = "photo-unavailable";
  fallback.hidden = true;
  fallback.textContent = "This photo couldn’t load.";
  picture.addEventListener(
    "error",
    () => {
      picture.hidden = true;
      fallback.hidden = false;
    },
    { once: true },
  );
  dialog.append(close, picture, fallback);
  close.addEventListener("click", () => dialog.close());
  // Clicking the backdrop or the surrounding empty space closes, not clicking the photo.
  let outside = false;
  dialog.addEventListener("pointerdown", (e) => {
    outside = e.target === dialog;
  });
  dialog.addEventListener("click", (e) => {
    if (outside && e.target === dialog) dialog.close();
    outside = false;
  });
  dialog.addEventListener(
    "close",
    () => {
      dialog.remove();
      if (trigger.isConnected) trigger.focus({ preventScroll: true });
    },
    { once: true },
  );
  document.body.append(dialog);
  dialog.showModal();
  picture.src = source.currentSrc || source.src;
}
main.addEventListener(
  "error",
  (e) => {
    const frame = e.target.closest?.("[data-portrait-initials]");
    if (!frame || e.target.tagName !== "IMG") return;
    const fallback = document.createElement("div");
    fallback.className = "artist-placeholder";
    fallback.setAttribute("role", "img");
    fallback.setAttribute("aria-label", e.target.alt + " unavailable");
    fallback.textContent = frame.dataset.portraitInitials;
    frame.replaceChildren(fallback);
  },
  true,
);
main.addEventListener("click", (e) => {
  const preview = e.target.closest("[data-preview-photo]");
  if (preview) {
    showPhoto(preview);
    return;
  }
  perform(e).catch((err) => toast(err.message));
});
$("#header").addEventListener("click", (e) =>
  perform(e).catch((err) => toast(err.message)),
);
main.addEventListener("change", (e) => {
  const name = e.target.name;
  if (page === "admin-partner-form" && ["lat", "lng"].includes(name)) {
    const p = pointOf(partnerLat()?.value, partnerLng()?.value);
    if (p) partnerPicker?.set(p);
  }
  if (
    page === "admin-dashboard" &&
    /^(scope|month)-(advance|completed)$/.test(name)
  ) {
    const [kind, key] = name.split("-");
    metrics[key][kind === "scope" ? "scope" : "month"] = e.target.value;
    $("#metric-month-" + key).hidden = metrics[key].scope !== "monthly";
    $("#metric-" + key).textContent =
      metrics[key].scope === "monthly" && !metrics[key].month
        ? "–"
        : money(metricValue(key, metrics[key]));
    $("#metric-period-" + key).textContent = periodLabel(metrics[key]);
  }
  if (page === "book" && name === "appointmentDate") {
    bookingDay = e.target.value;
    loadSlots();
  }
  if (page === "book" && name === "bookingService") updateBook();
  if (page === "admin-orders" && name === "orderStatus") renderAdminOrders();
});
main.addEventListener("input", (e) => {
  if (e.target === pinInput()) persistServicePin();
  if (page === "artists" && e.target.id === "searchArtists") updateArtists();
  if (page === "admin-orders" && e.target.name === "orderQuery")
    renderAdminOrders();
});
async function submit(f) {
  const d = new FormData(f),
    v = (n) => String(d.get(n) || "").trim(),
    password = String(d.get("password") || "");
  if (f.dataset.form === "contact") {
    const result = f.querySelector(".contact-result");
    result.hidden = true;
    try {
      await api("/contact", "POST", {
        name: v("name"),
        email: v("email"),
        message: v("message"),
        website: v("website"),
      });
      f.reset();
      result.textContent = "Thanks. Your message was sent.";
      result.classList.remove("is-error");
    } catch (err) {
      result.textContent =
        err.status === 403
          ? "Your form session expired. Copy your message before refreshing, or email us directly."
          : err.message;
      result.classList.add("is-error");
    }
    result.hidden = false;
    result.focus({ preventScroll: true });
    return;
  }
  if (f.dataset.form === "login" || f.dataset.form === "register") {
    if (f.dataset.form === "login")
      await api("/auth/login", "POST", { identity: v("identity"), password });
    else
      await api("/auth/register", "POST", {
        name: v("name"),
        email: v("email"),
        phone: v("phone"),
        password,
      });
    await refresh();
    location.href = me ? postAuthRoute() : "login.html";
    return;
  }
  if (f.dataset.form === "password") {
    await api(
      "/admin/users/" + encodeURIComponent(f.dataset.id) + "/password",
      "POST",
      { password },
    );
    f.closest("dialog")?.close();
    toast("Password updated. Share it with the verified customer privately.");
    return;
  }
  if (f.dataset.form === "complete-order") {
    const order = orders.find((o) => o.id === f.dataset.id);
    if (!order?.canComplete || d.get("balanceReceived") !== "yes")
      throw Error(
        "Confirm the appointment and balance before marking it completed.",
      );
    await api("/bookings/" + encodeURIComponent(order.id) + "/status", "POST", {
      status: "Completed",
      balanceReceived: true,
    });
    await reloadState("Booking marked completed.");
    return;
  }
  if (f.dataset.form === "refund") {
    const amount = Number(v("refundAmount")),
      amountPaise = Math.round(amount * 100);
    if (!Number.isSafeInteger(amountPaise) || amountPaise < 1)
      throw Error("Enter a valid refund amount.");
    if (confirm("Issue a " + money(amount) + " refund through Razorpay?")) {
      await api(
        "/bookings/" + encodeURIComponent(f.dataset.id) + "/refund",
        "POST",
        { reason: v("reason"), amountPaise },
      );
      await reloadState("Refund requested.");
    }
    return;
  }
  if (f.dataset.form === "category") {
    await api("/admin/categories", "POST", { name: v("category") });
    await reloadState("Category added.");
    return;
  }
  if (f.dataset.form === "profile") {
    await api("/profile", "PATCH", {
      name: v("name"),
      email: v("email"),
      phone: v("phone"),
      address: v("address"),
    });
    await reloadState("Profile saved.");
    return;
  }
  if (f.dataset.form === "review") {
    await api(
      "/bookings/" + encodeURIComponent(f.dataset.id) + "/review",
      "POST",
      { rating: Number(v("rating")), text: v("text") },
    );
    await reloadState("Review saved.");
    return;
  }
  if (f.dataset.form === "partner") {
    const services = d
      .getAll("svc")
      .map((name, i) => [name.trim(), Number(d.getAll("price")[i])]);
    const days = d.getAll("day"),
      starts = readSlotClock(d, "slotStart"),
      ends = readSlotClock(d, "slotEnd"),
      periods = d.getAll("slotPeriod"),
      ids = d.getAll("slotId");
    const slots = starts
      .map((start, i) => ({
        id: ids[i] || "slot-" + Date.now() + "-" + i,
        start,
        end: ends[i],
        period: PERIODS.includes(periods[i]) ? periods[i] : "",
        surcharge: Number(d.getAll("slotSurcharge")[i] || 0),
      }))
      .sort((a, b) => minOf(a.start) - minOf(b.start));
    $("#inlineSlotError").hidden = true;
    if (days.length && !slots.length) {
      inlineSlotError(
        "Add at least one start and end time, or uncheck all working days.",
      );
      return;
    }
    if (
      slots.some(
        (w) =>
          !Number.isFinite(minOf(w.start)) ||
          !Number.isFinite(minOf(w.end)) ||
          minOf(w.end) <= minOf(w.start),
      )
    ) {
      inlineSlotError("Each slot needs a start time and a later end time.");
      return;
    }
    if (
      slots.some((w, i) => i > 0 && minOf(w.start) < minOf(slots[i - 1].end))
    ) {
      inlineSlotError("Two slots overlap. Adjust the times before saving.");
      return;
    }
    const photoData = window.FYAPhotos?.data(f) || {};
    const body = {
      ...photoData,
      name: v("name"),
      email: v("email"),
      phone: v("phone"),
      password,
      bio: v("bio"),
      category: v("category"),
      area: v("area"),
      radius: Number(v("radius")),
      years: Number(v("years")),
      lat: Number(v("lat")),
      lng: Number(v("lng")),
      days,
      services,
      slots,
    };
    const id = f.dataset.id;
    await api(
      "/admin/partners" + (id ? "/" + encodeURIComponent(id) : ""),
      id ? "PUT" : "POST",
      body,
    );
    location.href = "admin-partners.html";
  }
}
main.addEventListener("submit", async (e) => {
  const f = e.target;
  if (!f.dataset.form) return;
  e.preventDefault();
  const b = f.querySelector("button[type=submit],button:not([type])");
  if (b) b.disabled = true;
  try {
    await submit(f);
  } catch (err) {
    toast(err.message);
  } finally {
    if (b) b.disabled = false;
  }
});

function pollBooking() {
  if (!checkingBooking || currentOrder()) return;
  const until = Date.now() + 120000;
  let busy = false;
  const check = async () => {
    if (Date.now() >= until) {
      clearInterval(timer);
      bookingCheckExpired = true;
      render();
      return;
    }
    if (document.hidden || busy) return;
    busy = true;
    try {
      const reply = await api(
        "/bookings/" +
          encodeURIComponent(bookingId(q.get("id"))) +
          "/payment-status",
        "POST",
      );
      await refresh();
      if (currentOrder()) {
        clearInterval(timer);
        render();
      } else if (reply.status === "Cancelled" && reply.refundStatus) {
        clearInterval(timer);
        bookingCheckExpired = true;
        bookingCheckMessage =
          reply.refundStatus === "Processed"
            ? "The payment was refunded because the appointment was not confirmed."
            : "The appointment was not confirmed. Contact support for the latest on your refund before paying again.";
        render();
      }
    } catch {
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(check, 6500);
  check();
}
const brushLoader = (label) =>
  `<div class="brush-loader" role="status"><span class="brush-motion" aria-hidden="true"><svg viewBox="0 0 48 32" focusable="false"><path class="brush-powder" d="M4 26c6-3 12-3 21-1M8 21h4"/><g class="brush-stick"><path d="m19 20 16-16c3-2 6 1 4 4L23 24Z" fill="#ad285b"/><path d="m23 24-5 4c-5 3-8-2-5-6l5-4Z" fill="#dc956f"/><path d="m17 20 5 5 4-4-5-5Z" fill="#edbb79"/></g></svg></span><span>${esc(label)}</span></div>`;
const skeletonCards = (n = 4) =>
  Array.from(
    { length: n },
    () =>
      '<div class="card loading-card" aria-hidden="true"><span class="skeleton skeleton-pic"></span><div><span class="skeleton skeleton-line"></span><span class="skeleton skeleton-line short"></span><span class="skeleton skeleton-line"></span></div></div>',
  ).join("");
function initialLoading() {
  if (!["index", "artists", "artist", "book"].includes(page)) return;
  $("#header").className = "top";
  $("#header").innerHTML = `<div class="wrap">${logo}</div>`;
  main.className = "wrap " + (page === "index" ? "" : "pad");
  main.setAttribute("aria-busy", "true");
  if (page === "index") {
    // Render the story and preloaded hero immediately; leave data-dependent sections to the catalog.
    const home = document.createElement("template");
    home.innerHTML = views.index();
    main.append(home.content.querySelector(".hero")); // Only move the hero, no extra image requests.
    main.insertAdjacentHTML(
      "beforeend",
      `<div class="section">${brushLoader("Loading services and artists…")}<div class="grid g2">${skeletonCards(2)}</div></div>`,
    );
  } else
    main.innerHTML =
      intro(
        page === "artists"
          ? "Find an <em>artist</em>"
          : page === "artist"
            ? "Artist <em>profile</em>"
            : "Book your <em>appointment</em>",
      ) +
      `${brushLoader("Loading " + (page === "artists" ? "artists" : page === "artist" ? "artist profile" : "booking details") + "…")}<div class="grid g2">${skeletonCards(page === "artists" ? 4 : 2)}</div>`;
}
const legacyContact = () => {
  if (page !== "about" || location.hash !== "#contact") return false;
  location.replace("contact.html");
  return true;
};
if (page === "about") window.addEventListener("hashchange", legacyContact);
async function boot() {
  if (legacyContact()) return;
  try {
    initialLoading();
    await refresh();
    main.removeAttribute("aria-busy");
    if (me && ["login", "register"].includes(page)) {
      location.replace(postAuthRoute());
      return;
    }
    const restricted =
      isInternal || ["account", "book", "booking", "bookings"].includes(page);
    if (restricted && !me) {
      location.replace(
        "login.html?next=" +
          encodeURIComponent(
            location.pathname.split("/").at(-1) + location.search,
          ),
      );
      return;
    }
    if (
      (isInternal && me?.role !== role) ||
      (!isInternal && restricted && me?.role !== "customer")
    ) {
      renderShell();
      main.innerHTML = intro(
        "Access denied",
        "This page is not available for your account.",
      );
      return;
    }
    renderShell();
    pendingDays = new Set(leaveSetFor(me?.artistId));
    render();
    pollBooking();
    if (["index", "policy", "about"].includes(page) && location.hash)
      document.getElementById(location.hash.slice(1))?.scrollIntoView();
    if (page === "admin-orders" && q.get("id"))
      showOrder(bookingId(q.get("id")));
  } catch (error) {
    main.removeAttribute("aria-busy");
    renderShell();
    if (page === "contact") {
      main.innerHTML =
        intro("Contact us", "The message form is temporarily unavailable.") +
        contactChannels();
      return;
    }
    main.innerHTML =
      intro(
        "Temporarily unavailable",
        "We couldn’t load this page. Try again in a moment.",
      ) + btn("Reload page", location.pathname + location.search);
  }
}
boot();
