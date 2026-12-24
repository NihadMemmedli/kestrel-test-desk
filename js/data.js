// Loads the bundled price file and works out its fingerprint (SHA-256), so a
// result can say exactly which prices it was tested on.

function hex(buffer) {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function loadDataset(url = new URL('../data/prices-v1.json', import.meta.url)) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The price file did not load (${response.status}).`);
  const buffer = await response.arrayBuffer();
  let sha256 = null;
  if (globalThis.crypto && globalThis.crypto.subtle) {
    sha256 = hex(await globalThis.crypto.subtle.digest('SHA-256', buffer));
  }
  const file = JSON.parse(new TextDecoder().decode(buffer));
  return { ...file, sha256 };
}
