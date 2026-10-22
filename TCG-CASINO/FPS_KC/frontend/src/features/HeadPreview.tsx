import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { createSkinHead } from '../game/player/SkinHead';
import type { Skin } from '../shared/profile';
import type { RenderStyle } from '../shared/settings';

const SIZE = 150;

/** Tête 3D du skin qui pivote doucement, pour vérifier le résultat. */
export function HeadPreview({ skin }: { skin: Skin }) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const style: RenderStyle = document.documentElement.dataset.style === 'realistic' ? 'realistic' : 'toon';
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(SIZE, SIZE);
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 10);
    camera.position.set(0, 0.02, 1.05);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8899bb, 2.2), new THREE.DirectionalLight(0xffffff, 1.6));
    const head = createSkinHead(skin, style);
    scene.add(head.root);

    let raf = 0;
    const loop = (t: number) => {
      head.root.rotation.y = Math.sin(t / 900) * 0.7;
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      head.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [skin]);

  return <div className="face__head" ref={hostRef} aria-label="Aperçu 3D de la tête" />;
}
