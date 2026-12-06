// A tiny reader for the JSON chunk of a binary glTF (.glb) file, so tests can check a model
// without loading three.js or decoding any geometry.
import { readFileSync } from 'node:fs';

export interface GltfNode {
  name?: string;
  children?: number[];
  mesh?: number;
  skin?: number;
  translation?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
}
export interface GltfPrimitive {
  attributes: Record<string, number>;
  indices?: number;
  material?: number;
  mode?: number;
}
export interface GltfAnimation {
  name?: string;
  channels: { sampler: number; target: { node?: number; path: string } }[];
  /** `input` is the accessor of key times (seconds), `output` the accessor of values */
  samplers: { input: number; output: number; interpolation?: string }[];
}
export interface GltfJson {
  nodes?: GltfNode[];
  meshes?: { name?: string; primitives: GltfPrimitive[] }[];
  materials?: { name?: string }[];
  accessors?: { count: number; min?: number[]; max?: number[] }[];
  skins?: { joints: number[] }[];
  images?: { mimeType?: string; uri?: string }[];
  animations?: GltfAnimation[];
  extensionsUsed?: string[];
  extensionsRequired?: string[];
}

const GLB_MAGIC = 0x46546c67; // "glTF"
const JSON_CHUNK = 0x4e4f534a; // "JSON"

export function readGlbJson(path: string): GltfJson {
  const buf = readFileSync(path);
  if (buf.length < 20 || buf.readUInt32LE(0) !== GLB_MAGIC) throw new Error(`${path} is not a GLB file`);
  if (buf.readUInt32LE(4) !== 2) throw new Error(`${path}: not glTF version 2`);
  if (buf.readUInt32LE(8) !== buf.length) throw new Error(`${path}: the header says ${buf.readUInt32LE(8)} bytes, the file has ${buf.length} (cut short?)`);
  const length = buf.readUInt32LE(12);
  if (buf.readUInt32LE(16) !== JSON_CHUNK) throw new Error(`${path}: first chunk is not JSON`);
  if (20 + length > buf.length) throw new Error(`${path}: the JSON chunk runs past the end of the file`);
  return JSON.parse(buf.subarray(20, 20 + length).toString('utf8')) as GltfJson;
}

/** Triangles across every mesh primitive (triangle lists only, which is what Blender exports). */
export function triangleCount(json: GltfJson): number {
  let n = 0;
  for (const mesh of json.meshes ?? []) {
    for (const p of mesh.primitives) {
      if (p.mode !== undefined && p.mode !== 4) continue;
      const acc = p.indices !== undefined ? p.indices : p.attributes.POSITION;
      n += Math.floor((json.accessors?.[acc]?.count ?? 0) / 3);
    }
  }
  return n;
}

/** A clip's length in seconds: the latest key time across its tracks (accessors of key times carry their max). */
export function clipDuration(json: GltfJson, clip: GltfAnimation): number {
  return Math.max(0, ...clip.samplers.map((s) => json.accessors?.[s.input]?.max?.[0] ?? 0));
}
