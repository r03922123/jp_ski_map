import { Layer, Source } from "react-map-gl/maplibre";
import { type Block, boundsOf, reliefUrl } from "@/lib/block";

/**
 * The shaded slopes of the resorts in view on the flat map, as Hakuba's has them
 * (SPEC-japan-resorts "On the flat map"): each one's block, its edge fading into the street map.
 */
export function JapanRelief({
  blocks,
  opacity,
}: {
  blocks: Block[];
  opacity: number;
}) {
  return blocks.map((block) => {
    const [west, south, east, north] = boundsOf(block);
    return (
      <Source
        key={block.id}
        id={`relief-${block.id}`}
        type="image"
        url={reliefUrl(block)}
        coordinates={[
          [west, north],
          [east, north],
          [east, south],
          [west, south],
        ]}
      >
        <Layer
          id={`relief-${block.id}`}
          type="raster"
          beforeId="shade-far"
          paint={{ "raster-opacity": opacity }}
        />
      </Source>
    );
  });
}
