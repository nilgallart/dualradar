# Geographic boundary data

The map renderer uses Natural Earth **Admin 0 – Countries, 1:110m** boundaries.
The dataset bundled in this repository is version **5.1.1** (`VERSION.txt`).

- Source: https://www.naturalearthdata.com/downloads/110m-cultural-vectors/110m-admin-0-countries/
- Data status: Natural Earth describes its vector data as public domain.
- Boundary policy: Natural Earth represents de facto control by default; the map is an editorial visualization, not a legal or diplomatic statement about sovereignty.

The shapefile components are kept together under `data/ne_110m_admin_0_countries/`.
Do not remove the `.shp`, `.shx`, `.dbf`, `.prj`, or `.cpg` files independently.
The Docker image copies this dataset into `/app/data`, so a deployed request does not need to download boundary data at runtime.
