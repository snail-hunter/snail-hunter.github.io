# Cataract Corner

A whitewater dashboard for Oregon, Washington and California: flows, rain and weather for 259 runs. Data comes from USGS, NOAA, the Northwest and California-Nevada River Forecast Centers and the National Weather Service. Freezing levels are from NOAA's GFS model, through [Open-Meteo](https://open-meteo.com) (CC BY 4.0).

This folder is generated. Flow ranges are guidance, not advice: check access, wood and hazards yourself before you go.

`.github/workflows/pages.yml` fetches new readings about once an hour and publishes the `public` folder with GitHub Pages. GitHub pauses scheduled jobs in a public project after 60 days without a change; press "Enable workflow" on the Actions tab to restart it.

## Accounts

Signing in is optional. Without it, a dashboard stays in the visitor's own browser. With it, the settings are stored in Firebase, one document per person, and `firestore.rules` lets only that person read or change it.
