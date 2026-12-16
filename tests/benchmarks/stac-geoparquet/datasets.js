// Datasets for the stac-geoparquet benchmarks.
// Only single files; partitioned datasets are covered by separate scenarios later.
export default [
  {
    id: 'dep',
    url: 'https://dep-public-data.s3.us-west-2.amazonaws.com/dep_s2_agc/0-1-5/dep_s2_agc_0-1-5_items.parquet',
    notes: '475 KB, 1 row group, page index, antimeridian bboxes'
  },
  {
    id: 'naip',
    url: 'https://raw.githubusercontent.com/developmentseed/labs-375-stac-geoparquet-backend/refs/heads/main/data/naip.parquet',
    notes: '1.9 MB, 1 row group, page index, no stac-geoparquet metadata'
  },
  {
    id: 'hls-l30-2025-05',
    url: 'https://nasa-maap-data-store.s3.us-west-2.amazonaws.com/file-staging/nasa-map/hls-stac-geoparquet-archive/v2/HLSL30_2.0/year=2025/month=5/HLSL30_2.0-2025-5.parquet',
    notes: '40 MB, 2 row groups (150k rows), page index, no bbox covering'
  },
  {
    id: 'hashed-8-part0',
    url: 'https://data.source.coop/developmentseed/stac-geoparquet/cholmes-sentinel-2-l2a-hashed-8-files/part-000.parquet',
    notes: '20 MB, 1 row group (33k rows), no page index'
  },
  {
    id: 'layout-h-2024-01',
    url: 'https://data.source.coop/developmentseed/stac-geoparquet/sentinel-2-layout-benchmark-2023-2024-dd27913/H/year=2024/month=01/sentinel-2-l2a-2024-01.parquet',
    notes: '190 MB, 3 row groups (125k rows), temporally sorted row groups, no page index'
  },
  {
    id: 'layout-b-2024-q1',
    url: 'https://data.source.coop/developmentseed/stac-geoparquet/sentinel-2-layout-benchmark-2023-2024-dd27913/B/year=2024/quarter=Q1/sentinel-2-l2a-2024-Q1.parquet',
    notes: '592 MB, 9 row groups (125k rows), spatially clustered row groups, no page index'
  },
  {
    id: 'slim-landsat',
    url: 'https://data.source.coop/cholmes/stac-geoparquet-public/slim/landsat-stac.parquet',
    notes: '1.3 GB, 69 row groups (123k rows), bbox as list, no assets, no geo metadata'
  }
];
