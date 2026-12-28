// Hands the map its Esri key, for the photo and the address suggestions. Anyone can read a map key in their browser, so what protects it is Esri's own list of sites allowed to use it.
// Setting, in the Vercel project: ESRI_KEY. Without it the map uses the public photo and no suggestions.
export function GET() {
  const key = (process.env.ESRI_KEY || '').trim();
  return Response.json({ key }, { headers: { 'cache-control': key ? 'public, max-age=300, s-maxage=300' : 'no-store' } });
}
