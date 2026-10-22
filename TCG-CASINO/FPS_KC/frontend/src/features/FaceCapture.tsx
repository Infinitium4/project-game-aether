import { useEffect, useRef, useState } from 'react';
import type { Skin } from '../shared/profile';
import { skinFromPhoto } from '../shared/skinFromPhoto';
import { HeadPreview } from './HeadPreview';

const HAIR_LABEL = { bald: 'chauve', short: 'cheveux courts', long: 'cheveux longs' } as const;

interface Props {
  value: Skin | null;
  onChange(skin: Skin | null): void;
}

async function loadImage(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Photo (caméra ou fichier) -> skin complet, généré seul : visage, teinte de peau, cheveux.
 * Tout est traité dans le navigateur ; le flux caméra est coupé dès la capture.
 */
export function FaceCapture({ value, onChange }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [live, setLive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const stop = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setLive(false);
  };

  useEffect(() => stop, []);

  // le flux est branché une fois le <video> monté
  useEffect(() => {
    const v = videoRef.current;
    if (!live || !v || !streamRef.current) return;
    v.srcObject = streamRef.current;
    void v.play();
  }, [live]);

  const generate = async (source: HTMLVideoElement | HTMLImageElement) => {
    setBusy(true);
    setError('');
    try {
      onChange(await skinFromPhoto(source));
    } catch {
      setError('Impossible de générer le skin à partir de cette photo.');
    } finally {
      setBusy(false);
    }
  };

  const start = async () => {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia) return setError('Caméra non disponible dans ce navigateur.');
    try {
      streamRef.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      setLive(true);
    } catch {
      setError('Accès à la caméra refusé.');
    }
  };

  const capture = async () => {
    const v = videoRef.current;
    if (!v || v.videoWidth === 0) return;
    await generate(v);
    stop();
  };

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      await generate(await loadImage(file));
    } catch {
      setError('Fichier image illisible.');
    }
  };

  return (
    <div className="face">
      <span className="field__label">Personnage (déduit de ta photo)</span>
      <div className="face__frame">
        {live ? (
          <video ref={videoRef} className="face__video" muted playsInline />
        ) : value ? (
          <HeadPreview skin={value} />
        ) : (
          <span className="face__empty">{busy ? 'Génération…' : 'Aucun skin'}</span>
        )}
        {live && <i className="face__guide" aria-hidden="true" />}
      </div>
      {value && !live && (
        <div className="face__swatches" aria-hidden="true">
          <i style={{ background: value.tone }} title="Peau" />
          <i style={{ background: value.hair }} title="Cheveux" />
          <i style={{ background: value.eyes }} title="Yeux" />
          <small>{HAIR_LABEL[value.hairStyle]}{value.beard ? ' · barbe' : ''}</small>
        </div>
      )}
      <div className="face__actions">
        {live ? (
          <>
            <button className="btn btn--primary" type="button" onClick={capture} disabled={busy}>Capturer</button>
            <button className="btn" type="button" onClick={stop}>Annuler</button>
          </>
        ) : (
          <>
            <button className="btn" type="button" onClick={start} disabled={busy}>{value ? 'Refaire' : 'Activer la caméra'}</button>
            <button className="btn" type="button" onClick={() => fileRef.current?.click()} disabled={busy}>Importer une photo</button>
            {value && <button className="btn" type="button" onClick={() => onChange(null)}>Retirer</button>}
          </>
        )}
      </div>
      <input
        ref={fileRef} type="file" accept="image/*" hidden
        onChange={(e) => {
          void pickFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <p className="login__error" role="alert">{error}</p>
    </div>
  );
}
