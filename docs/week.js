/* ArtSydney · This week. Reads the three sites' published data from the same
   origin and shows what matters in the next seven days. */

const $ = (s) => document.querySelector(s);

// Dates are Sydney dates, whatever timezone the viewer is in.
function sydneyToday(){
  const p = new Intl.DateTimeFormat("en-CA", {timeZone:"Australia/Sydney", year:"numeric", month:"2-digit", day:"2-digit"})
    .formatToParts(new Date()).reduce((a, x) => (a[x.type] = x.value, a), {});
  return p.year + "-" + p.month + "-" + p.day;
}
const TODAY = sydneyToday();
function addDays(s, n){
  const d = new Date(s + "T00:00:00"); d.setDate(d.getDate() + n);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function days(s){ return s ? Math.round((new Date(s.slice(0,10) + "T00:00:00") - new Date(TODAY + "T00:00:00")) / 86400000) : null; }
function fmt(s, o){ const d = new Date(String(s).slice(0,10) + "T00:00:00"); return isNaN(d) ? "" : d.toLocaleDateString("en-AU", o || {day:"numeric", month:"short"}); }
function relDay(s){
  const n = days(s);
  if(n === 0) return "today";
  if(n === 1) return "tomorrow";
  if(n > 1 && n < 7) return fmt(s, {weekday:"short", day:"numeric"});
  return fmt(s);
}
function esc(s){ return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function safe(u){ return typeof u === "string" && /^https?:\/\//i.test(u) ? esc(u) : ""; }
function titleOf(ex){ return String(ex.title || "").replace(/^group exhibition:\s*/i, ""); }
function li(title, href, meta, tag){
  const t = href ? '<a href="' + href + '" target="_blank" rel="noopener">' + esc(title) + "</a>" : esc(title);
  return '<li><div><div class="t">' + t + '</div><div class="m">' + meta + "</div></div>" + (tag || "") + "</li>";
}
async function get(url){ try{ const r = await fetch(url); return r.ok ? await r.json() : null; }catch(e){ return null; } }

(async function(){
  $("#range").textContent = fmt(TODAY, {weekday:"short", day:"numeric", month:"long"}) + " – " + fmt(addDays(TODAY, 6), {weekday:"short", day:"numeric", month:"long"});
  const [ex, gal, calls, th] = await Promise.all([
    get("data-current.json"), get("galleries.json"),
    get("../art-grants-dashboard/data.json"), get("../sydney-theatre/data-current.json"),
  ]);
  exhibitions(ex, gal);
  openCalls(calls);
  theatre(th);
})();

function exhibitions(json, gal){
  if(!json){ $("#ex-list").innerHTML = '<li class="none">Exhibitions are unavailable right now.</li>'; return; }
  const G = {}; ((gal && gal.galleries) || []).forEach((g) => { G[g.id] = g; });
  const live = (json.exhibitions || []).filter((e) => e.status !== "closed" && !(e.end_date && e.end_date < TODAY));
  const on = live.filter((e) => (e.start_date || e.opening_date || "9999") <= TODAY);
  $("#n-ex").textContent = on.length;
  const link = (e) => safe(e.source === "instagram" && e.source_url ? e.source_url : e.website);
  const where = (e) => esc([e.venue, e.suburb].filter(Boolean).join(", "));

  let closing = on.filter((e) => days(e.end_date) !== null && days(e.end_date) <= 7).sort((a,b) => a.end_date.localeCompare(b.end_date));
  if(closing.length < 3){
    closing = on.filter((e) => e.end_date).sort((a,b) => a.end_date.localeCompare(b.end_date)).slice(0, 6);
    $("#ex-head").textContent = "Closing soon";
  }
  $("#ex-list").innerHTML = closing.slice(0, 6).map((e) =>
    li(titleOf(e), link(e), where(e) + ' · <span class="when">closes ' + esc(relDay(e.end_date)) + "</span>")).join("") ||
    '<li class="none">Nothing closes this week.</li>';

  const openings = live.filter((e) => { const n = days(e.opening_date || e.start_date); return n !== null && n >= 0 && n <= 14; })
    .sort((a,b) => (a.opening_date || a.start_date).localeCompare(b.opening_date || b.start_date));
  if(openings.length){
    $("#openings").innerHTML = openings.slice(0, 12).map((e) => {
      const href = link(e);
      return '<a class="as-card" ' + (href ? 'href="' + href + '" target="_blank" rel="noopener"' : 'href="/art-openings-syd/"') + '>' +
        '<div class="w">' + esc(relDay(e.opening_date || e.start_date)) + (e.opening_time ? " · " + esc(e.opening_time) : "") + "</div>" +
        '<div class="t" style="margin-top:4px">' + esc(titleOf(e)) + '</div><div class="m">' + where(e) + "</div></a>";
    }).join("");
    $("#openings-sec").hidden = false;
  }

  // Major shows: museums and public galleries, running at least three more weeks.
  const big = ["museum", "public", "institution", "university"];
  const seen = new Set();
  const majors = on.filter((e) => {
    const g = G[e.gallery_key];
    return g && big.includes(g.type) && days(e.end_date) !== null && days(e.end_date) >= 21;
  }).sort((a,b) => a.end_date.localeCompare(b.end_date)).filter((e) => {
    // One per gallery first, so four tiles aren't all the same building.
    if(seen.has(e.gallery_key)) return false; seen.add(e.gallery_key); return true;
  }).slice(0, 4);
  if(majors.length){
    $("#majors").innerHTML = majors.map((e) => {
      const href = link(e) || "/art-openings-syd/";
      return '<a class="major" href="' + href + '"' + (link(e) ? ' target="_blank" rel="noopener"' : "") + '>' +
        '<div class="major-tile"><span class="venue">' + esc(G[e.gallery_key].name) + '</span><span class="big">' + esc(titleOf(e)) + "</span></div>" +
        '<div class="m">Until ' + esc(fmt(e.end_date, {day:"numeric", month:"long"})) + "</div></a>";
    }).join("");
    $("#majors-sec").hidden = false;
  }
}

function openCalls(json){
  if(!json){ $("#calls-list").innerHTML = '<li class="none">Open calls are unavailable right now.</li>'; return; }
  const open = (json.items || []).filter((i) => i.status === "active" && i.au_eligibility !== "ineligible");
  $("#n-calls").textContent = open.length;
  let soon = open.filter((i) => { const n = days(i.deadline); return n !== null && n >= 0 && n <= 7; });
  if(soon.length < 4){
    soon = open.filter((i) => { const n = days(i.deadline); return n !== null && n >= 0 && n <= 14; });
    $("#calls-head").textContent = "Deadlines in the next fortnight";
  }
  // Money first within the same day helps the eye; then by deadline.
  soon.sort((a,b) => a.deadline.localeCompare(b.deadline));
  $("#calls-list").innerHTML = soon.slice(0, 6).map((i) =>
    li(i.title, safe(i.link), esc(i.category || "Open call") + ' · <span class="when">' + esc(relDay(i.deadline)) + "</span>",
       i.amount ? '<span class="money">' + esc(i.amount) + "</span>" : "")).join("") ||
    '<li class="none">No deadlines in the next fortnight.</li>';
}

function theatre(list){
  if(!Array.isArray(list)){ $("#th-list").innerHTML = '<li class="none">Theatre listings are unavailable right now.</li>'; return; }
  const tonight = list.filter((s) => s.status === "active" && String(s.start_date || "").slice(0,10) <= TODAY &&
    (!s.end_date || String(s.end_date).slice(0,10) >= TODAY));
  // The same production can arrive from two sources under slightly different
  // venue names; count and show it once.
  const key = (s) => String(s.title || "").toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]/g, "");
  const uniq = []; const seen = new Set();
  tonight.forEach((s) => { const k = key(s); if(!seen.has(k)){ seen.add(k); uniq.push(s); } });
  $("#n-th").textContent = uniq.length;
  uniq.sort((a,b) => String(a.end_date || "9999").localeCompare(String(b.end_date || "9999")));
  $("#th-list").innerHTML = uniq.slice(0, 6).map((s) => {
    const venue = String(s.venue || "").split("|").map((x) => x.trim()).filter(Boolean).reverse().join(", ");
    const until = s.end_date && s.end_date.slice(0,10) !== TODAY ? " · until " + esc(fmt(s.end_date)) : ' · <span class="when">last night</span>';
    return li(s.title, safe(s.booking_url), esc(venue) + until, s.price_from ? '<span class="price">from $' + esc(s.price_from) + "</span>" : "");
  }).join("") || '<li class="none">Nothing listed tonight.</li>';
}
