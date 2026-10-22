import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { AdaptiveResolution, pixelRatioLimit } from './AdaptiveResolution';
import { batchMeshes } from './batchMeshes';
import { GameLoop } from './GameLoop';
import { Viewmodel } from '../weapons/Viewmodel';

afterEach(() => vi.unstubAllGlobals());

describe('adaptive rendering budget', () => {
  it('bounds high DPI/4K render targets and offers explicit quality levels', () => {
    for (const [w,h,dpr] of [[1920,1080,2],[3840,2160,2],[7680,4320,3]]) {
      const ratio=pixelRatioLimit(w,h,dpr,'auto');
      expect(w*h*ratio*ratio).toBeLessThanOrEqual(2_400_001);
      expect(ratio).toBeLessThanOrEqual(dpr);
    }
    expect(pixelRatioLimit(1280,720,2,'quality')).toBe(2);
    expect(pixelRatioLimit(1280,720,2,'performance')).toBe(1);
    expect(pixelRatioLimit(1280,720,NaN,'auto')).toBe(1);
  });
  it('responds to sustained slow frames, ignores a stall, and recovers gradually', () => {
    const controller=new AdaptiveResolution('auto');
    const original=controller.resize(1920,1080,2);
    controller.sample(2);
    expect(controller.ratio).toBe(original);
    for(let i=0;i<120;i++)controller.sample(1/30);
    const lower=controller.ratio;
    expect(lower).toBeLessThan(original);
    for(let i=0;i<8*120;i++)controller.sample(1/120);
    expect(controller.ratio).toBeGreaterThan(lower);
    for(let i=0;i<120*30;i++)controller.sample(1/15);
    expect(controller.ratio).toBeGreaterThanOrEqual(.65);
    controller.resize(3840,2160,2);
    expect(controller.ratio).toBeLessThanOrEqual(pixelRatioLimit(3840,2160,2,'auto'));
  });
});

describe('rigid mesh batching', () => {
  it('retains nested transforms, outlines and separately animated parts', () => {
    const root=new THREE.Group(); root.position.set(3,2,1); root.rotation.y=.4;
    const material=new THREE.MeshBasicMaterial(), outline=new THREE.MeshBasicMaterial({side:THREE.BackSide});
    const parts: THREE.Mesh[]=[];
    for(let i=0;i<4;i++) {
      const mesh=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),material); mesh.position.set(i*.9,.3*i,-i);
      const hull=new THREE.Mesh(new THREE.BoxGeometry(1.1,1.1,1.1),outline); mesh.add(hull);root.add(mesh);parts.push(mesh);
    }
    const limb=new THREE.Group(); limb.position.x=-2; root.add(limb);
    const hand=new THREE.Mesh(new THREE.BoxGeometry(.2,.5,.2),material); limb.add(hand);
    const before=new THREE.Box3().setFromObject(root,true);
    const dispose=batchMeshes(root,new Set([limb]));
    expect(root.children.filter(o=>o instanceof THREE.Mesh).length).toBe(2);
    const after=new THREE.Box3().setFromObject(root,true);
    expect(after.min.distanceTo(before.min)).toBeLessThan(1e-6);
    expect(after.max.distanceTo(before.max)).toBeLessThan(1e-6);
    expect(hand.parent).toBe(limb);
    const original=hand.getWorldPosition(new THREE.Vector3());
    limb.rotation.z=1;
    hand.position.y=.5;
    expect(hand.getWorldPosition(new THREE.Vector3()).distanceTo(original)).toBeGreaterThan(.4);
    dispose();parts.forEach(p=>{p.geometry.dispose();(p.children[0] as THREE.Mesh|undefined)?.geometry.dispose();});
    hand.geometry.dispose();material.dispose();outline.dispose();
  });
  it('builds only weapons that are selected, keeps their reload rig, and reuses them', () => {
    const camera=new THREE.PerspectiveCamera(), view=new Viewmodel(camera,'toon','ak');
    expect(camera.children.length).toBe(1);
    view.select('shotgun'); expect(camera.children.length).toBe(2);
    view.update(.2,true,2);view.update(.2,true,2);
    expect(view.muzzleWorld(new THREE.Vector3()).toArray().every(Number.isFinite)).toBe(true);
    view.select('ak');expect(camera.children.length).toBe(2);
    view.dispose();expect(camera.children.length).toBe(0);
  });
});

describe('background game loop', () => {
  it('stops drawing while hidden and resumes without replaying elapsed seconds', () => {
    const handlers=new Map<string,()=>void>(), frames=new Map<number,FrameRequestCallback>();
    let id=0, now=0;
    const doc={hidden:false,addEventListener:(name:string,fn:()=>void)=>handlers.set(name,fn),removeEventListener:(name:string)=>handlers.delete(name)};
    vi.stubGlobal('document',doc);
    vi.stubGlobal('performance',{now:()=>now});
    vi.stubGlobal('requestAnimationFrame',(fn:FrameRequestCallback)=>{frames.set(++id,fn);return id;});
    vi.stubGlobal('cancelAnimationFrame',(key:number)=>frames.delete(key));
    const update=vi.fn(),render=vi.fn(),beforeFrame=vi.fn(),loop=new GameLoop({update,render,beforeFrame});
    const next=(ms:number)=>{now=ms;const [key,fn]=[...frames][0]!;frames.delete(key);fn(now);};
    loop.start();next(8);expect(update).toHaveBeenCalledTimes(0);expect(beforeFrame).toHaveBeenCalledTimes(1);
    next(20);expect(update).toHaveBeenCalledTimes(1);expect(beforeFrame).toHaveBeenCalledTimes(2);
    doc.hidden=true;handlers.get('visibilitychange')!();expect(frames.size).toBe(0);
    now=120_000;doc.hidden=false;handlers.get('visibilitychange')!();next(120_020);
    expect(update).toHaveBeenCalledTimes(2);expect(render).toHaveBeenCalledTimes(3);expect(beforeFrame).toHaveBeenCalledTimes(3);
    loop.stop();expect(frames.size).toBe(0);expect(handlers.size).toBe(0);
  });
});
