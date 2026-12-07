"""Re-check stored exhibitions against the publishing rules on every run.

Rules applied at intake only protect new records; this pass holds the stored
ones to the same standard, so tightening a rule also cleans what is already
live. Only active / needs_review records are touched; closed and suppressed
are history. manual.json entries are trusted.

  junk title        page or profile titles, not shows    -> suppressed
  not at a gallery  venue not in galleries.json          -> needs_review
  generic duplicate "exhibition at X" beside a named show
                    at X with the same end date          -> suppressed
"""

import re
from collections import defaultdict

# Titles that are web page or social profile titles, or non-art events.
# Each was live on the site in Dec 2026.
JUNK_TITLE_PATTERNS = [
    r"instagram photos and videos",
    r"\(@[\w.]+\)",                      # "Sydney Contemporary (@sydneycontemporary)"
    r"^visit\s*\|",                      # "Visit | Sydney Contemporary"
    r"\b(royal )?easter show\b",
    r"\bopening hours\b",
    r"\bwhat'?s on\b",
    r"\btickets?\b.*\|",                 # "Tickets | Venue"
]
_JUNK_RE = re.compile("|".join(JUNK_TITLE_PATTERNS), re.I)

TRUSTED_SOURCES = {"manual"}


def junk_title(title, venue=""):
    """Reason string if `title` is not the name of a show, else ''."""
    t = (title or "").strip()
    if not t:
        return "empty title"
    m = _JUNK_RE.search(t)
    if m:
        return f"page/profile title ({m.group(0)!r})"
    v = (venue or "").strip().lower()
    tl = t.lower()
    # "Art Gallery Of Nsw Exhibition", "Exhibitions at Artspace"
    if v and tl in (f"{v} exhibition", f"{v} exhibitions", f"exhibitions at {v}"):
        return "venue name, not a show"
    return ""


def _generic(title, venue):
    tl = (title or "").strip().lower()
    v = (venue or "").strip().lower()
    return tl in ("exhibition", "group exhibition", "new works", "solo exhibition") \
        or (v and tl in (f"exhibition at {v}", f"group exhibition at {v}", f"new works at {v}"))


def cleanup_state(state, galleries, match_gallery):
    """Apply the rules to stored records in place. Returns {reason: count}."""
    counts = defaultdict(int)
    live = {}
    for key, rec in state.items():
        if key.startswith("__") or not isinstance(rec, dict):
            continue
        if rec.get("status") not in ("active", "needs_review"):
            continue
        if rec.get("source") in TRUSTED_SOURCES:
            continue
        reason = junk_title(rec.get("title"), rec.get("venue"))
        if reason:
            rec["status"] = "suppressed"
            rec["suppressed_reason"] = reason
            counts["junk title"] += 1
            continue
        gkey = match_gallery(galleries, rec.get("venue") or "") if rec.get("venue") else None
        if gkey:
            rec["gallery_id"] = gkey
        elif rec.get("status") == "active":
            rec["status"] = "needs_review"
            counts["not at a known gallery"] += 1
            continue
        if gkey and rec.get("status") == "active":
            live[key] = rec

    # "exhibition at Nanda/Hobbs" beside "James Drinkwater: Cornucopia" at
    # Nanda/Hobbs, same dates: the same show, once named and once not.
    by_show = defaultdict(list)
    for key, rec in live.items():
        by_show[(rec["gallery_id"], rec.get("end_date") or "")].append((key, rec))
    for (_g, end), group in by_show.items():
        if not end or len(group) < 2:
            continue
        named = [k for k, r in group if not _generic(r.get("title"), r.get("venue"))]
        if not named:
            continue
        for key, rec in group:
            if _generic(rec.get("title"), rec.get("venue")):
                rec["status"] = "suppressed"
                rec["suppressed_reason"] = f"generic duplicate of {state[named[0]].get('title')!r}"
                counts["generic duplicate"] += 1

    for reason, n in sorted(counts.items()):
        print(f"[cleanup] {n} {reason}")
    return dict(counts)
