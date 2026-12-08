"""Place a gallery on the map, accurately or not at all.

Tried in order:
1. NSW Spatial Services address points (the state's official address
   register, CC BY 4.0, free, no key). Exact to the property.
2. OpenStreetMap (Nominatim) by gallery name, accepted only when the match
   is tagged as a gallery, museum, arts centre or library, inside Greater
   Sydney, and its name resembles ours.

Nothing else is accepted. An address search on OpenStreetMap answers an
address it cannot place exactly with the middle of the street, which on
Pacific Highway can be kilometres from the gallery: no pin is better than a
wrong pin.
"""
from __future__ import annotations

import difflib
import math
import re
import time

import requests

NSW_URL = ("https://portal.spatial.nsw.gov.au/server/rest/services/"
           "NSW_Geocoded_Addressing_Theme/FeatureServer/1/query")
NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
USER_AGENT = "art-openings-syd/1.0 (github.com/SurlyKM/art-openings-syd)"
SYDNEY_VIEWBOX = "150.5,-33.4,151.4,-34.2"   # lon/lat corners of Greater Sydney

ART_PLACE_TYPES = {"gallery", "art_gallery", "museum", "arts_centre", "library",
                   "exhibition_centre"}

STREET_TYPES = {
    "st": "STREET", "street": "STREET", "rd": "ROAD", "road": "ROAD",
    "ave": "AVENUE", "av": "AVENUE", "avenue": "AVENUE", "pl": "PLACE", "place": "PLACE",
    "ln": "LANE", "la": "LANE", "lane": "LANE", "hwy": "HIGHWAY", "highway": "HIGHWAY",
    "pde": "PARADE", "parade": "PARADE", "cres": "CRESCENT", "crescent": "CRESCENT",
    "dr": "DRIVE", "drive": "DRIVE", "tce": "TERRACE", "terrace": "TERRACE",
    "cct": "CIRCUIT", "circuit": "CIRCUIT", "sq": "SQUARE", "square": "SQUARE",
    "bvd": "BOULEVARD", "blvd": "BOULEVARD", "boulevard": "BOULEVARD", "way": "WAY",
    "cl": "CLOSE", "close": "CLOSE", "wharf": "WHARF", "row": "ROW", "walk": "WALK",
    "plaza": "PLAZA", "esp": "ESPLANADE", "esplanade": "ESPLANADE",
}
_UNIT = re.compile(r"^\s*(?:(?:shop|suite|unit|level|lvl|ground floor|upper level|lower ground|"
                   r"lower level|first floor|floor|building|gate)\s*[\w-]*\s*,?\s*)+", re.I)
# "12/85 McLachlan Ave", "5/4 Jabez St", "177-185 William St", "243a Liverpool St"
_STREET = re.compile(r"^(?:[A-Z]?\d+[A-Z]?\s*/\s*)?(\d+)([A-Z]?)(?:\s*-\s*\d+[A-Z]?)?\s+(.+)$", re.I)


class GeocodeBlocked(Exception):
    """Nominatim or the NSW register stopped answering; stop geocoding for this run."""


def parse_address(address: str):
    """'Level 1, 48 Alfred St South' -> (48, '', 'ALFRED STREET SOUTH'). None if no number."""
    a = address.split(",")
    for part in a:
        part = _UNIT.sub("", part).strip().lstrip("/ ")   # "Shop 4/450 Elizabeth St"
        m = _STREET.match(part)
        if not m:
            continue
        words = m.group(3).split()
        out = []
        for i, w in enumerate(words):
            key = w.lower().rstrip(".")
            # only the street-type word expands ("St" in "St Johns Rd" is Saint)
            if i > 0 and key in STREET_TYPES and not out[-1] in STREET_TYPES.values():
                out.append(STREET_TYPES[key])
            else:
                out.append(w.upper().rstrip("."))
        return int(m.group(1)), m.group(2).upper(), " ".join(out)
    return None


def _nsw(where: str):
    r = requests.get(NSW_URL, params={
        "where": where, "outFields": "address,housenumber", "outSR": 4326,
        "f": "json", "resultRecordCount": 2000}, timeout=120)
    r.raise_for_status()
    return r.json().get("features", [])


def _covers(housenumber: str, n: int, suffix: str) -> bool:
    # "2/113A" is unit 2 of 113A: the building number is what we match on
    hn = (housenumber or "").upper().replace(" ", "").split("/")[-1]
    m = re.match(r"^(\d+)([A-Z]?)(?:-(\d+)[A-Z]?)?$", hn)
    if not m:
        return False
    lo, sfx, hi = int(m.group(1)), m.group(2), m.group(3)
    if hi:
        return lo <= n <= int(hi)
    return lo == n and (sfx == suffix or not suffix)


def _range_rank(housenumber: str, n: int):
    nums = [int(x) for x in re.findall(r"\d+", (housenumber or "").split("/")[-1])]
    if not nums:
        return (2, 0)
    lo, hi = nums[0], nums[-1]
    return (0 if lo % 2 == n % 2 else 1, hi - lo)


def nsw_lookup(address: str, suburb: str):
    """Official NSW address point for a street address, or None."""
    parsed = parse_address(address or "")
    if not parsed or not suburb:
        return None
    n, suffix, street = parsed
    sub = suburb.upper().replace("'", "''")
    st = street.replace("'", "''")
    try:
        feats = _nsw(f"address = '{n}{suffix} {st} {sub}'")
        if not feats:
            # ranges ("89-97 CAMPBELL STREET") and lettered numbers
            feats = [f for f in _nsw(f"address LIKE '%{st} {sub}'")
                     if _covers(f["attributes"].get("housenumber"), n, suffix)]
            # Same side of the street first ("84-90" covers 87 on paper, but
            # 87 is across the road), then the narrowest range.
            feats.sort(key=lambda f: _range_rank(f["attributes"].get("housenumber"), n))
    except Exception as e:
        # An outage is not "no such address": stop rather than unpin galleries.
        raise GeocodeBlocked(f"NSW register lookup failed for '{address}, {suburb}': {e}") from e
    if not feats:
        return None
    g = feats[0]["geometry"]
    return g["y"], g["x"]


def _nominatim(params):
    resp = requests.get(NOMINATIM_URL, params={**params, "format": "json", "limit": 3,
                                               "addressdetails": 1, "countrycodes": "au"},
                        headers={"User-Agent": USER_AGENT}, timeout=15)
    time.sleep(1.1)   # usage policy: one request a second, failures included
    if resp.status_code in (403, 429) or "json" not in resp.headers.get("Content-Type", ""):
        raise GeocodeBlocked(f"HTTP {resp.status_code} {resp.headers.get('Content-Type', '')}")
    resp.raise_for_status()
    return resp.json()


def _norm(s: str) -> str:
    s = (s or "").lower().replace("&", "and").replace("new south wales", "nsw")
    s = re.sub(r"[^a-z0-9 ]", "", s)
    return " ".join(re.sub(r"\b(the|gallery|galleries|art|space)\b", " ", s).split())


def _similar(a: str, b: str) -> bool:
    a2, b2 = _norm(a), _norm(b)
    return difflib.SequenceMatcher(None, a2, b2).ratio() >= 0.75 or \
        (min(len(a2), len(b2)) > 6 and (a2 in b2 or b2 in a2))


def osm_by_name(name: str, suburb: str):
    """An OpenStreetMap place with this name tagged as an art venue, or None."""
    for q in dict.fromkeys(x for x in (f"{name}, {suburb}" if suburb else "", name) if x):
        for r in _nominatim({"q": q, "viewbox": SYDNEY_VIEWBOX, "bounded": 1}):
            if r.get("type") in ART_PLACE_TYPES and _similar(r.get("name") or "", name):
                return float(r["lat"]), float(r["lon"])
    return None


def osm_named_place(place: str, name: str):
    """A named building the seed says the gallery is in, e.g. 'National Trust Centre'."""
    for r in _nominatim({"q": place, "viewbox": SYDNEY_VIEWBOX, "bounded": 1}):
        if _similar(r.get("name") or "", place):
            return float(r["lat"]), float(r["lon"])
    return None


def _metres(lat1, lng1, lat2, lng2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    h = (math.sin((p2 - p1) / 2) ** 2 +
         math.cos(p1) * math.cos(p2) * math.sin(math.radians(lng2 - lng1) / 2) ** 2)
    return 2 * 6371000 * math.asin(math.sqrt(h))


# A register match found under a neighbouring suburb must still be this close
# to the suburb the gallery gives, or it is some other street of the same name.
NEIGHBOUR_LIMIT_M = 1500


def suburb_centre(suburb: str):
    """Where OpenStreetMap puts a Sydney suburb, or None."""
    for r in _nominatim({"q": f"{suburb}, NSW", "viewbox": SYDNEY_VIEWBOX, "bounded": 1}):
        if r.get("class") in ("place", "boundary"):
            return float(r["lat"]), float(r["lon"])
    return None


def street_suburbs(address: str, suburb: str):
    """Suburbs the register may file this street under.

    Galleries use their postal suburb ("Rushcutters Bay"); the register uses
    the official one (73-75 McLachlan Avenue is in Darlinghurst). OpenStreetMap
    knows which suburb a street actually runs through.
    """
    parsed = parse_address(address or "")
    if not parsed or not suburb:
        return []
    street = parsed[2]
    out = []
    for r in _nominatim({"q": f"{street.title()}, {suburb}, NSW",
                         "viewbox": SYDNEY_VIEWBOX, "bounded": 1}):
        if r.get("class") != "highway":
            continue
        a = r.get("address") or {}
        for k in ("suburb", "city_district", "neighbourhood", "town", "village"):
            v = a.get(k)
            if v and v.lower() != suburb.lower() and v not in out:
                out.append(v)
    return out


def locate(gallery: dict):
    """(lat, lng, method) for a gallery, or (None, None, '') if it cannot be placed exactly.

    Raises GeocodeBlocked when Nominatim refuses requests.
    """
    address, suburb, name = gallery.get("address", ""), gallery.get("suburb", ""), gallery.get("name", "")
    hit = nsw_lookup(address, suburb)
    if not hit and suburb and parse_address(address or ""):
        others = street_suburbs(address, suburb)
        centre = suburb_centre(suburb) if others else None
        for other in others if centre else []:
            near = nsw_lookup(address, other)
            if near and _metres(centre[0], centre[1], near[0], near[1]) <= NEIGHBOUR_LIMIT_M:
                hit = near
                break
    if hit:
        return hit[0], hit[1], "nsw-address"
    hit = osm_named_place(gallery["osm_place"], name) if gallery.get("osm_place") else None
    if hit:
        return hit[0], hit[1], "osm-place"
    hit = osm_by_name(name, suburb) if name else None
    if hit:
        return hit[0], hit[1], "osm-place"
    return None, None, ""
