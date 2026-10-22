import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { createCosmeticModel, type CosmeticModel } from '../game/player/CosmeticModel';
import type { Skin } from '../shared/profile';

/** One context per mounted preview; changing outfits reuses the renderer and its shader cache. */
export function LobbyPreview({ skin, cosmeticId = 'scout' }: { skin: Skin | null; cosmeticId?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const preview = useRef<{ setModel(id: string, face: Skin | null): void } | null>(null);
  useEffect(() => {
    const container = host.current;
    if (!container) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true }); }
    catch { return; }
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 30);
    camera.position.set(0, 1.6, 5.7); camera.lookAt(0, 1.08, 0);
    scene.add(new THREE.HemisphereLight(0xdbf1ff, 0x313659, 3));
    const key = new THREE.DirectionalLight(0xffffff, 4); key.position.set(-3, 5, 4); scene.add(key);
    const rim = new THREE.DirectionalLight(0x69d9ff, 5); rim.position.set(3, 2, -3); scene.add(rim);
    const platformGeometry = new THREE.CylinderGeometry(0.93, 1.04, 0.09, 48);
    const platformMaterial = new THREE.MeshStandardMaterial({ color: 0x3173a1, emissive: 0x14456d, emissiveIntensity: 1.3, metalness: 0.4, roughness: 0.3 });
    const platform = new THREE.Mesh(platformGeometry, platformMaterial); platform.position.y = 0.015; scene.add(platform);
    let model: CosmeticModel | null = null;
    let frame = 0, lastDraw = -Infinity;
    let visible = true, width = 0, height = 0;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const canDraw = () => visible && !document.hidden && width > 0 && height > 0;
    const draw = (time: number) => {
      if (!canDraw()) return;
      if (model) model.root.rotation.y = motion.matches ? -0.12 : Math.sin(time / 2600) * 0.19 - 0.12;
      renderer.render(scene, camera); lastDraw = time;
    };
    const animate = (time: number) => {
      frame = 0;
      if (!canDraw() || motion.matches) return;
      if (time - lastDraw >= 1000 / 30 - 0.5) draw(time);
      frame = requestAnimationFrame(animate);
    };
    const activityChanged = () => {
      cancelAnimationFrame(frame); frame = 0;
      if (!canDraw()) return;
      draw(performance.now());
      if (!motion.matches) frame = requestAnimationFrame(animate);
    };
    const resize = () => {
      const w = container.clientWidth, h = container.clientHeight;
      if (!w || !h || w === width && h === height) return;
      width = w; height = h;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25, Math.sqrt(700_000 / (w*h))));
      renderer.setSize(w,h); camera.aspect = w/h; camera.updateProjectionMatrix(); activityChanged();
    };
    preview.current = { setModel(id, face) {
      if (model) { scene.remove(model.root); model.dispose(); }
      model = createCosmeticModel(id, face); scene.add(model.root); draw(performance.now());
    } };
    const observer = new ResizeObserver(resize); observer.observe(container); resize();
    const intersection = new IntersectionObserver(entries => { visible = entries[0]?.isIntersecting ?? false; activityChanged(); });
    intersection.observe(container);
    document.addEventListener('visibilitychange', activityChanged); motion.addEventListener('change', activityChanged);
    return () => {
      preview.current = null; cancelAnimationFrame(frame); observer.disconnect(); intersection.disconnect();
      document.removeEventListener('visibilitychange', activityChanged); motion.removeEventListener('change', activityChanged);
      model?.dispose(); platformGeometry.dispose(); platformMaterial.dispose();
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
    };
  }, []);
  useEffect(() => { preview.current?.setModel(cosmeticId, skin); }, [skin, cosmeticId]);
  return <div className="arena-lobby__character" ref={host} role="img" aria-label="Ton personnage dans le salon" />;
}
