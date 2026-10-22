import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { boxFromCenter } from '../world/collision';
import { solidBoxes } from '../world/mapTypes';
import { MAP_LIST } from '../world/maps';
import { Vehicles } from './Vehicles';
import { createBody, crashDamage, SPECS, stepVehicle, type DriveInput, type VehicleKind } from './vehiclePhysics';

const DT = 1 / 60;
const GO: DriveInput = { throttle: 1, steer: 0, handbrake: false };

function drive(kind: VehicleKind, input: DriveInput, seconds: number, blockers = [] as ReturnType<typeof boxFromCenter>[]) {
  const spec = SPECS[kind];
  const b = createBody(0, 0, 0);
  let impact = 0;
  for (let i = 0; i < seconds / DT; i++) impact = Math.max(impact, stepVehicle(b, spec, input, DT, blockers));
  return { b, impact };
}

describe('physique des véhicules', () => {
  it('accélère vers la vitesse max, avec un ordre moto < ... < course', () => {
    const speeds = (['suv', 'moto', 'racer'] as const).map((k) => drive(k, GO, 20).b.speed);
    for (const k of ['suv', 'moto', 'racer'] as const) expect(drive(k, GO, 20).b.speed).toBeLessThanOrEqual(SPECS[k].maxSpeed);
    expect(speeds[0]!).toBeGreaterThan(SPECS.suv.maxSpeed * 0.8);
    expect(speeds[0]!).toBeLessThan(speeds[1]!);
    expect(speeds[1]!).toBeLessThan(speeds[2]!);
  });

  it('avance vers -Z au cap 0 et tourne à gauche avec un cap positif', () => {
    const { b } = drive('racer', GO, 2);
    expect(b.z).toBeLessThan(-5);
    expect(Math.abs(b.x)).toBeLessThan(0.01);
  });

  it('la direction à droite fait dériver le véhicule vers +X', () => {
    const { b } = drive('suv', { ...GO, steer: 1 }, 3);
    expect(b.x).toBeGreaterThan(1);
  });

  it('ne tourne pas à l\'arrêt', () => {
    const { b } = drive('suv', { throttle: 0, steer: 1, handbrake: false }, 2);
    expect(b.heading).toBeCloseTo(0);
  });

  it('freine et s\'arrête sans accélérateur', () => {
    const spec = SPECS.racer;
    const b = createBody(0, 0, 0);
    for (let i = 0; i < 240; i++) stepVehicle(b, spec, GO, DT, []);
    for (let i = 0; i < 600; i++) stepVehicle(b, spec, { throttle: -1, steer: 0, handbrake: false }, DT, []);
    expect(b.speed).toBeLessThanOrEqual(0.1);
  });

  it('se heurte à un mur : position bornée et impact mesuré', () => {
    const wall = boxFromCenter(0, 1.5, -30, 20, 3, 1);
    const { b, impact } = drive('racer', GO, 6, [wall]);
    expect(b.z).toBeGreaterThan(-30 + 0.5 + SPECS.racer.length / 2 - 0.2);
    expect(impact).toBeGreaterThan(15);
    expect(crashDamage(SPECS.racer, impact)).toBeGreaterThan(SPECS.racer.maxHp * 0.5);
  });

  it('un sol bas ne bloque pas', () => {
    const floor = boxFromCenter(0, -0.5, -10, 40, 1, 40);
    expect(drive('moto', GO, 3, [floor].filter((f) => f.maxY > 0.55)).b.z).toBeLessThan(-10);
  });
});

describe('Vehicles', () => {
  const map = MAP_LIST[0]!;
  function make() {
    const onExplosion = vi.fn();
    const scene = new THREE.Scene();
    const vehicles = new Vehicles({
      scene, style: 'toon', map, boxes: solidBoxes(map),
      onExplosion, onRunOver: vi.fn(),
    });
    return { vehicles, onExplosion, scene };
  }

  it('place une moto, un SUV et une voiture de course', () => {
    const { vehicles } = make();
    expect(vehicles.list.map((v) => v.kind).sort()).toEqual(['moto', 'racer', 'suv']);
  });

  it('explose quand ses PV tombent à zéro, une seule fois', () => {
    const { vehicles, onExplosion } = make();
    const moto = vehicles.list.find((v) => v.kind === 'moto')!;
    expect(vehicles.damage(moto, moto.spec.maxHp - 1)).toBe(false);
    expect(moto.exploded).toBe(false);
    expect(vehicles.damage(moto, 5)).toBe(true);
    expect(moto.exploded).toBe(true);
    expect(onExplosion).toHaveBeenCalledTimes(1);
    expect(vehicles.damage(moto, 100)).toBe(false);
    expect(onExplosion).toHaveBeenCalledTimes(1);
  });

  it('les tirs de joueur (1 de dégât) finissent par détruire un véhicule', () => {
    const { vehicles } = make();
    const racer = vehicles.list.find((v) => v.kind === 'racer')!;
    const mesh = racer.view.hitMeshes[0]!;
    let shots = 0;
    while (!racer.exploded && shots < 200) {
      vehicles.hit(mesh, 1);
      shots++;
    }
    expect(racer.exploded).toBe(true);
    expect(shots).toBeGreaterThan(5);
    expect(shots).toBeLessThan(40);
  });

  it('une explosion entraîne les véhicules voisins', () => {
    const { vehicles } = make();
    const a = vehicles.list.find((v) => v.kind === 'racer');
    const b = vehicles.list.find((v) => v.kind === 'moto');
    b!.body.x = a!.body.x + 3;
    b!.body.z = a!.body.z;
    vehicles.damage(a!, 10_000);
    for (let i = 0; i < 120; i++) vehicles.update(DT);
    expect(b!.exploded).toBe(true);
  });

  it('l\'explosion fait des dégâts décroissants avec la distance', () => {
    expect(Vehicles.blastDamage(0, 9, 100)).toBe(100);
    expect(Vehicles.blastDamage(4.5, 9, 100)).toBeCloseTo(50);
    expect(Vehicles.blastDamage(9, 9, 100)).toBe(0);
  });

  it('un véhicule se monte et se quitte, la sortie est libre', () => {
    const { vehicles } = make();
    const v = vehicles.list[0]!;
    expect(vehicles.nearest(v.body.x, v.body.z, 3)).toBe(v);
    vehicles.enter(v);
    expect(vehicles.nearest(v.body.x, v.body.z, 3)).not.toBe(v);
    const out = vehicles.exit(v);
    expect(Math.hypot(out.x - v.body.x, out.z - v.body.z)).toBeGreaterThan(0.5);
  });
});
