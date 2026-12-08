import { CFG, blobConfigured, json } from './_lib';

export default async function handler(_req: Request): Promise<Response> {
  const blob = await blobConfigured();
  return json({
    googleConfigured: CFG.googleConfigured,
    emailConfigured: CFG.emailConfigured,
    authSecretConfigured: CFG.authSecretConfigured,
    blobConfigured: blob,
  });
}
