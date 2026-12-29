import { useI18n } from "@/lib/i18n";
import { parchmentWords } from "./strings";

/** The way back to the map, and who made what the sheet is drawn from. */
export function ParchmentFooter({
  href = "/",
  tiles = false,
  snow,
}: {
  href?: string;
  /** whether the sheet is drawn from the map's tiles too */
  tiles?: boolean;
  /** whose snow and weather it is */
  snow: string;
}) {
  const words = parchmentWords(useI18n().locale);
  return (
    <footer className="pm-footer">
      {/* a whole page load: the two pages share no state */}
      <a href={href} className="pm-link">
        {words.openMain}
      </a>
      <p data-unofficial className="m-0">
        {words.unofficial}
      </p>
      <p className="m-0">
        {snow} · Places and roads © OpenStreetMap contributors, Overture Maps
        Foundation, © Foursquare Labs, Inc.
      </p>
      <p data-ink-credits className="m-0">
        Runs and lifts: <a href="https://openskimap.org">OpenSkiMap.org</a> /
        OpenSkiData. Peaks, water, huts, trails and runs:{" "}
        <a href="https://www.openstreetmap.org/copyright">
          © OpenStreetMap contributors (ODbL)
        </a>
        {tiles && (
          <>
            , from <a href="https://openfreemap.org">OpenFreeMap</a>&apos;s
            tiles <a href="https://openmaptiles.org">© OpenMapTiles</a>
          </>
        )}
        . Slopes: produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and
        © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by
        the European Union and ESA; all rights reserved (
        <a href="https://github.com/r03922123/jp_ski_map/blob/main/DATA-LICENSES.md#terrain">
          licences
        </a>
        ).
      </p>
    </footer>
  );
}
