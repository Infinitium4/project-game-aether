import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { createIslandScene } from "./scene";
import "./style.css";

function App() {
  const host = useRef<HTMLDivElement>(null);
  const [file, setFile] = useState<File>();
  const [stats, setStats] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const container = host.current!;
    const controller = new AbortController();
    const failed = (event: Event) => setError((event as CustomEvent<string>).detail);
    container.addEventListener("asseterror", failed);
    setError(""); setStats("");
    createIslandScene(container, file, setStats, controller.signal).catch(e => {
      if (!controller.signal.aborted) setError(String(e));
    });
    return () => { controller.abort(); container.removeEventListener("asseterror", failed); };
  }, [file]);
  return <main><header><h1>Project Aether</h1><p>Glisse pour tourner autour de l’île et utilise la molette pour zoomer.</p>
    <label>Inspecter un GLB <input type="file" accept=".glb" onChange={e => setFile(e.target.files?.[0])} /></label>
    <p>{stats}</p>{error && <p role="alert">{error}</p>}</header><div ref={host} /></main>;
}
createRoot(document.getElementById("root")!).render(<App />);
