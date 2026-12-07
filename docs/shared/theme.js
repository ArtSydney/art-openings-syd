/* ArtSydney colour schemes. Load in <head> without defer, so the scheme is set
   before the first paint and there is no flash of the wrong colours.
   The choice is kept in localStorage under one key; all ArtSydney sites share
   the artsydney.github.io origin, so it carries across them. "auto" follows
   the device's light/dark setting. */
(function(){
  var KEY = "artsydney.theme";
  var SCHEMES = [
    {id:"auto",    name:"Automatic", note:"Follows your device",  sw:["#F5F3EE","#121214"]},
    {id:"paper",   name:"Paper",     note:"Warm and light",       sw:["#F5F3EE","#C2410C","#2F55C9","#0F766E"]},
    {id:"gallery", name:"Gallery",   note:"Stark white, high contrast", sw:["#FFFFFF","#000000","#B3261E","#1D4ED8"]},
    {id:"night",   name:"Night",     note:"Dark",                 sw:["#121214","#FB8A5C","#93ABFF","#4FD1C1"]},
    {id:"harbour", name:"Harbour",   note:"Deep blue",            sw:["#0D1B26","#FFA37A","#A9BEFF","#5FE0CF"]}
  ];
  var dark = window.matchMedia ? matchMedia("(prefers-color-scheme: dark)") : null;

  function saved(){
    try{ return localStorage.getItem(KEY) || "auto"; }catch(e){ return "auto"; }
  }
  function resolve(id){
    if(id === "auto") return dark && dark.matches ? "night" : "paper";
    return SCHEMES.some(function(s){ return s.id === id; }) ? id : "paper";
  }
  function apply(id){
    var root = document.documentElement;
    root.setAttribute("data-theme", resolve(id));
    root.setAttribute("data-theme-choice", id);
    var meta = document.querySelector('meta[name="theme-color"]');
    if(meta){
      var bg = getComputedStyle(root).getPropertyValue("--bg").trim();
      if(bg) meta.setAttribute("content", bg);
    }
  }
  apply(saved());
  if(dark && dark.addEventListener){
    dark.addEventListener("change", function(){ if(saved() === "auto") apply("auto"); });
  }
  // Another ArtSydney tab changed the scheme: follow it.
  window.addEventListener("storage", function(e){ if(e.key === KEY) { apply(saved()); sync(); } });

  var menu, btn;
  function sync(){
    if(!menu) return;
    var cur = saved();
    menu.querySelectorAll("[data-scheme]").forEach(function(b){
      b.setAttribute("aria-checked", b.getAttribute("data-scheme") === cur ? "true" : "false");
    });
  }
  function close(){ if(menu){ menu.hidden = true; btn.setAttribute("aria-expanded","false"); } }

  function build(slot){
    slot.classList.add("as-theme");
    btn = document.createElement("button");
    btn.type = "button"; btn.className = "as-theme-btn";
    btn.setAttribute("aria-haspopup","true"); btn.setAttribute("aria-expanded","false");
    btn.innerHTML = '<span class="as-theme-dots" aria-hidden="true">' +
      '<i style="background:var(--exhibitions)"></i><i style="background:var(--calls)"></i><i style="background:var(--theatre)"></i>' +
      '</span><span class="as-theme-label">Colours</span>';
    btn.setAttribute("aria-label", "Colour scheme");
    menu = document.createElement("div");
    menu.className = "as-theme-menu"; menu.hidden = true;
    menu.setAttribute("role","radiogroup"); menu.setAttribute("aria-label","Colour scheme");
    var html = "<p>Colour scheme</p>";
    SCHEMES.forEach(function(s){
      html += '<button type="button" role="radio" class="as-theme-opt" data-scheme="' + s.id + '">' +
        '<span class="sw" aria-hidden="true">' + s.sw.map(function(c){ return '<i style="background:' + c + '"></i>'; }).join("") + "</span>" +
        "<span>" + s.name + "<small>" + s.note + "</small></span></button>";
    });
    menu.innerHTML = html;
    slot.appendChild(btn); slot.appendChild(menu);

    btn.addEventListener("click", function(){
      var open = menu.hidden;
      menu.hidden = !open; btn.setAttribute("aria-expanded", String(open));
      if(open){ var c = menu.querySelector('[aria-checked="true"]'); if(c) c.focus(); }
    });
    menu.addEventListener("click", function(e){
      var b = e.target.closest("[data-scheme]");
      if(!b) return;
      var id = b.getAttribute("data-scheme");
      try{ localStorage.setItem(KEY, id); }catch(err){}
      apply(id); sync(); close(); btn.focus();
    });
    menu.addEventListener("keydown", function(e){
      var opts = Array.prototype.slice.call(menu.querySelectorAll("[data-scheme]"));
      var i = opts.indexOf(document.activeElement);
      if(e.key === "ArrowDown" || e.key === "ArrowUp"){
        e.preventDefault();
        opts[(i + (e.key === "ArrowDown" ? 1 : opts.length - 1)) % opts.length].focus();
      }
      if(e.key === "Escape"){ close(); btn.focus(); }
    });
    document.addEventListener("click", function(e){ if(!slot.contains(e.target)) close(); });
    sync();
  }

  function ready(){
    document.querySelectorAll("[data-as-theme]").forEach(build);
    // On phones the section nav scrolls sideways; start it on the current page.
    addNavIcons();
    // Run again on load, once web fonts have set the final widths.
    centreNav();
    window.addEventListener("load", centreNav);
  }
  // Icons for the phone tab bar (hidden on wider screens by artsydney.css).
  var ICONS = {
    week: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M8 14h3"/>',
    exhibitions: '<rect x="4" y="3" width="16" height="18" rx="1.5"/><rect x="8" y="7" width="8" height="8"/><path d="M8 18h8"/>',
    calls: '<path d="M4 10v4a1 1 0 0 0 1 1h3l6 4V5L8 9H5a1 1 0 0 0-1 1z"/><path d="M18 9a4 4 0 0 1 0 6"/>',
    theatre: '<path d="M4 4h16v6a8 8 0 0 1-16 0z"/><path d="M8.5 9h.01M15.5 9h.01M9 13a4 4 0 0 0 6 0"/>',
    galleries: '<path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>'
  };
  function addNavIcons(){
    document.querySelectorAll(".as-nav a").forEach(function(a){
      if(a.querySelector("svg")) return;
      var h = a.getAttribute("href") || "", k =
        /week/.test(h) ? "week" : /galleries/.test(h) ? "galleries" : /grants/.test(h) ? "calls" :
        /theatre/.test(h) ? "theatre" : "exhibitions";
      var span = document.createElement("span");
      span.textContent = a.textContent.trim();
      a.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICONS[k] + '</svg>';
      a.appendChild(span);
    });
  }
  function centreNav(){
    var nav = document.querySelector(".as-nav"), cur = nav && nav.querySelector('[aria-current="page"]');
    if(!cur || nav.scrollWidth <= nav.clientWidth) return;
    var n = nav.getBoundingClientRect(), c = cur.getBoundingClientRect();
    nav.scrollLeft += (c.left - n.left) - (n.width - c.width) / 2;
  }
  if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready);
  else ready();

  window.ArtSydneyTheme = {set:function(id){ try{ localStorage.setItem(KEY,id); }catch(e){} apply(id); sync(); }, get:saved};
})();
