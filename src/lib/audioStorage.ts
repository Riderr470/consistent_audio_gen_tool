import type { StudioProjectState } from "../types/studio";

const DB_NAME = "voxstage_studio_db";
const DB_VERSION = 1;
const STORE_PROJECT = "project";
const STORE_AUDIO = "audio";

const memoryProject = new Map<string, StudioProjectState>();
const memoryAudio = new Map<string, ArrayBuffer>();

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_PROJECT)) {
          db.createObjectStore(STORE_PROJECT);
        }
        if (!db.objectStoreNames.contains(STORE_AUDIO)) {
          db.createObjectStore(STORE_AUDIO);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadProjectState(): Promise<StudioProjectState | null> {
  const db = await openDatabase();
  if (!db) {
    return memoryProject.get("current") ?? null;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PROJECT, "readonly");
      const req = tx.objectStore(STORE_PROJECT).get("current");
      req.onsuccess = () =>
        resolve((req.result as StudioProjectState | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveProjectState(
  state: StudioProjectState
): Promise<void> {
  memoryProject.set("current", state);
  const db = await openDatabase();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PROJECT, "readwrite");
      tx.objectStore(STORE_PROJECT).put(state, "current");
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveAudioTakeBuffer(
  takeId: string,
  buffer: ArrayBuffer
): Promise<void> {
  const copy = buffer.slice(0);
  memoryAudio.set(takeId, copy);
  const db = await openDatabase();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_AUDIO, "readwrite");
      tx.objectStore(STORE_AUDIO).put(copy, takeId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadAudioTakeBuffer(
  takeId: string
): Promise<ArrayBuffer | null> {
  const cached = memoryAudio.get(takeId);
  if (cached) {
    return cached.slice(0);
  }
  const db = await openDatabase();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_AUDIO, "readonly");
      const req = tx.objectStore(STORE_AUDIO).get(takeId);
      req.onsuccess = () => {
        const res = req.result as ArrayBuffer | undefined;
        if (res) {
          memoryAudio.set(takeId, res);
          resolve(res.slice(0));
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function deleteAudioTakeBuffer(takeId: string): Promise<void> {
  memoryAudio.delete(takeId);
  const db = await openDatabase();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_AUDIO, "readwrite");
      tx.objectStore(STORE_AUDIO).delete(takeId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearAllStudioStorage(): Promise<void> {
  memoryProject.clear();
  memoryAudio.clear();
  const db = await openDatabase();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_PROJECT, STORE_AUDIO], "readwrite");
      tx.objectStore(STORE_PROJECT).clear();
      tx.objectStore(STORE_AUDIO).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
