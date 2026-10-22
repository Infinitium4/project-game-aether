/** Small illustrations match the modeled helmets; the selected outfit is rendered in 3D. */
export function CosmeticGlyph({ shape }: { shape: string }) {
  return <svg className="cosmetic-glyph" viewBox="0 0 100 100" aria-hidden="true" fill="none">
    <path d="m23 88 5-26 13-7h18l13 7 5 26Z" fill="currentColor" opacity=".24" />
    <path d="m30 64 10-6h20l10 6-3 19H33Z" stroke="currentColor" strokeWidth="2" opacity=".7" />
    {shape === 'phantom' ? <path d="m23 58 8-27 19-17 19 17 8 27-15 8H38Z" fill="#182137" stroke="currentColor" strokeWidth="2" />
      : <path d="M32 42c0-26 36-26 36 0v9L57 62H43L32 51Z" fill="#182137" stroke="currentColor" strokeWidth="2" />}
    <path d="m37 42 13 3 13-3-3 8H40Z" fill="currentColor" />
    <path d="m46 54 4-2 4 2v3h-8Z" stroke="currentColor" />
    {shape === 'volt' && <><path d="M31 38 25 14m44 24 6-24" stroke="currentColor" strokeWidth="3" /><circle cx="29" cy="67" r="10" stroke="currentColor" strokeWidth="3" /><circle cx="71" cy="67" r="10" stroke="currentColor" strokeWidth="3" /></>}
    {shape === 'bastion' && <><path d="M17 57h20v18H15Zm46 0h20l2 18H63Z" fill="currentColor" opacity=".7" /><circle cx="50" cy="73" r="7" fill="currentColor" /></>}
    {shape === 'ronin' && <><path d="m35 32-12-7-5-14 21 14m26 7 12-7 5-14-21 14" fill="currentColor" /><path d="m29 56-14 9 4 13 17-9m35-13 14 9-4 13-17-9" stroke="currentColor" strokeWidth="3" /></>}
    {shape === 'solar' && <><path d="m28 29-9-10 16 1-1-15 16 14L66 5l-1 15 16-1-9 10" fill="currentColor" /><path d="m28 65-17-7 8 25 15-8m38-10 17-7-8 25-15-8" stroke="currentColor" strokeWidth="3" /></>}
    {shape === 'glacier' && <><path d="m23 64-9-17 11 6 1-14 9 19m42 6 9-17-11 6-1-14-9 19" fill="currentColor" /><circle cx="50" cy="43" r="24" stroke="currentColor" opacity=".5" /></>}
    {shape === 'scout' && <path d="M30 36h41l-4-10H37Z" fill="currentColor" />}
    <path d="m50 67 5 7-5 7-5-7Z" fill="currentColor" />
  </svg>;
}
