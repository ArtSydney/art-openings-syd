# Art Openings Sydney

Every exhibition and opening happening in Sydney, updated daily.


## Features

- List view with search, suburb filter, opening filter
- Calendar view (month grid + mobile agenda)
- ICS download per exhibition + bulk ZIP export
- Google Calendar deep-link
- Discord notifications: new exhibitions, opening-soon, closing-soon alerts
- Automatic status management (active/closed sweep)
- Deduplication across all sources
- A gallery is pinned on the map only when its location is confirmed (official NSW address point, or an OpenStreetMap art venue with the gallery's name); otherwise it is left off the map. Listings show the suburb; Directions opens Google Maps

## Data sources and credits

Gallery locations come from the [NSW Spatial Services](https://www.spatial.nsw.gov.au/)
address register (NSW Geocoded Addressing Theme), © State of New South Wales
(Spatial Services, a business unit of the Department of Customer Service NSW),
licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
Where the register has no matching address, the location of a named gallery or
building comes from [OpenStreetMap](https://www.openstreetmap.org/copyright)
(© OpenStreetMap contributors, ODbL) via Nominatim. Map tiles are © OpenStreetMap
contributors. See `geocode.py`. No Google service is used to place pins.
