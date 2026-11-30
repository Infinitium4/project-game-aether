import test from "node:test";
import assert from "node:assert/strict";
import { validate } from "./validate-assets.mjs";

const island = {version:1, family:"islands", id:"ile-test", triangles:45000, materials:4, blender:"5", credits:"Original"};
test("island budget boundary", () => assert.equal(validate(island), true));
test("island over budget", () => assert.equal(validate({...island, triangles:45001}), false));
test("prop material budget", () => assert.equal(validate({...island, family:"props", triangles:2000, materials:3}), false));
test("invalid asset identifier", () => assert.equal(validate({...island, id:"../test"}), false));
