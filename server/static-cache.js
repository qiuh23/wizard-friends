import { createHash } from 'node:crypto';

const staticFile = /^\/assets\/immutable\/(?!(?:wizard-v[56]|audio-v1)(?:-|\/))[\w.-]+-[\w-]{8,}\.(?:js|css|svg|png|jpe?g|webp|avif|gif|ico|woff2?|ttf|otf|mp3|ogg|wav|webm|m4a|glb)$/;
const audio = /^\/assets\/immutable\/audio-v1-[a-f0-9]{16,}\/[\w.-]+\.(?:webm|m4a)$/;
const model = /^\/assets\/immutable\/wizard-v6-[a-f0-9]{16,}\/(?:high|low)\/[\w.-]+\.glb$/;

export function immutableAssetSet(manifest) {
  if (manifest?.version !== 1 || !Array.isArray(manifest.immutable)) return new Set();
  // Only the generated, fingerprinted output namespace is eligible. Never
  // trust a manifest entry that would cache HTML or runtime configuration.
  return new Set(manifest.immutable.filter(path => typeof path === 'string' && (staticFile.test(path) || model.test(path) || audio.test(path))));
}

export function staticCacheHeaders(path, data, immutable) {
  const cache = path.endsWith('.json') ? 'no-store' : immutable.has(path) ? 'public, max-age=31536000, immutable' : 'no-cache';
  return { 'Cache-Control': cache, ETag: `"${createHash('sha256').update(data).digest('hex')}"` };
}

export function matchesETag(header, etag) {
  // GET/HEAD use weak comparison. If-None-Match may contain multiple values.
  return typeof header === 'string' && header.split(',').some(value => value.trim() === '*' || value.trim().replace(/^W\//, '') === etag);
}
