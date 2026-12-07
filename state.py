"""State management for art-openings-syd pipeline."""

import json
import os
from datetime import datetime, timezone

STATE_FILE = "seen.json"


def load_state():
    """Load state from seen.json, return dict."""
    if os.path.exists(STATE_FILE):
        with open(STATE_FILE, "r") as f:
            state = json.load(f)
        # Ensure __meta__ always exists (may be missing from older state files)
        state.setdefault("__meta__", {})
        state.setdefault("__dedup_index__", {})
        return state
    return {"__dedup_index__": {}, "__meta__": {"last_run": None}}


def save_state(state):
    """Save state to seen.json."""
    state["__meta__"]["last_run"] = datetime.now(tz=timezone.utc).isoformat()
    with open(STATE_FILE, "w") as f:
        json.dump(state, f, indent=2, default=str)


def get_record(state, record_id):
    """Get a record by ID."""
    return state.get(record_id)


def set_record(state, record_id, record):
    """Set a record, updating dedup index."""
    from dedup import canonical_key

    state[record_id] = record
    ckey = canonical_key(record.get("title", ""), record.get("venue", ""))
    if ckey:
        state["__dedup_index__"][ckey] = record_id


# An exhibition with no end date closes this many days after it starts (or,
# with no dates at all, after it was first seen). Without an end date there is
# no way to know it is still on, and a week-old "on now" listing that has
# finished is worse than a short one that is missing.
NO_END_DATE_DAYS = 7


def _day(value):
    try:
        return datetime.fromisoformat(str(value)[:10]).date()
    except (TypeError, ValueError):
        return None


def sweep_closed(state):
    """Close active records whose end date has passed, or that have no end
    date and are more than NO_END_DATE_DAYS past their start."""
    today = datetime.now(tz=timezone.utc).date()
    count = 0
    for key, rec in state.items():
        if key.startswith("__"):
            continue
        if rec.get("status") != "active":
            continue
        end = _day(rec.get("end_date"))
        if end:
            if end < today:
                rec["status"] = "closed"
                count += 1
            continue
        start = (_day(rec.get("start_date")) or _day(rec.get("opening_date"))
                 or _day(rec.get("first_seen")))
        if start and (today - start).days > NO_END_DATE_DAYS:
            rec["status"] = "closed"
            count += 1
    return count
