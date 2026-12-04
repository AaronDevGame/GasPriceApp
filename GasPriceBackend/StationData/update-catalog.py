"""Package the Expo map's OpenStreetMap-derived station catalog for backend validation."""
import gzip
import json
from pathlib import Path

folder = Path(__file__).resolve().parent
source = folder.parents[1] / "GasPriceClient/src/map/data/fuel-stations.json"
stations = json.loads(source.read_text())
catalog = {station["id"]: station["name"] for station in stations}
if not catalog or len(catalog) != len(stations):
    raise ValueError("The station catalog must contain unique IDs")
payload = json.dumps(catalog, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
(folder / "stations.json.gz").write_bytes(gzip.compress(payload.encode(), mtime=0))
