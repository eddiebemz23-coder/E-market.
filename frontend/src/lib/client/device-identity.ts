const DEVICE_KEY = 'bemz.device-id';
let memoryDeviceId: string | null = null;

function fallbackHash(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0').repeat(2);
}

function createDeviceId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function fingerprint() {
  const viewport = globalThis.screen;
  const signals = [
    navigator.userAgent,
    navigator.language,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
    `${viewport?.width ?? 0}x${viewport?.height ?? 0}`,
    String(viewport?.colorDepth ?? 0),
    String(navigator.hardwareConcurrency ?? ''),
  ].join('|');

  try {
    if (globalThis.crypto?.subtle) {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(signals));
      return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    return fallbackHash(signals);
  }
  return fallbackHash(signals);
}

function persistentDeviceId() {
  if (memoryDeviceId) return memoryDeviceId;
  try {
    const existing = localStorage.getItem(DEVICE_KEY);
    if (existing) {
      memoryDeviceId = existing;
      return existing;
    }
    const created = createDeviceId();
    localStorage.setItem(DEVICE_KEY, created);
    memoryDeviceId = created;
    return created;
  } catch {
    memoryDeviceId = createDeviceId();
    return memoryDeviceId;
  }
}

export async function getDeviceIdentity() {
  return {
    deviceId: persistentDeviceId(),
    deviceFingerprint: await fingerprint(),
  };
}
