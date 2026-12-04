# Station price reports

The station detail card submits individual OpenStreetMap-derived station IDs such as `traffic/25653776`. When refreshing the Expo map dataset, run `python3 GasPriceBackend/StationData/update-catalog.py` from the repository root and include the regenerated backend catalog. The catalog is derived from Geofabrik's Philippines dataset, © OpenStreetMap contributors under ODbL 1.0.

## Submit and review

- Guests use `POST /fuel-prices/reports/ocr` with one multipart file field named `image`, then submit the edited draft to `POST /fuel-prices/reports`. Native guest authentication uses a bearer token and app instance ID. The browser uses the existing session cookies and CSRF token.
- In Postman, send `Authorization: Bearer <ADMIN_API_KEY>` directly to the backend's HTTPS origin for admin operations. Use `POST /admin/fuel-prices/reports/ocr` to attach a photo or skip it for manual entry. Submit the report to `POST /admin/fuel-prices/reports` to publish it immediately after validation.
- For community moderation, list pending reports with `GET /admin/fuel-prices/reports?status=pending_review`. The queue returns the reporter's player ID and an authenticated `evidencePath` for reports with photos. Filter by `stationId` and use `status=approved` to view approved reports for the same station. Send `{"status":"approved"}` or `{"status":"rejected"}` to `PATCH /admin/fuel-prices/reports/{reportId}`.
- `GET /fuel-prices/reports/current?stationId=traffic%2F25653776` returns the latest approved observation per grade. Repeat `stationId` to look up multiple branches in one request. Published results expose the source and observation time.

Example submit body for either endpoint:

```json
{
  "stationId": "traffic/25653776",
  "observedAt": "2026-12-04T08:15:00+08:00",
  "prices": [{ "fuelGrade": "gasoline_91", "pricePerLiter": 58.90 }]
}
```

Use `evidenceId` from the OCR response for photos. Optional `submissionId` accepts a client-generated UUID. Reuse the same UUID and body after a timeout to retrieve the existing report. Photo drafts can be attached for 24 hours and unlinked drafts are cleaned up after two days.

## OCR and evidence storage

The backend Docker image installs Tesseract with English data. For direct .NET execution, install Tesseract separately and put it on PATH or configure `STATION_PRICE_TESSERACT` with the executable path. JPEG, PNG, and WebP files up to 8 MB and 24 megapixels are accepted. Users can fill in any grades the OCR could not match with a price.

PostgreSQL stores report and evidence metadata. For local development, photos are stored in a private directory under the backend output or the configured `STATION_PRICE_PHOTO_DIRECTORY`. Use a persistent private directory for a single-instance deployment, or configure private object storage using `STATION_PRICE_PHOTO_BUCKET`, `STATION_PRICE_PHOTO_S3_REGION`, and standard AWS SDK credentials. S3-compatible hosts can also specify `STATION_PRICE_PHOTO_S3_ENDPOINT` as an HTTPS origin. Set the region to the value expected by the provider. The API serves photo evidence only through an authenticated admin endpoint.
