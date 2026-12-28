/**
 * Presentation only: how far a resort's label stands from its point, in sheet units, so the
 * labels of the narrow valley don't lie on each other. Left of the point (a negative dx) the
 * label ends there, right of it the label starts there. An id that isn't here is still drawn.
 */
const LABEL_OFFSETS: Record<string, [dx: number, dy: number]> = {
  cortina: [-16, -16],
  norikura: [-16, 8],
  tsugaike: [-16, 10],
  iwatake: [16, 0],
  "happo-one": [-16, -4],
  hakuba47: [-16, 4],
  goryu: [16, 6],
  sanosaka: [16, 0],
  kashimayari: [-16, 0],
  jigatake: [16, 0],
};

const DEFAULT_OFFSET: [dx: number, dy: number] = [16, 0];

export const labelOffset = (resortId: string) =>
  Object.hasOwn(LABEL_OFFSETS, resortId)
    ? LABEL_OFFSETS[resortId]
    : DEFAULT_OFFSET;
