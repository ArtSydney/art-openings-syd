"""Write docs/openings.ics: a calendar people subscribe to once.

Every exhibition with a known opening night from 60 days back to 120 days
ahead becomes one event. Where the opening time is known ("6-8 PM") the event
is timed; otherwise it is an all-day event on the opening date. Apple, Google
and Outlook re-fetch a subscribed feed on their own schedule, so new openings
appear without anyone saving them one at a time.
"""
from __future__ import annotations

import hashlib
import re
from datetime import date, datetime, timedelta, timezone

FEED_PATH = "docs/openings.ics"
SITE = "https://artsydney.github.io/art-openings-syd/"
PAST_DAYS = 60
AHEAD_DAYS = 120

_TIME = re.compile(
    r"(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?"
    r"|(\d{1,2})(?::(\d{2}))?\s*(am|pm)", re.I)


def opening_hours(text: str):
    """'6-8 PM' -> (18, 0, 20, 0). None when there is no usable time."""
    m = _TIME.search(text or "")
    if not m:
        return None
    if m.group(1):
        h1, m1, ap1, h2, m2, ap2 = m.group(1, 2, 3, 4, 5, 6)
    else:
        h1, m1, ap1 = m.group(7, 8, 9)
        h2, m2, ap2 = None, None, None
    ap2 = (ap2 or ap1 or "pm").lower()
    ap1 = (ap1 or ap2).lower()

    def to24(h, ap):
        h = int(h) % 12
        return h + 12 if ap == "pm" else h

    sh, sm = to24(h1, ap1), int(m1 or 0)
    if h2:
        eh, em = to24(h2, ap2), int(m2 or 0)
        if (eh, em) <= (sh, sm):
            eh, em = sh + 2, sm
    else:
        eh, em = sh + 2, sm
    if not (0 <= sh <= 23 and 0 <= eh <= 23):
        return None
    return sh, sm, eh, em


def _esc(s: str) -> str:
    return (str(s or "").replace("\\", "\\\\").replace(";", "\\;")
            .replace(",", "\\,").replace("\r", "").replace("\n", "\\n"))


def _fold(line: str) -> str:
    """RFC 5545: lines longer than 75 octets continue on the next line after a space."""
    out, cur = [], b""
    for ch in line:
        b = ch.encode("utf-8")
        if len(cur) + len(b) > 74:
            out.append(cur.decode("utf-8"))
            cur = b" " + b
        else:
            cur += b
    out.append(cur.decode("utf-8"))
    return "\r\n".join(out)


def _title(rec) -> str:
    return re.sub(r"^group exhibition:\s*", "", rec.get("title") or "", flags=re.I)


def build_feed(records, today: date) -> tuple[str, int]:
    lo, hi = today - timedelta(days=PAST_DAYS), today + timedelta(days=AHEAD_DAYS)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    lines = [
        "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ArtSydney//Opening nights//EN",
        "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
        "X-WR-CALNAME:Sydney art opening nights",
        "X-WR-CALDESC:Exhibition openings at Sydney galleries\\, from ArtSydney",
        "X-WR-TIMEZONE:Australia/Sydney",
        "REFRESH-INTERVAL;VALUE=DURATION:PT12H", "X-PUBLISHED-TTL:PT12H",
    ]
    n = 0
    for rec in records:
        od = rec.get("opening_date")
        if not od or rec.get("status") not in ("active", "closed"):
            continue
        try:
            day = date.fromisoformat(od[:10])
        except ValueError:
            continue
        if not lo <= day <= hi:
            continue
        venue = rec.get("venue") or ""
        where = ", ".join(x for x in (venue, rec.get("address"), rec.get("suburb")) if x)
        link = rec.get("source_url") if rec.get("source") == "instagram" else rec.get("website")
        desc = []
        if rec.get("artist") and rec["artist"] != "Group Exhibition":
            desc.append(rec["artist"])
        if rec.get("end_date"):
            desc.append("On until " + rec["end_date"])
        if link:
            desc.append(link)
        uid = hashlib.sha1(str(rec.get("id")).encode()).hexdigest()[:16] + "@artsydney"
        hours = opening_hours(rec.get("opening_time") or "")
        ev = ["BEGIN:VEVENT", "UID:" + uid, "DTSTAMP:" + stamp]
        if hours:
            sh, sm, eh, em = hours
            d = day.strftime("%Y%m%d")
            ev += [f"DTSTART;TZID=Australia/Sydney:{d}T{sh:02d}{sm:02d}00",
                   f"DTEND;TZID=Australia/Sydney:{d}T{eh:02d}{em:02d}00"]
        else:
            ev += ["DTSTART;VALUE=DATE:" + day.strftime("%Y%m%d"),
                   "DTEND;VALUE=DATE:" + (day + timedelta(days=1)).strftime("%Y%m%d")]
        ev += ["SUMMARY:" + _esc("Opening: " + _title(rec) + (f" at {venue}" if venue else "")),
               "DESCRIPTION:" + _esc("\n".join(desc))]
        if where:
            ev.append("LOCATION:" + _esc(where))
        if link and link.startswith("http"):
            ev.append("URL:" + link)
        ev.append("END:VEVENT")
        lines += ev
        n += 1
    lines.append("END:VCALENDAR")
    return "\r\n".join(_fold(l) for l in lines) + "\r\n", n


def write_feed(records, today: date, path: str = FEED_PATH) -> int:
    text, n = build_feed(records, today)
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write(text)
    return n
