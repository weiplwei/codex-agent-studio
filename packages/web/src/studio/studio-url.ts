const LOCAL_STUDIO_ORIGIN = 'http://127.0.0.1:4319';

export function studioUrl(path: string): string {
  if (typeof window !== 'undefined' && ['http:', 'https:'].includes(window.location.protocol)) {
    return path;
  }
  return `${LOCAL_STUDIO_ORIGIN}${path}`;
}
