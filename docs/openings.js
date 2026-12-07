/* ArtSydney · Exhibitions page.
   Loads data-current.json (live shows) and galleries.json (coordinates), and
   renders the list grouped by area, a Leaflet map, and a calendar. The full
   archive (data.json) is only fetched when someone asks for past shows. */

const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
               (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const TODAY = new Date(); TODAY.setHours(0,0,0,0);
const TODAY_STR = ymd(TODAY);
const BATCH_GROUPS = 4;          // area groups rendered per batch
const BATCH_FLAT = 30;           // cards per batch in flat sorts
const CAL_GRID_QUERY = "(min-width:700px)";
const WIDE_QUERY = "(min-width:1100px)";

// Areas people plan a gallery afternoon around, in rough geographic order.
const PRECINCTS = [
  {id:"city",  name:"City & The Rocks", suburbs:["Sydney","Haymarket","The Rocks","Millers Point","Barangaroo","Pyrmont","Ultimo","Walsh Bay","Circular Quay","Dawes Point"]},
  {id:"darlo", name:"Darlinghurst & Surry Hills", suburbs:["Darlinghurst","Surry Hills","Potts Point","Woolloomooloo","Kings Cross","Elizabeth Bay"]},
  {id:"padd",  name:"Paddington & Woollahra", suburbs:["Paddington","Woollahra","Rushcutters Bay","Edgecliff","Double Bay","Rose Bay","Vaucluse"]},
  {id:"south", name:"Chippendale to Zetland", suburbs:["Chippendale","Redfern","Waterloo","Zetland","Alexandria","Darlington","Eveleigh","Rosebery","Green Square","Botany","Mascot","St Peters","Sydenham","Erskineville","Beaconsfield"]},
  {id:"west",  name:"Inner West", suburbs:["Newtown","Enmore","Marrickville","Camperdown","Lewisham","Leichhardt","Annandale","Ashfield","Balmain","Glebe","Rozelle","Petersham","Stanmore","Dulwich Hill","Summer Hill","Forest Lodge","Croydon","Burwood","Strathfield","Concord","Tempe","Haberfield","Lilyfield","Birchgrove"]},
  {id:"beach", name:"Eastern beaches", suburbs:["Bondi","Bondi Junction","Bondi Beach","Waverley","Randwick","Kensington","Bronte","Clovelly","Coogee","Maroubra"]},
  {id:"north", name:"North Shore & beaches", suburbs:["Mosman","North Sydney","Crows Nest","Chatswood","Manly","Neutral Bay","Cremorne","Lane Cove","Willoughby","Artarmon","St Leonards","Kirribilli","Milsons Point","Balgowlah","Dee Why","Brookvale","Hornsby","Gordon","Killara","Lindfield","Roseville","Waverton","Cammeray","Avalon"]},
  {id:"far",   name:"Greater Sydney", suburbs:["Parramatta","Campbelltown","Penrith","Blacktown","Liverpool","Bankstown","Auburn","Granville","Rydalmere","Homebush","Sydney Olympic Park","Fairfield","Casula","Katoomba","Springwood","Windsor","Richmond","Wollongong","Newcastle"]},
];
const SUBURB_ALIASES = {"darlingurst":"Darlinghurst", "cbd":"Sydney", "carriageworks":"Eveleigh", "university of sydney":"Camperdown"};

const WHEN_FILTERS = [
  {id:"now",     name:"On now",            test:isOnNow},
  {id:"week",    name:"Opening this week", test:(ex) => withinDays(openDate(ex), 0, 7)},
  {id:"closing", name:"Closing soon",      test:(ex) => withinDays(ex.end_date, 0, 7)},
];

let ITEMS_CURRENT = [];
let ITEMS_FULL = null;
let GALLERIES = {};        // id -> gallery
let GENERATED = null;

const state = {
  items:[], filtered:[], chunks:[], rendered:0,
  search:"", sort:"area", showClosed:false, view:"list",
  when:new Set(), suburbs:new Set(), venue:"", venueQuery:"",
};

const $ = (s) => document.querySelector(s);

init();

async function init(){
  wire();
  const [cur, gal] = await Promise.allSettled([
    fetch("data-current.json").then((r) => r.json()),
    fetch("galleries.json").then((r) => r.json()),
  ]);
  if(gal.status === "fulfilled"){
    (gal.value.galleries || []).forEach((g) => { GALLERIES[g.id] = g; });
  }
  if(cur.status === "fulfilled"){
    ITEMS_CURRENT = (cur.value.exhibitions || []).map(normalise);
    GENERATED = cur.value.generated ? new Date(cur.value.generated) : null;
  }else{
    $("#meta").textContent = "Couldn't load the latest listings. Reload, or try again shortly.";
  }
  state.items = ITEMS_CURRENT;

  const q = new URLSearchParams(location.search).get("q");
  if(q){ $("#search").value = q; state.search = q.toLowerCase().trim(); }

  buildWhenChips(); buildPrecinctChips(); buildSuburbChips(); buildVenueList();
  buildStrip();
  render();
  if(location.hash === "#calendar") setView("cal");
  else if(location.hash === "#map") setView("map");
  else ensureMap();
}

function normalise(ex){
  const raw = (ex.suburb || "").trim();
  // The Instagram parser files group shows as "Group Exhibition: <title>".
  const gm = /^group exhibition:\s*/i.exec(ex.title || "");
  if(gm) ex = Object.assign({}, ex, {title:ex.title.slice(gm[0].length), group:true});
  const gal = ex.gallery_key ? GALLERIES[ex.gallery_key] : null;
  const suburb = SUBURB_ALIASES[raw.toLowerCase()] || raw || (gal && gal.suburb) || "";
  return Object.assign({}, ex, {suburb, _gal:gal});
}

/* ── dates ─────────────────────────────────────────────────────────────── */
function ymd(d){ return d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0"); }
function openDate(ex){ return ex.opening_date || ex.start_date || null; }
function daysFrom(s){
  if(!s) return null;
  const d = new Date(s + "T00:00:00");
  return isNaN(d) ? null : Math.round((d - TODAY) / 86400000);
}
function withinDays(s, lo, hi){ const n = daysFrom(s); return n !== null && n >= lo && n <= hi; }
function isOnNow(ex){
  const start = ex.start_date || ex.opening_date, end = ex.end_date;
  if(!start) return false;
  return start <= TODAY_STR && (!end || end >= TODAY_STR);
}
function fmt(s, opts){
  if(!s) return "";
  const d = new Date(s + "T00:00:00");
  return isNaN(d) ? s : d.toLocaleDateString("en-AU", opts || {day:"numeric", month:"short"});
}
function dayName(s){ return fmt(s, {weekday:"short", day:"numeric", month:"short"}); }

/* ── filtering ─────────────────────────────────────────────────────────── */
function precinctOf(suburb){
  const p = PRECINCTS.find((x) => x.suburbs.includes(suburb));
  return p ? p.id : "else";
}
function presentSuburbs(){
  const c = {};
  state.items.forEach((ex) => { if(ex.suburb) c[ex.suburb] = (c[ex.suburb] || 0) + 1; });
  return Object.keys(c).sort((a,b) => c[b] - c[a] || a.localeCompare(b)).map((s) => ({name:s, n:c[s]}));
}
function presentVenues(){
  const c = {};
  state.items.forEach((ex) => { if(ex.venue) c[ex.venue] = (c[ex.venue] || 0) + 1; });
  return Object.keys(c).sort((a,b) => a.localeCompare(b)).map((v) => ({name:v, n:c[v]}));
}
function precinctList(){
  const present = presentSuburbs().map((s) => s.name);
  const mapped = new Set(); PRECINCTS.forEach((p) => p.suburbs.forEach((s) => mapped.add(s)));
  const orphans = present.filter((s) => !mapped.has(s));
  return orphans.length ? PRECINCTS.concat([{id:"else", name:"Elsewhere", suburbs:orphans}]) : PRECINCTS;
}

function passes(ex){
  if(state.showClosed){
    if(ex.status !== "closed" && !(ex.end_date && ex.end_date < TODAY_STR)) return false;
  }else{
    if(ex.status === "closed") return false;
    if(ex.end_date && ex.end_date < TODAY_STR) return false;
  }
  if(state.when.size && !state.showClosed){
    if(!WHEN_FILTERS.some((f) => state.when.has(f.id) && f.test(ex))) return false;
  }
  if(state.suburbs.size && !state.suburbs.has(ex.suburb)) return false;
  if(state.venue && (ex.venue || "") !== state.venue) return false;
  if(state.search){
    const hay = [ex.title, ex.artist, ex.venue, ex.suburb, ex.description].join(" ").toLowerCase();
    if(!hay.includes(state.search)) return false;
  }
  return true;
}

function byClosing(a, b){
  const ae = a.end_date || "9999", be = b.end_date || "9999";
  if(ae !== be) return ae.localeCompare(be);
  return String(openDate(a) || "9999").localeCompare(String(openDate(b) || "9999"));
}
function sortItems(list){
  const s = state.sort;
  return list.slice().sort((a,b) => {
    if(s === "title") return String(a.title).localeCompare(String(b.title));
    if(s === "venue") return String(a.venue || "~").localeCompare(String(b.venue || "~")) || byClosing(a,b);
    return byClosing(a,b);
  });
}

/* ── list rendering ────────────────────────────────────────────────────── */
function render(){
  state.filtered = sortItems(state.items.filter(passes));
  const n = state.filtered.length;
  $("#no-results").hidden = n > 0;
  $("#result-count").textContent = n + (n === 1 ? " exhibition" : " exhibitions") +
    (state.showClosed ? " in the archive" : "");
  headline();

  // Chunks: one per area when grouping, otherwise fixed-size slices.
  if(state.sort === "area"){
    const groups = {};
    state.filtered.forEach((ex) => { (groups[precinctOf(ex.suburb)] = groups[precinctOf(ex.suburb)] || []).push(ex); });
    state.chunks = precinctList().concat([{id:"else", name:"Elsewhere"}])
      .filter((p, i, arr) => arr.findIndex((q) => q.id === p.id) === i)
      .filter((p) => groups[p.id])
      .map((p) => ({title:p.id === "else" ? "Elsewhere" : p.name, items:groups[p.id]}));
  }else{
    state.chunks = [];
    for(let i = 0; i < n; i += BATCH_FLAT) state.chunks.push({title:null, items:state.filtered.slice(i, i + BATCH_FLAT)});
  }
  state.rendered = 0;
  $("#exhibition-list").innerHTML = "";
  renderMore();
  updateBadge();
  updateMap();
  if(state.view === "cal") renderCalendar();
}
function renderMore(){
  const per = state.sort === "area" ? BATCH_GROUPS : 1;
  const slice = state.chunks.slice(state.rendered, state.rendered + per);
  const frag = document.createDocumentFragment();
  let flatGrid = state.sort !== "area" ? $("#exhibition-list .grid") : null;
  slice.forEach((chunk) => {
    if(chunk.title){
      const sec = document.createElement("section");
      sec.className = "area";
      sec.innerHTML = '<div class="area-head"><h2>' + esc(chunk.title) + '</h2><span class="n">' +
        chunk.items.length + '</span></div><div class="grid"></div>';
      const grid = sec.querySelector(".grid");
      chunk.items.forEach((ex) => grid.appendChild(createCard(ex)));
      frag.appendChild(sec);
    }else{
      if(!flatGrid){ flatGrid = document.createElement("div"); flatGrid.className = "grid"; frag.appendChild(flatGrid); }
      chunk.items.forEach((ex) => flatGrid.appendChild(createCard(ex)));
    }
  });
  $("#exhibition-list").appendChild(frag);
  state.rendered += slice.length;
}
new IntersectionObserver((e) => {
  if(e[0].isIntersecting && state.rendered < state.chunks.length) renderMore();
}, {rootMargin:"800px"}).observe($("#sentinel"));

function headline(){
  const live = ITEMS_CURRENT.filter((ex) => ex.status !== "closed" && !(ex.end_date && ex.end_date < TODAY_STR)).length;
  $("#headline").textContent = live + " exhibitions on now";
  if(GENERATED){
    const stamp = GENERATED.toLocaleString("en-AU", {timeZone:"Australia/Sydney", weekday:"short", day:"numeric", month:"short", hour:"numeric", minute:"2-digit"});
    $("#meta").textContent = "Grouped by area, so you can plan a gallery afternoon. Updated " + stamp + ".";
    $("#foot-updated").textContent = "Updated " + stamp;
  }
}

function badge(ex){
  if(ex.status === "closed") return "";
  const op = daysFrom(openDate(ex));
  const time = ex.opening_time ? " · " + esc(ex.opening_time) : "";
  if(op === 0) return '<span class="ex-badge hot">Opening tonight' + time + '</span>';
  if(op !== null && op > 0 && op <= 7) return '<span class="ex-badge hot">Opens ' + esc(dayName(openDate(ex))) + time + '</span>';
  const en = daysFrom(ex.end_date);
  if(en === 0) return '<span class="ex-badge hot">Last day</span>';
  if(en !== null && en > 0 && en <= 7) return '<span class="ex-badge">Closes ' + esc(fmt(ex.end_date, {weekday:"short", day:"numeric"})) + '</span>';
  return "";
}

function dateRange(ex){
  if(ex.start_date && ex.end_date){
    if(ex.start_date === ex.end_date) return fmt(ex.start_date);
    return fmt(ex.start_date) + " – " + fmt(ex.end_date);
  }
  if(ex.end_date) return "Until " + fmt(ex.end_date);
  if(ex.start_date || ex.opening_date) return "From " + fmt(ex.start_date || ex.opening_date);
  return "";
}

function directionsUrl(ex){
  const g = ex._gal;
  if(g && g.latitude && g.longitude){
    return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(g.name + " " + (g.address || "") + " " + (g.suburb || ""));
  }
  const q = [ex.venue, ex.address, ex.suburb].filter(Boolean).join(", ");
  return q ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q + " NSW") : "";
}

function actionsHtml(ex){
  const post = ex.source === "instagram" && ex.source_url ? safeLink(ex.source_url) : "";
  const site = ex.website ? safeLink(ex.website) : "";
  const dir = directionsUrl(ex);
  let h = '<div class="ex-actions">';
  if(openDate(ex)){
    h += '<details class="cal-menu"><summary class="as-btn small">Add to calendar</summary><div class="cal-menu-list">' +
      '<a href="' + buildGoogleCalUrl(ex) + '"' + (IS_IOS ? "" : ' target="_blank" rel="noopener"') + '>Google Calendar</a>' +
      '<button type="button" data-ics>Apple or Outlook (.ics)</button></div></details>';
  }
  if(post) h += '<a class="as-btn small" href="' + post + '" target="_blank" rel="noopener">Instagram post</a>';
  else if(site) h += '<a class="as-btn small" href="' + site + '" target="_blank" rel="noopener">Website</a>';
  if(dir) h += '<a class="as-btn small" href="' + dir + '" target="_blank" rel="noopener">Directions</a>';
  return h + "</div>";
}

function createCard(ex){
  const card = document.createElement("article");
  card.className = "ex as-card" + (ex.status === "closed" ? " closed" : "");
  card.dataset.gallery = ex.gallery_key || "";
  const link = ex.source === "instagram" && ex.source_url ? ex.source_url : ex.website;
  const title = link
    ? '<a href="' + safeLink(link) + '" target="_blank" rel="noopener">' + esc(ex.title) + '</a>'
    : esc(ex.title);
  const showArtist = ex.artist && ex.artist !== "Group Exhibition" && !String(ex.title).startsWith(ex.artist);
  let where = "";
  if(ex.venue) where = '<a href="galleries.html?q=' + encodeURIComponent(ex.venue) + '">' + esc(ex.venue) + '</a>';
  if(ex.suburb) where += (where ? ", " : "") + esc(ex.suburb);
  card.innerHTML =
    badge(ex) +
    '<h3>' + title + '</h3>' +
    (showArtist ? '<div class="ex-artist">' + esc(ex.artist) + '</div>' : (ex.group ? '<div class="ex-artist">Group exhibition</div>' : "")) +
    (where ? '<div class="ex-where">' + where + '</div>' : "") +
    (dateRange(ex) ? '<div class="ex-dates">' + esc(dateRange(ex)) + '</div>' : "") +
    actionsHtml(ex);
  wireCard(card, ex);
  return card;
}
function wireCard(root, ex){
  const ics = root.querySelector("[data-ics]");
  if(ics) ics.addEventListener("click", () => { downloadICS(ex); ics.closest("details").open = false; });
  if(ex.gallery_key){
    root.addEventListener("mouseenter", () => lightPin(ex.gallery_key, true));
    root.addEventListener("mouseleave", () => lightPin(ex.gallery_key, false));
  }
}
// One calendar menu open at a time; a click elsewhere closes it.
document.addEventListener("click", (e) => {
  document.querySelectorAll("details.cal-menu[open]").forEach((d) => { if(!d.contains(e.target)) d.open = false; });
});

function esc(s){
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function safeLink(url){
  try{ const u = new URL(url); return (u.protocol === "https:" || u.protocol === "http:") ? esc(url) : "#"; }
  catch(e){ return "#"; }
}

/* ── opening nights strip ─────────────────────────────────────────────── */
function buildStrip(){
  const list = ITEMS_CURRENT
    .filter((ex) => ex.status !== "closed" && withinDays(openDate(ex), -7, 14))
    // Upcoming openings first (soonest first), then the ones just past (latest first).
    .sort((a,b) => {
      const da = daysFrom(openDate(a)), db = daysFrom(openDate(b));
      if((da >= 0) !== (db >= 0)) return da >= 0 ? -1 : 1;
      return da >= 0 ? da - db : db - da;
    });
  if(!list.length) return;
  const upcoming = list.some((ex) => daysFrom(openDate(ex)) >= 0);
  $("#strip-label").textContent = upcoming ? "Opening nights" : "Opened this week";
  $("#strip-row").innerHTML = list.slice(0, 12).map((ex) => {
    const d = daysFrom(openDate(ex));
    const when = (d === 0 ? "Tonight" : dayName(openDate(ex))) + (ex.opening_time ? " · " + ex.opening_time : "");
    const href = ex.source === "instagram" && ex.source_url ? ex.source_url : (ex.website || "");
    return '<a class="strip-item" ' + (href ? 'href="' + safeLink(href) + '" target="_blank" rel="noopener"' : 'href="#"') + '>' +
      '<div class="strip-when' + (d >= 0 ? " soon" : "") + '">' + esc(when) + '</div>' +
      '<div class="strip-title">' + esc(ex.title) + '</div>' +
      '<div class="strip-where">' + esc([ex.venue, ex.suburb].filter(Boolean).join(", ")) + '</div></a>';
  }).join("");
  $("#strip").hidden = false;
}

/* ── chips and filters ─────────────────────────────────────────────────── */
function chip(label, n, attrs){
  const b = document.createElement("button");
  b.type = "button"; b.className = "as-chip";
  b.innerHTML = esc(label) + (n != null ? '<span class="n">' + n + '</span>' : "");
  b.setAttribute("aria-pressed", "false");
  Object.keys(attrs || {}).forEach((k) => { b.dataset[k] = attrs[k]; });
  return b;
}
function buildWhenChips(){
  const box = $("#when-chips"); box.innerHTML = "";
  WHEN_FILTERS.forEach((f) => {
    const n = state.items.filter((ex) => ex.status !== "closed" && f.test(ex)).length;
    if(!n && f.id !== "now") return;
    const b = chip(f.name, n);
    b.setAttribute("aria-pressed", state.when.has(f.id));
    b.addEventListener("click", () => {
      state.when.has(f.id) ? state.when.delete(f.id) : state.when.add(f.id);
      b.setAttribute("aria-pressed", state.when.has(f.id));
      render();
    });
    box.appendChild(b);
  });
}
function buildPrecinctChips(){
  const box = $("#precinct-chips"); box.innerHTML = "";
  const present = presentSuburbs().map((s) => s.name);
  precinctList().forEach((p) => {
    const mine = p.suburbs.filter((s) => present.includes(s));
    if(!mine.length) return;
    const n = state.items.filter((ex) => passesBase(ex) && mine.includes(ex.suburb)).length;
    if(!n) return;
    const b = chip(p.name, n, {precinct:p.id});
    b.addEventListener("click", () => {
      const all = mine.every((s) => state.suburbs.has(s));
      mine.forEach((s) => all ? state.suburbs.delete(s) : state.suburbs.add(s));
      syncAreaChips(); render();
    });
    box.appendChild(b);
  });
  syncAreaChips();
}
function passesBase(ex){
  return state.showClosed ? true : ex.status !== "closed" && !(ex.end_date && ex.end_date < TODAY_STR);
}
function buildSuburbChips(){
  const box = $("#suburb-chips"); box.innerHTML = "";
  presentSuburbs().forEach((s) => {
    const b = chip(s.name, s.n, {suburb:s.name});
    b.addEventListener("click", () => {
      state.suburbs.has(s.name) ? state.suburbs.delete(s.name) : state.suburbs.add(s.name);
      syncAreaChips(); render();
    });
    box.appendChild(b);
  });
  syncAreaChips();
}
function syncAreaChips(){
  const present = presentSuburbs().map((s) => s.name);
  document.querySelectorAll("[data-suburb]").forEach((b) => b.setAttribute("aria-pressed", state.suburbs.has(b.dataset.suburb)));
  document.querySelectorAll("[data-precinct]").forEach((b) => {
    const p = precinctList().find((x) => x.id === b.dataset.precinct);
    if(!p) return;
    const mine = p.suburbs.filter((s) => present.includes(s));
    const on = mine.length && mine.every((s) => state.suburbs.has(s));
    b.setAttribute("aria-pressed", !!on);
    b.classList.toggle("part", !on && mine.some((s) => state.suburbs.has(s)));
  });
}
function buildVenueList(){
  const box = $("#venue-list"); const q = state.venueQuery;
  const venues = presentVenues().filter((v) => !q || v.name.toLowerCase().includes(q));
  box.innerHTML = "";
  const all = document.createElement("button");
  all.className = "venue-item"; all.type = "button"; all.innerHTML = "<span>All galleries</span>";
  all.setAttribute("aria-pressed", state.venue === "");
  all.addEventListener("click", () => { state.venue = ""; buildVenueList(); render(); });
  box.appendChild(all);
  venues.forEach((v) => {
    const b = document.createElement("button");
    b.className = "venue-item"; b.type = "button";
    b.innerHTML = "<span>" + esc(v.name) + '</span><span class="n">' + v.n + "</span>";
    b.setAttribute("aria-pressed", state.venue === v.name);
    b.addEventListener("click", () => { state.venue = state.venue === v.name ? "" : v.name; buildVenueList(); render(); });
    box.appendChild(b);
  });
}
function updateBadge(){
  const n = state.suburbs.size + (state.venue ? 1 : 0) + (state.showClosed ? 1 : 0);
  const b = $("#filter-badge"); b.hidden = n === 0; b.textContent = n;
  $("#sheet-apply").textContent = "Show " + state.filtered.length + " result" + (state.filtered.length === 1 ? "" : "s");
}

function clearAll(){
  state.when.clear(); state.suburbs.clear();
  state.venue = ""; state.showClosed = false; state.search = ""; state.venueQuery = "";
  state.items = ITEMS_CURRENT;
  $("#search").value = ""; $("#venue-search").value = ""; $("#filter-closed").checked = false;
  buildWhenChips(); buildPrecinctChips(); buildSuburbChips(); buildVenueList();
  render();
}

let searchTimer;
function wire(){
  $("#search").addEventListener("input", (e) => {
    clearTimeout(searchTimer);
    const v = e.target.value.toLowerCase().trim();
    searchTimer = setTimeout(() => { state.search = v; render(); }, 140);
  });
  $("#sort").addEventListener("change", (e) => { state.sort = e.target.value; render(); });
  $("#filter-closed").addEventListener("change", async (e) => {
    const on = e.target.checked;
    const label = e.target.closest("label").querySelector("span");
    if(on && !ITEMS_FULL){
      label.textContent = "Loading the archive…";
      try{
        const json = await (await fetch("data.json")).json();
        ITEMS_FULL = (json.exhibitions || []).map(normalise);
      }catch(err){
        label.textContent = "Archive unavailable"; e.target.checked = false; return;
      }
      label.textContent = "Show past exhibitions instead";
    }
    state.showClosed = on;
    state.items = on ? (ITEMS_FULL || ITEMS_CURRENT) : ITEMS_CURRENT;
    buildWhenChips(); buildPrecinctChips(); buildSuburbChips(); buildVenueList();
    render();
  });
  $("#venue-search").addEventListener("input", (e) => { state.venueQuery = e.target.value.toLowerCase().trim(); buildVenueList(); });

  $("#open-filters").addEventListener("click", openSheet);
  $("#sheet-close").addEventListener("click", closeSheet);
  $("#sheet-apply").addEventListener("click", closeSheet);
  $("#sheet-backdrop").addEventListener("click", closeSheet);
  $("#sheet-clear").addEventListener("click", clearAll);
  $("#empty-clear").addEventListener("click", clearAll);
  $("#popup-close").addEventListener("click", closePopup);
  $("#popup-backdrop").addEventListener("click", closePopup);
  document.addEventListener("keydown", (e) => {
    if(e.key !== "Escape") return;
    if(!$("#sheet").hidden) closeSheet();
    if(!$("#event-popup").hidden) closePopup();
  });
  document.querySelectorAll(".view-btn").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));
  $("#cal-prev").addEventListener("click", () => stepMonth(-1));
  $("#cal-next").addEventListener("click", () => stepMonth(1));
  $("#near-me").addEventListener("click", nearMe);

  const toTop = $("#to-top");
  toTop.addEventListener("click", () => window.scrollTo({top:0, behavior:"smooth"}));
  window.addEventListener("scroll", () => { toTop.hidden = window.scrollY < 900; }, {passive:true});
  matchMedia(CAL_GRID_QUERY).addEventListener("change", () => { if(state.view === "cal") renderCalendar(); });
  matchMedia(WIDE_QUERY).addEventListener("change", (e) => {
    if(e.matches && state.view === "map") setView("list");
    ensureMap();
  });
}

let lastFocus = null;
function openSheet(){ lastFocus = document.activeElement; updateBadge(); $("#sheet-backdrop").hidden = false; $("#sheet").hidden = false; document.body.style.overflow = "hidden"; $("#sheet-close").focus(); }
function closeSheet(){ $("#sheet").hidden = true; $("#sheet-backdrop").hidden = true; document.body.style.overflow = ""; if(lastFocus) lastFocus.focus(); }
function closePopup(){ $("#event-popup").hidden = true; document.body.style.overflow = ""; if(lastFocus) lastFocus.focus(); }

function setView(v){
  state.view = v;
  document.querySelectorAll(".view-btn").forEach((b) => b.setAttribute("aria-selected", b.dataset.view === v));
  $("#view-list").hidden = v === "cal";
  $("#view-cal").hidden = v !== "cal";
  document.body.classList.toggle("show-map", v === "map");
  history.replaceState(null, "", v === "list" ? location.pathname + location.search : "#" + (v === "cal" ? "calendar" : "map"));
  if(v === "cal") renderCalendar();
  ensureMap();
}

/* ── map ───────────────────────────────────────────────────────────────── */
let map = null, markers = {}, leafletLoading = null;

function mapVisible(){ return state.view === "map" || (state.view === "list" && matchMedia(WIDE_QUERY).matches); }
function loadLeaflet(){
  if(window.L) return Promise.resolve();
  if(leafletLoading) return leafletLoading;
  leafletLoading = new Promise((res, rej) => {
    const css = document.createElement("link");
    css.rel = "stylesheet"; css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    css.integrity = "sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY="; css.crossOrigin = "";
    document.head.appendChild(css);
    const s = document.createElement("script");
    s.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    s.integrity = "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo="; s.crossOrigin = "";
    s.onload = res; s.onerror = rej;
    document.head.appendChild(s);
  });
  return leafletLoading;
}
async function ensureMap(){
  if(!mapVisible()) return;
  if(map){ map.invalidateSize(); return; }
  try{ await loadLeaflet(); }catch(e){ $("#map-note").textContent = "The map couldn't load. The list still works."; return; }
  map = L.map("map", {scrollWheelZoom:false, zoomControl:true}).setView([-33.885, 151.205], 13);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom:18, attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Gallery locations: <a href="https://www.spatial.nsw.gov.au/">NSW Spatial Services</a> (CC BY 4.0)',
  }).addTo(map);
  updateMap(true);
}
function updateMap(fit){
  if(!map) return;
  Object.values(markers).forEach((m) => m.remove());
  markers = {};
  const byGal = {};
  state.filtered.forEach((ex) => {
    const g = ex._gal;
    if(!g || !g.latitude || !g.longitude) return;
    (byGal[g.id] = byGal[g.id] || {g, shows:[]}).shows.push(ex);
  });
  const pts = [];
  Object.values(byGal).forEach(({g, shows}) => {
    const icon = L.divIcon({className:"", html:'<span class="pin">' + shows.length + '</span>', iconSize:[30,30], iconAnchor:[15,15]});
    const m = L.marker([g.latitude, g.longitude], {icon, title:g.name, alt:g.name + ", " + shows.length + " exhibitions", keyboard:true}).addTo(map);
    m.bindPopup('<b>' + esc(g.name) + '</b><br><span style="color:var(--muted)">' + esc([g.address, g.suburb].filter(Boolean).join(", ")) + '</span>' +
      '<ul>' + shows.map((ex) => '<li>' + esc(ex.title) + (ex.end_date ? ' <span style="color:var(--muted)">until ' + esc(fmt(ex.end_date)) + '</span>' : "") + '</li>').join("") + '</ul>' +
      (g.hours ? '<div style="margin-top:6px;color:var(--muted);font-size:13px">' + esc(g.hours.slice(0, 120)) + '</div>' : ""));
    m.on("click", () => highlightCards(g.id));
    markers[g.id] = m;
    pts.push([g.latitude, g.longitude]);
  });
  const placed = Object.values(byGal).reduce((a, x) => a + x.shows.length, 0);
  $("#map-note").textContent = placed < state.filtered.length
    ? placed + " of " + state.filtered.length + " shown on the map. Numbers are exhibitions per gallery."
    : "Numbers show exhibitions on now at each gallery.";
  if(fit !== false && pts.length) map.fitBounds(pts, {padding:[30,30], maxZoom:15});
}
function lightPin(id, on){
  const m = markers[id]; if(!m) return;
  const el = m.getElement && m.getElement(); if(!el) return;
  const pin = el.querySelector(".pin"); if(pin) pin.classList.toggle("lit", on);
}
function highlightCards(id){
  document.querySelectorAll(".ex.lit").forEach((c) => c.classList.remove("lit"));
  const cards = document.querySelectorAll('.ex[data-gallery="' + CSS.escape(id) + '"]');
  cards.forEach((c) => c.classList.add("lit"));
  if(cards[0] && state.view === "list") cards[0].scrollIntoView({behavior:"smooth", block:"center"});
}
function nearMe(){
  if(!navigator.geolocation){ $("#map-note").textContent = "Your browser can't share a location."; return; }
  $("#map-note").textContent = "Finding you…";
  navigator.geolocation.getCurrentPosition((pos) => {
    if(!map) return;
    const ll = [pos.coords.latitude, pos.coords.longitude];
    map.setView(ll, 15);
    L.circleMarker(ll, {radius:8, color:"#fff", weight:2, fillColor:"#1D4ED8", fillOpacity:1}).addTo(map);
    $("#map-note").textContent = "Galleries near you.";
  }, () => { $("#map-note").textContent = "Couldn't get your location."; }, {timeout:10000});
}

/* ── calendar ──────────────────────────────────────────────────────────── */
const calState = {year:TODAY.getFullYear(), month:TODAY.getMonth()};
const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const DOW = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];

function stepMonth(d){
  calState.month += d;
  if(calState.month < 0){ calState.month = 11; calState.year--; }
  if(calState.month > 11){ calState.month = 0; calState.year++; }
  renderCalendar();
}
function dateIndex(){
  const idx = {};
  state.filtered.forEach((ex) => {
    const o = openDate(ex);
    if(o) (idx[o] = idx[o] || []).push({ex, type:"open"});
    if(ex.end_date && ex.end_date !== o) (idx[ex.end_date] = idx[ex.end_date] || []).push({ex, type:"close"});
  });
  return idx;
}
function renderCalendar(){
  const wide = matchMedia(CAL_GRID_QUERY).matches;
  $("#cal-toolbar").hidden = !wide;
  wide ? renderCalGrid() : renderAgenda();
}
function renderCalGrid(){
  const idx = dateIndex();
  const first = new Date(calState.year, calState.month, 1);
  $("#cal-title").textContent = MONTHS[calState.month] + " " + calState.year;
  const startDow = (first.getDay() + 6) % 7;
  const days = new Date(calState.year, calState.month + 1, 0).getDate();
  let html = '<div class="cal-grid">';
  DOW.forEach((d) => { html += '<div class="cal-dow">' + d + "</div>"; });
  const cells = Math.ceil((startDow + days) / 7) * 7;
  for(let i = 0; i < cells; i++){
    const num = i - startDow + 1;
    const d = new Date(calState.year, calState.month, num);
    const key = ymd(d), evs = idx[key] || [];
    html += '<div class="cal-cell' + (num >= 1 && num <= days ? "" : " other-month") + (key === TODAY_STR ? " today" : "") +
      (evs.length ? " has-events" : "") + '" data-date="' + key + '"' + (evs.length ? ' tabindex="0" role="button" aria-label="' + esc(dayName(key) + ", " + evs.length + " events") + '"' : "") +
      '><div class="cal-day-num">' + d.getDate() + "</div>";
    evs.slice(0, 3).forEach((e) => { html += '<span class="cal-dot ' + e.type + '">' + (e.type === "close" ? "Ends: " : "") + esc(e.ex.title) + "</span>"; });
    if(evs.length > 3) html += '<span class="cal-more">+' + (evs.length - 3) + " more</span>";
    html += "</div>";
  }
  $("#cal-body").innerHTML = html + "</div>";
  $("#cal-body").querySelectorAll(".cal-cell.has-events").forEach((c) => {
    const open = () => openPopup(c.dataset.date, idx[c.dataset.date]);
    c.addEventListener("click", open);
    c.addEventListener("keydown", (e) => { if(e.key === "Enter" || e.key === " "){ e.preventDefault(); open(); } });
  });
}
function renderAgenda(){
  const idx = dateIndex();
  const dates = Object.keys(idx).filter((d) => d >= TODAY_STR).sort();
  if(!dates.length){ $("#cal-body").innerHTML = '<div class="empty"><p>Nothing dated matches your filters.</p></div>'; return; }
  const box = document.createElement("div"); box.className = "cal-agenda";
  dates.forEach((key) => {
    const head = document.createElement("div"); head.className = "agenda-head";
    head.innerHTML = "<span>" + esc(dayName(key)) + '</span><span class="agenda-n">' + idx[key].length + "</span>";
    box.appendChild(head);
    idx[key].forEach((e) => box.appendChild(eventRow(e)));
  });
  $("#cal-body").innerHTML = ""; $("#cal-body").appendChild(box);
}
function eventRow(e){
  const ex = e.ex;
  const row = document.createElement("article");
  row.className = "ex as-card";
  row.innerHTML = '<span class="ex-badge' + (e.type === "open" ? " hot" : "") + '">' + (e.type === "open" ? "Opens" + (ex.opening_time ? " · " + esc(ex.opening_time) : "") : "Closes") + "</span>" +
    "<h3>" + esc(ex.title) + "</h3>" +
    (ex.venue || ex.suburb ? '<div class="ex-where">' + esc([ex.venue, ex.suburb].filter(Boolean).join(", ")) + "</div>" : "") +
    actionsHtml(ex);
  wireCard(row, ex);
  return row;
}
function openPopup(key, evs){
  lastFocus = document.activeElement;
  $("#popup-title").textContent = fmt(key, {weekday:"long", day:"numeric", month:"long"});
  const body = $("#popup-body"); body.innerHTML = "";
  evs.forEach((e) => body.appendChild(eventRow(e)));
  $("#event-popup").hidden = false; document.body.style.overflow = "hidden";
  $("#popup-close").focus();
}

/* ── calendar export ───────────────────────────────────────────────────── */
// "6-8 PM", "6:00 PM", "6pm - 8pm" -> [18,0,20,0]; defaults to 6–8 pm.
function openingHours(ex){
  const t = String(ex.opening_time || "").toLowerCase();
  const m = t.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/) ||
            t.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/);
  if(!m) return [18,0,20,0];
  const ap2 = m[6] || m[3] || "pm", ap1 = m[3] || ap2;
  const h = (n, ap) => { n = Number(n) % 12; return ap === "pm" ? n + 12 : n; };
  const sh = h(m[1], ap1), sm = Number(m[2] || 0);
  const eh = m[4] ? h(m[4], ap2) : sh + 2, em = Number(m[5] || 0);
  return [sh, sm, eh > sh ? eh : sh + 2, em];
}
function stamp(date, hh, mm){ return date.replace(/-/g, "") + "T" + String(hh).padStart(2,"0") + String(mm).padStart(2,"0") + "00"; }
function icsEscape(s){ return String(s || "").replace(/\\/g,"\\\\").replace(/;/g,"\\;").replace(/,/g,"\\,").replace(/\n/g,"\\n"); }
function makeICS(ex){
  const date = openDate(ex); if(!date) return null;
  const [sh, sm, eh, em] = openingHours(ex);
  const location = [ex.venue, ex.address, ex.suburb].filter(Boolean).join(", ");
  return ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//ArtSydney//Exhibitions//EN","BEGIN:VEVENT",
    "UID:" + ex.id + "@artsydney",
    "DTSTART;TZID=Australia/Sydney:" + stamp(date, sh, sm), "DTEND;TZID=Australia/Sydney:" + stamp(date, eh, em),
    "SUMMARY:" + icsEscape("Opening: " + ex.title + (ex.venue ? " at " + ex.venue : "")),
    "DESCRIPTION:" + icsEscape((ex.description || "") + (ex.end_date ? "\nOn until " + fmt(ex.end_date) : "")),
    location ? "LOCATION:" + icsEscape(location) : "",
    ex.website ? "URL:" + ex.website : "",
    "END:VEVENT","END:VCALENDAR"].filter(Boolean).join("\r\n");
}
function downloadICS(ex){
  const content = makeICS(ex); if(!content) return;
  const url = URL.createObjectURL(new Blob([content], {type:"text/calendar;charset=utf-8"}));
  if(IS_IOS){ window.location.href = url; }
  else{
    const a = document.createElement("a"); a.href = url;
    a.download = String(ex.title || "event").replace(/[^a-zA-Z0-9]/g,"_").slice(0,50) + ".ics"; a.click();
  }
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
function buildGoogleCalUrl(ex){
  const date = openDate(ex); if(!date) return "#";
  const [sh, sm, eh, em] = openingHours(ex);
  const location = [ex.venue, ex.address, ex.suburb].filter(Boolean).join(", ");
  const base = IS_IOS ? "comgooglecalendar://calendar/render?action=TEMPLATE" : "https://calendar.google.com/calendar/render?action=TEMPLATE";
  // Built by hand: percent-encoding the slash in dates= hangs Google Calendar.
  return base + "&text=" + encodeURIComponent("Opening: " + ex.title + (ex.venue ? " at " + ex.venue : "")) +
    "&dates=" + stamp(date, sh, sm) + "/" + stamp(date, eh, em) + "&ctz=Australia/Sydney" +
    "&details=" + encodeURIComponent(ex.description || "") + (location ? "&location=" + encodeURIComponent(location) : "");
}
