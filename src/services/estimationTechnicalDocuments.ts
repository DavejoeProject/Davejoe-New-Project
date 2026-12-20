const TECHNICAL_DOCUMENTS_GZIP_BASE64 = "";

let cache: Promise<Record<string, any>> | undefined;

export async function loadTechnicalPackageDocuments(): Promise<Record<string, any>> {
  if (!cache) cache = (async () => {
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser does not support technical document decompression.');
    const bytes = Uint8Array.from(atob(TECHNICAL_DOCUMENTS_GZIP_BASE64), (char) => char.charCodeAt(0));
    const blob = new Blob([bytes.buffer as ArrayBuffer]);
    const stream = blob.stream().pipeThrough(new DecompressionStream('gzip'));
    return JSON.parse(await new Response(stream).text());
  })();
  return cache;
}
