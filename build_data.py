"""Build docs/data.json from seen.json for the frontend."""

import json
import os
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from state import NO_END_DATE_DAYS, load_state
from galleries import load_galleries, fuzzy_match_gallery
from ics_feed import write_feed

SYDNEY = ZoneInfo("Australia/Sydney")


def build():
    """Filter active + closed records and write docs/data.json."""
    state = load_state()
    galleries = load_galleries()

    records = []

    for key, rec in state.items():
        if key.startswith("__"):
            continue

        status = rec.get("status", "active")
        if status not in ("active", "closed"):
            continue

        venue = rec.get("venue", "")

        # Resolve venue to canonical gallery name so frontend name-lookup always matches,
        # regardless of whether the scraper wrote "Sullivan + Strumpf" or "Sullivan+Strumpf"
        gallery_key = fuzzy_match_gallery(galleries, venue) if venue else None
        canonical_venue = galleries[gallery_key]["name"] if gallery_key else venue
        # A known gallery's address beats whatever the listing said: listings
        # keep a gallery's old address for years after it moves.
        gal = galleries[gallery_key] if gallery_key else {}
        address = gal.get("address") or rec.get("address", "")
        suburb = gal.get("suburb") or rec.get("suburb", "")

        records.append({
            "id": key,
            "title": rec.get("title", ""),
            "artist": rec.get("artist", ""),
            "venue": canonical_venue,
            "gallery_key": gallery_key or "",
            "address": address,
            "suburb": suburb,
            "start_date": rec.get("start_date", ""),
            "end_date": rec.get("end_date", ""),
            "opening_date": rec.get("opening_date", ""),
            "opening_time": rec.get("opening_time", ""),
            "website": rec.get("website", ""),
            "instagram": rec.get("instagram", ""),
            "description": rec.get("description", ""),
            "source": rec.get("source", ""),
            # The page or Instagram post the listing came from, so the site can
            # link to it ("Instagram post") rather than only the gallery's homepage.
            "source_url": rec.get("source_url", ""),
            "status": status,
        })

    # Sort: opening_date or start_date, soonest first
    def sort_key(r):
        d = r.get("opening_date") or r.get("start_date") or "9999-12-31"
        return d

    records.sort(key=sort_key)

    # Sydney's date, not UTC's: before 11am in Sydney UTC is still yesterday,
    # so shows were kept "on" a day past their end date.
    today_date = datetime.now(tz=SYDNEY).date()
    today = today_date.isoformat()

    # Auto-close entries with no end_date once NO_END_DATE_DAYS past their start.
    # Without an end_date they'd stay "on now" forever.
    # Also close entries whose end_date is in the past.
    for rec in records:
        if rec["status"] == "closed":
            continue
        # Past end_date = closed
        if rec.get("end_date") and rec["end_date"] < today:
            rec["status"] = "closed"
            continue
        # No end_date and more than NO_END_DATE_DAYS past start = closed
        if not rec.get("end_date"):
            start = (rec.get("start_date") or rec.get("opening_date")
                     or (rec.get("first_seen") or "")[:10])
            if not start:
                continue
            try:
                age = (today_date - datetime.fromisoformat(start).date()).days
                if age > NO_END_DATE_DAYS:
                    rec["status"] = "closed"
            except (ValueError, TypeError):
                pass

    # Split into current (active/upcoming) and full archive
    current = [r for r in records if r["status"] != "closed"]

    output_full = {
        "generated": datetime.now(tz=timezone.utc).isoformat(),
        "count": len(records),
        "exhibitions": records,
    }

    output_current = {
        "generated": datetime.now(tz=timezone.utc).isoformat(),
        "count": len(current),
        "exhibitions": current,
    }

    os.makedirs("docs", exist_ok=True)

    # Full archive (used when "Show closed" is ticked)
    with open("docs/data.json", "w") as f:
        json.dump(output_full, f, indent=2, default=str)

    # Current only (default load -- much smaller)
    with open("docs/data-current.json", "w") as f:
        json.dump(output_current, f, indent=2, default=str)

    print(f"[build] Wrote {len(records)} exhibitions to docs/data.json ({len(current)} current)")

    n = write_feed(records, today_date)
    print(f"[build] Wrote {n} opening nights to docs/openings.ics")


if __name__ == "__main__":
    build()
