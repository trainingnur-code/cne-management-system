/** Single names remain unchanged; multiple names use a JSON array in the existing cell. */
export function kayakalpNames(value: string | undefined | null): string[] {
  const text=String(value??'').trim();if(!text)return [];
  if(text.startsWith('[')){try{const a:unknown=JSON.parse(text);if(Array.isArray(a)&&a.length>0&&a.every(x=>typeof x==='string'&&x.trim()))return [...new Set(a.map(x=>x.trim()))];}catch{/* historical literal name */}}
  return [text];
}
export function encodeKayakalpNames(names: string[]): string { const unique=[...new Set(names)];return unique.length<=1?(unique[0]??''):JSON.stringify(unique); }
export function displayKayakalp(value: string | undefined | null): string {return kayakalpNames(value).join(' · ');}
