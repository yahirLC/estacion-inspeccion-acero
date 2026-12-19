/**
 * Persistencia mínima en IndexedDB: guardamos el archivo SQLite completo
 * (Uint8Array) bajo una clave. Así la base sobrevive a recargas del navegador.
 */
const NOMBRE_BD = 'estacion-inspeccion';
const ALMACEN = 'archivos';

function abrir(): Promise<IDBDatabase> {
  return new Promise((ok, error) => {
    const req = indexedDB.open(NOMBRE_BD, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(ALMACEN);
    req.onsuccess = () => ok(req.result);
    req.onerror = () => error(req.error);
  });
}

export async function leer(clave: string): Promise<Uint8Array | undefined> {
  const db = await abrir();
  return new Promise((ok, error) => {
    const req = db.transaction(ALMACEN).objectStore(ALMACEN).get(clave);
    req.onsuccess = () => ok(req.result as Uint8Array | undefined);
    req.onerror = () => error(req.error);
  });
}

export async function escribir(clave: string, datos: Uint8Array): Promise<void> {
  const db = await abrir();
  return new Promise((ok, error) => {
    const tx = db.transaction(ALMACEN, 'readwrite');
    tx.objectStore(ALMACEN).put(datos, clave);
    tx.oncomplete = () => ok();
    tx.onerror = () => error(tx.error);
  });
}
