import { describe, expect, it } from 'vitest';
import { findGroundSpots } from '../../loot/chestSpots';
import { solidBoxes } from '../mapTypes';
import { getMap } from '.';
import { NET_MAP_IDS, netMapId } from './serverMaps';

// pas de @types/node dans le projet : le module est chargé dynamiquement, avec le strict nécessaire en type
interface Fs {
  mkdirSync(dir: URL, opts: { recursive: boolean }): void;
  readFileSync(file: URL, enc: 'utf-8'): string;
  writeFileSync(file: URL, data: string): void;
}
const nodeFs = 'node:fs';
const fs = (await import(/* @vite-ignore */ nodeFs)) as Fs;
const exporting = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.EXPORT_MAPS;
const DIR = new URL('../../../../../backend/maps/', import.meta.url);
const r2 = (v: number): number => Math.round(v * 100) / 100;

/** Géométrie envoyée au serveur : boîtes pleines [minX, maxX, minY, maxY, minZ, maxZ] et points d'apparition. */
function serverMap(id: (typeof NET_MAP_IDS)[number]): string {
  const map = getMap(id);
  const boxes = solidBoxes(map);
  const spawns = findGroundSpots(map, boxes, 24);
  return JSON.stringify({
    id,
    half_x: map.halfX,
    half_z: map.halfZ,
    boxes: boxes.map((b) => [b.minX, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ].map(r2)),
    spawns: spawns.map((s) => [r2(s.x), r2(s.y), r2(s.z)]),
  });
}

describe('cartes du serveur', () => {
  it.each(NET_MAP_IDS)('%s : fichier backend/maps à jour (EXPORT_MAPS=1 pour le régénérer)', (id) => {
    const file = new URL(`${id}.json`, DIR);
    const json = serverMap(id);
    if (exporting) {
      fs.mkdirSync(DIR, { recursive: true });
      fs.writeFileSync(file, json + '\n');
    }
    expect(fs.readFileSync(file, 'utf-8').trim()).toBe(json);
    expect((JSON.parse(json) as { spawns: unknown[] }).spawns.length).toBeGreaterThan(0);
  });

  it('tirage de la carte : même identifiant, même carte', () => {
    expect(netMapId('00000000-0000-4000-8000-000000000000')).toBe(NET_MAP_IDS[0]);
    expect(netMapId('00000003-0000-4000-8000-000000000000')).toBe(NET_MAP_IDS[3]);
    expect(netMapId('00000007-0000-4000-8000-000000000000')).toBe(NET_MAP_IDS[3]);
  });
});
