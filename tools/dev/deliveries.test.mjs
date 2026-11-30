import test from "node:test";
import assert from "node:assert/strict";
import { inspectGlb } from "./check-deliveries.mjs";

function triangle() {
  const model = {
    asset:{version:"2.0"}, scene:0, scenes:[{nodes:[0]}], nodes:[{mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0},material:0}]}], materials:[{}],
    accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3",min:[0,0,0],max:[1,1,0]}],
    bufferViews:[{buffer:0,byteLength:36}], buffers:[{byteLength:36}],
  };
  const json = Buffer.from(JSON.stringify(model));
  const padded = Math.ceil(json.length / 4) * 4;
  const binary = Buffer.from(new Float32Array([0,0,0,1,0,0,0,1,0]).buffer);
  const file = Buffer.alloc(28 + padded + binary.length, 0x20);
  [0x46546c67, 2, file.length, padded, 0x4e4f534a].forEach((v,i) => file.writeUInt32LE(v,4*i));
  json.copy(file,20);
  file.writeUInt32LE(binary.length,20+padded);
  file.writeUInt32LE(0x004e4942,24+padded);
  binary.copy(file,28+padded);
  return file;
}

test("mesure un triangle avec un matériau", () => inspectGlb(triangle(), {triangles:1, materials:1}));
test("détecte une déclaration de triangles erronée", () =>
  assert.rejects(inspectGlb(triangle(), {triangles:2, materials:1}), /manifeste/));
test("détecte un GLB tronqué", () =>
  assert.rejects(inspectGlb(triangle().subarray(0,100), {triangles:1, materials:1})));

test("character delivery requires an animated rig", () =>
  assert.rejects(inspectGlb(triangle(), {family:"characters",triangles:1,materials:1}), /idle et walk/));
