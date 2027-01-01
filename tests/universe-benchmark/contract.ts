/**
 * Shared contract for the Memory Universe comparison. Every arm receives the
 * same topology and camera path, and returns the same geometry description.
 * All benchmark content is synthetic.
 */

/** What exists: notes, their groups and their persisted links. No positions. */
export interface Topology {
  count: number;
  seed: number;
  clusterNames: string[];
  /** Semantic cluster per note (index into clusterNames). */
  cluster: Uint8Array;
  /** Finer neighbourhood per note, unique across clusters. */
  community: Uint32Array;
  /** World-space radius per note, from noteRadius(). */
  radius: Float32Array;
  /** Note index pairs: [a0, b0, a1, b1, ...]. Undirected, unique, a < b. */
  edges: Uint32Array;
  /** 1 when the link is only suggested, 0 when accepted. */
  suggested: Uint8Array;
}

/** Where things are. Arm A computes this at runtime; Arm B loads it. */
export interface Placement3D {
  /** xyz per note. The whole universe fits a radius of about 30 units. */
  position: Float32Array;
  /** Quadratic Bezier control point (xyz) per link. Absent means straight. */
  control?: Float32Array;
  /** Coherent idle drift direction (xyz) per note, at most 0.15 units long. */
  drift?: Float32Array;
}

export type ArmId = "incumbent" | "three" | "houdini";
export const SCALES = [1_000, 10_000, 100_000] as const;
export const DATASET_SEED = 20261231;

/** Seconds -> pose. Every arm flies the same path, scaled to its extent. */
export interface CameraSample {
  /** Unit direction from target to camera. */
  direction: [number, number, number];
  /** Distance from target in multiples of the universe radius. */
  distance: number;
  /** Target offset in multiples of the universe radius. */
  target: [number, number, number];
}

/*
 * MUV1 container (little endian):
 *   bytes 0..3   "MUV1"
 *   bytes 4..7   uint32 length of the UTF-8 JSON header
 *   JSON header  { meta: object, sections: Section[] }, space padded so that
 *                the payload starts on a 4-byte boundary
 *   payload      each section at payloadStart + offset, offset 4-byte aligned
 * Houdini reads a topology file in this format and writes a placement file.
 */
const types = {
  u8: Uint8Array,
  u16: Uint16Array,
  u32: Uint32Array,
  f32: Float32Array,
} as const;
export type SectionType = keyof typeof types;
export type SectionArray = InstanceType<(typeof types)[SectionType]>;
interface Section {
  name: string;
  type: SectionType;
  offset: number;
  length: number;
}

export function encodeMuv(
  meta: Record<string, unknown>,
  arrays: Record<string, SectionArray>,
): Uint8Array<ArrayBuffer> {
  let offset = 0;
  const sections = Object.entries(arrays).map(([name, data]) => {
    const type = (Object.keys(types) as SectionType[]).find(
      (key) => data instanceof types[key],
    )!;
    const section = { name, type, offset, length: data.length };
    offset += Math.ceil(data.byteLength / 4) * 4;
    return section;
  });
  let header = JSON.stringify({ meta, sections });
  const bytes = new TextEncoder().encode(header).length;
  header += " ".repeat((4 - (bytes % 4)) % 4);
  const head = new TextEncoder().encode(header);
  const out = new Uint8Array(8 + head.length + offset);
  out.set(new TextEncoder().encode("MUV1"));
  new DataView(out.buffer).setUint32(4, head.length, true);
  out.set(head, 8);
  for (const section of sections) {
    const data = arrays[section.name];
    out.set(
      new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
      8 + head.length + section.offset,
    );
  }
  return out;
}

export function decodeMuv(buffer: ArrayBuffer): {
  meta: Record<string, unknown>;
  arrays: Record<string, SectionArray>;
} {
  if (new TextDecoder().decode(new Uint8Array(buffer, 0, 4)) !== "MUV1")
    throw new Error("Not a MUV1 file");
  const size = new DataView(buffer).getUint32(4, true);
  const { meta, sections } = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buffer, 8, size)),
  ) as { meta: Record<string, unknown>; sections: Section[] };
  return {
    meta,
    arrays: Object.fromEntries(
      sections.map((s) => [
        s.name,
        new types[s.type](buffer, 8 + size + s.offset, s.length),
      ]),
    ),
  };
}
