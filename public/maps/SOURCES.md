# Where the maps come from

| What | Source | Terms |
| --- | --- | --- |
| Photograph of the Earth, city lights | NASA Blue Marble Next Generation and Black Marble 2016, through [GIBS](https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api) | Public domain |
| Heights and sea floor | [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (SRTM, GMTED2010, ETOPO1 and others) | [Attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) |
| Countries, borders, cities, lakes | [Natural Earth](https://www.naturalearthdata.com) 1:50m | Public domain |
| People per country, 2024 | [World Bank](https://data.worldbank.org/indicator/SP.POP.TOTL), with Natural Earth where it has no figure | CC BY 4.0 |
| Heights of the Moon | NASA [CGI Moon Kit](https://svs.gsfc.nasa.gov/4720) | Public domain |
| Heights of Mars | NASA MOLA, [PDS Geosciences Node](https://pds-geosciences.wustl.edu/missions/mgs/mola.html) | Public domain |
| Photographs of the other planets and the Moon | [Solar System Scope](https://www.solarsystemscope.com/textures/), changed in colour | CC BY 4.0 |

Borders are drawn as Natural Earth has them, which is who controls a place today. `tools/maps.py` makes the files here from the downloads.
