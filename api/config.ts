import { CFG, blobConfigured, json } from './_lib';

export default async function handler(_req: Request): Promise<Response> {
  try {
    const blob = await blobConfigured();
    return json({
      googleConfigured: CFG.googleConfigured,
      emailConfigured: CFG.emailConfigured,
      authSecretConfigured: CFG.authSecretConfigured,
      blobConfigured: blob,
    });
  } catch {
    // Never 500 on the config check — the UI needs this to show the
    // correct setup banners even when Blob is unavailable.
    return json({
      googleConfigured: CFG.googleConfigured,
      emailConfigured: CFG.emailConfigured,
      authSecretConfigured: CFG.authSecretConfigured,
      blobConfigured: false,
    });
  }
}
