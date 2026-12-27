# Where the maps come from

| What | Source | Terms |
| --- | --- | --- |
| Photograph of the Earth, city lights | NASA Blue Marble Next Generation and Black Marble 2016, through [GIBS](https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api) | Public domain |
| Heights and sea floor | [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (SRTM, GMTED2010, ETOPO1 and others) | [Attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) |
| Countries, borders, provinces, lakes | [Natural Earth](https://www.naturalearthdata.com) 1:50m | Public domain |
| 6,486 cities and towns, with the people of their whole area | Natural Earth 1:10m | Public domain |
| People per country, 2024 | [World Bank](https://data.worldbank.org/indicator/SP.POP.TOTL), with Natural Earth where it has no figure | CC BY 4.0 |
| Births, deaths, age, income and doctors per country | [World Bank](https://data.worldbank.org), latest year there is | CC BY 4.0 |
| Heights of the Moon | NASA [CGI Moon Kit](https://svs.gsfc.nasa.gov/4720) | Public domain |
| Heights of Mars | NASA MOLA, [PDS Geosciences Node](https://pds-geosciences.wustl.edu/missions/mgs/mola.html) | Public domain |
| Photographs of the other planets and the Moon | [Solar System Scope](https://www.solarsystemscope.com/textures/), changed in colour | CC BY 4.0 |

Borders are drawn as Natural Earth has them, which is who controls a place today. `tools/maps.py` and `tools/people.py` make the files here from the downloads.

## Fetched while you play

When you go down into a city, the browser asks these services for that place. Without a connection the game draws a made-up city instead.

| What | Source | Terms |
| --- | --- | --- |
| Streets, houses, water, names of places | [OpenStreetMap](https://www.openstreetmap.org/copyright), as tiles from [OpenFreeMap](https://openfreemap.org) in the [OpenMapTiles](https://www.openmaptiles.org/) schema | ODbL |
| Pictures from space | [Sentinel-2 cloudless](https://s2maps.eu) 2016 by [EOX IT Services GmbH](https://eox.at), contains modified Copernicus Sentinel data 2016 and 2017 | CC BY 4.0 |
| Heights | [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) | see above |
