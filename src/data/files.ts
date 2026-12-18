/** Preview mode keeps uploaded files on this device, in the browser's IndexedDB (too big for localStorage). */
const DB_NAME = 'simplecrm-files'
const STORE = 'files'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('This browser can\'t store files'))
  })
}

async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open()
  return new Promise<T>((resolve, reject) => {
    const req = f(db.transaction(STORE, mode).objectStore(STORE))
    req.onsuccess = () => resolve(req.result as T)
    req.onerror = () => reject(req.error ?? new Error('File storage failed'))
  }).finally(() => db.close())
}

export const putLocalFile = (id: string, blob: Blob) => run<void>('readwrite', (s) => s.put(blob, id))
export const getLocalFile = (id: string) => run<Blob | undefined>('readonly', (s) => s.get(id))
export const deleteLocalFile = (id: string) => run<void>('readwrite', (s) => s.delete(id))

/** Shrinks a picture to fit in a box, as a PNG data URL (keeps transparency). */
export async function shrinkImage(file: Blob, max = 512): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('That file isn\'t a picture this browser can read')); img.src = url })
    const scale = Math.min(1, max / Math.max(img.naturalWidth || max, img.naturalHeight || max))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round((img.naturalWidth || max) * scale))
    c.height = Math.max(1, Math.round((img.naturalHeight || max) * scale))
    c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height)
    return c.toDataURL('image/png')
  } finally {
    URL.revokeObjectURL(url)
  }
}

export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024
export const MAX_LOGO_BYTES = 5 * 1024 * 1024

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}
