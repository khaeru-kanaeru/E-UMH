import {
  upgradeDifficultyMatrix,
  upgradeLegacyCotMatrix,
} from '../data/cotMasterV2';
import { upgradeVoMatrix } from '../data/voMaster';
import {
  DEFAULT_AUTO_CUT_LIST,
  DEFAULT_FEEDER_LIST,
  DEFAULT_STD_DATABASE,
  upgradeAssemblyStdParams,
} from '../data/defaultStdDb';
import { calculateUmh } from '../engine/umhCalculator';
import { FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID } from '../lib/firebase';
import {
  AssyCatalogEntry,
  AssyInputPayload,
  AssyRecord,
  AutoCutItem,
  FeederItem,
  MasterChangeHistoryEntry,
  RecycleBinItem,
  RefreshHistoryEntry,
  StdDatabase,
} from '../types/umh';

const KEY_RECORDS = 'wh_assy_db_bento_v2';
const KEY_STD_DB = 'wh_std_config_bento_v2';
const KEY_AUTOCUT = 'wh_acl_list_v2';
const KEY_FEEDER = 'wh_fl_list_v2';
const KEY_PENDING_SYNC = 'wh_pending_master_sync_v2';
const KEY_REFRESH_HISTORY = 'wh_umh_refresh_history_v2';
const KEY_MASTER_HISTORY = 'wh_master_change_history_v1';
const KEY_LAST_PIC = 'wh_umh_last_pic_v2';
const KEY_RECYCLE_BIN = 'wh_recycle_bin_v2';

const ALL_LEGACY_LS_KEYS = [
  KEY_RECORDS,
  KEY_STD_DB,
  KEY_AUTOCUT,
  KEY_FEEDER,
  KEY_PENDING_SYNC,
  KEY_REFRESH_HISTORY,
  KEY_MASTER_HISTORY,
  KEY_LAST_PIC,
  KEY_RECYCLE_BIN,
] as const;

const IDB_NAME = 'wh_umh_idb_v1';
const IDB_STORE = 'kv';
const IDB_VERSION = 1;

interface MemoryWorkspace {
  stdDb: StdDatabase;
  autoCutList: AutoCutItem[];
  feederList: FeederItem[];
  records: AssyRecord[];
  refreshHistory: RefreshHistoryEntry[];
  masterChangeHistory: MasterChangeHistoryEntry[];
  recycleBin: RecycleBinItem[];
  pendingMasterSync: boolean;
  lastPicName: string;
}

const mem: MemoryWorkspace = {
  stdDb: structuredClone(DEFAULT_STD_DATABASE),
  autoCutList: structuredClone(DEFAULT_AUTO_CUT_LIST),
  feederList: structuredClone(DEFAULT_FEEDER_LIST),
  records: [],
  refreshHistory: [],
  masterChangeHistory: [],
  recycleBin: [],
  pendingMasterSync: false,
  lastPicName: '',
};

let idbPromise: Promise<IDBDatabase | null> | null = null;

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (idbPromise) return idbPromise;

  idbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return idbPromise;
}

async function idbGet<T>(key: string): Promise<T | undefined> {
  try {
    const db = await openIdb();
    if (!db) return undefined;
    return await new Promise<T | undefined>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const req = store.get(key);
        req.onsuccess = () => resolve(req.result as T | undefined);
        req.onerror = () => resolve(undefined);
      } catch {
        resolve(undefined);
      }
    });
  } catch {
    return undefined;
  }
}

async function idbSet(key: string, value: unknown): Promise<void> {
  try {
    const db = await openIdb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        store.put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  } catch {
    // Never throw storage quota or IDB errors to UI
  }
}

async function idbDelete(key: string): Promise<void> {
  try {
    const db = await openIdb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        store.delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  } catch {
    // ignore
  }
}

function normalizeStdDb(saved: Partial<StdDatabase> | undefined | null): StdDatabase {
  if (saved && Array.isArray(saved.params)) {
    return {
      params: upgradeAssemblyStdParams(saved.params),
      acMatrix: Array.isArray(saved.acMatrix)
        ? saved.acMatrix
        : structuredClone(DEFAULT_STD_DATABASE.acMatrix),
      saMatrix: Array.isArray(saved.saMatrix)
        ? saved.saMatrix
        : structuredClone(DEFAULT_STD_DATABASE.saMatrix),
      mcMatrix: Array.isArray(saved.mcMatrix)
        ? saved.mcMatrix
        : structuredClone(DEFAULT_STD_DATABASE.mcMatrix),
      cotMatrix: upgradeLegacyCotMatrix(saved.cotMatrix),
      voMatrix: upgradeVoMatrix(saved.voMatrix),
      difficultyMatrix: upgradeDifficultyMatrix(saved.difficultyMatrix),
    };
  }
  return structuredClone(DEFAULT_STD_DATABASE);
}

function cleanAssyPayloads(payloads: (AssyInputPayload | AssyRecord)[]) {
  return payloads.map((p) => ({
    id: p.id,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    ...(p.createdByUid ? { createdByUid: p.createdByUid } : {}),
    ...(p.createdByName ? { createdByName: p.createdByName } : {}),
    ...(p.createdByEmail ? { createdByEmail: p.createdByEmail } : {}),
    ...(p.updatedByUid ? { updatedByUid: p.updatedByUid } : {}),
    ...(p.updatedByName ? { updatedByName: p.updatedByName } : {}),
    ...(p.updatedByEmail ? { updatedByEmail: p.updatedByEmail } : {}),
    params: p.params,
    assemblyComponents: p.assemblyComponents,
    partList: p.partList,
    ppcsList: p.ppcsList,
    assemblyCotList: p.assemblyCotList,
    terminalRatios: p.terminalRatios,
    ...('calculation' in p && p.calculation ? { calculation: p.calculation } : {}),
  }));
}

function hydrateAssyList(
  rawList: (AssyInputPayload & { calculation?: AssyRecord['calculation'] })[] | undefined,
  stdDb: StdDatabase,
  autoCutList: AutoCutItem[],
  feederList: FeederItem[]
): AssyRecord[] {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter((p) => p && p.id !== 'sample_khr55431')
    .map((p) => {
      if (p.calculation && Array.isArray(p.calculation.processes) && p.calculation.smv) {
        return p as AssyRecord;
      }
      return {
        ...p,
        calculation: calculateUmh(p, stdDb, autoCutList, feederList),
      };
    });
}

function readAndPurgeLegacyLocalStorageKey<T>(key: string, isJson = true): T | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = window.localStorage.getItem(key);
    window.localStorage.removeItem(key);
    if (raw === null) return undefined;
    if (!isJson) return raw as unknown as T;
    return JSON.parse(raw) as T;
  } catch {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // ignore
    }
    return undefined;
  }
}

export function purgeLegacyLocalStorage(): void {
  if (typeof window === 'undefined') return;
  ALL_LEGACY_LS_KEYS.forEach((key) => {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // ignore
    }
  });
}

let hydrationPromise: Promise<MemoryWorkspace> | null = null;

/**
 * Hydrates local workspace from IndexedDB (which has large quota and never fills localStorage),
 * migrates any leftover legacy localStorage data once, and purges all legacy localStorage keys.
 */
export async function hydrateLocalWorkspaceFromIdb(): Promise<MemoryWorkspace> {
  if (hydrationPromise) return hydrationPromise;

  hydrationPromise = (async () => {
    const [
      idbStd,
      idbAc,
      idbFl,
      idbPending,
      idbRefresh,
      idbMasterHist,
      idbLastPic,
      idbRecycle,
      idbRecords,
    ] = await Promise.all([
      idbGet<Partial<StdDatabase>>(KEY_STD_DB),
      idbGet<AutoCutItem[]>(KEY_AUTOCUT),
      idbGet<FeederItem[]>(KEY_FEEDER),
      idbGet<boolean>(KEY_PENDING_SYNC),
      idbGet<RefreshHistoryEntry[]>(KEY_REFRESH_HISTORY),
      idbGet<MasterChangeHistoryEntry[]>(KEY_MASTER_HISTORY),
      idbGet<string>(KEY_LAST_PIC),
      idbGet<RecycleBinItem[]>(KEY_RECYCLE_BIN),
      idbGet<(AssyInputPayload & { calculation?: AssyRecord['calculation'] })[]>(KEY_RECORDS),
    ]);

    // Migrate & immediately purge any legacy localStorage items so localStorage is completely freed
    const lsStd = readAndPurgeLegacyLocalStorageKey<Partial<StdDatabase>>(KEY_STD_DB);
    const lsAc = readAndPurgeLegacyLocalStorageKey<AutoCutItem[]>(KEY_AUTOCUT);
    const lsFl = readAndPurgeLegacyLocalStorageKey<FeederItem[]>(KEY_FEEDER);
    const lsPendingRaw = readAndPurgeLegacyLocalStorageKey<string>(KEY_PENDING_SYNC, false);
    const lsRefresh = readAndPurgeLegacyLocalStorageKey<RefreshHistoryEntry[]>(KEY_REFRESH_HISTORY);
    const lsMasterHist = readAndPurgeLegacyLocalStorageKey<MasterChangeHistoryEntry[]>(
      KEY_MASTER_HISTORY
    );
    const lsLastPic = readAndPurgeLegacyLocalStorageKey<string>(KEY_LAST_PIC, false);
    const lsRecycle = readAndPurgeLegacyLocalStorageKey<RecycleBinItem[]>(KEY_RECYCLE_BIN);
    const lsRecords = readAndPurgeLegacyLocalStorageKey<
      (AssyInputPayload & { calculation?: AssyRecord['calculation'] })[]
    >(KEY_RECORDS);

    purgeLegacyLocalStorage();

    const rawStd = idbStd ?? lsStd;
    mem.stdDb = normalizeStdDb(rawStd);
    if (!idbStd && lsStd) void idbSet(KEY_STD_DB, mem.stdDb);

    const rawAc = idbAc ?? lsAc;
    mem.autoCutList = Array.isArray(rawAc) ? rawAc : structuredClone(DEFAULT_AUTO_CUT_LIST);
    if (!idbAc && Array.isArray(lsAc)) void idbSet(KEY_AUTOCUT, mem.autoCutList);

    const rawFl = idbFl ?? lsFl;
    mem.feederList = Array.isArray(rawFl) ? rawFl : structuredClone(DEFAULT_FEEDER_LIST);
    if (!idbFl && Array.isArray(lsFl)) void idbSet(KEY_FEEDER, mem.feederList);

    const rawPending = idbPending !== undefined ? idbPending : lsPendingRaw === '1';
    mem.pendingMasterSync = Boolean(rawPending);
    if (idbPending === undefined && lsPendingRaw === '1') void idbSet(KEY_PENDING_SYNC, true);

    const rawRefresh = idbRefresh ?? lsRefresh;
    mem.refreshHistory = Array.isArray(rawRefresh) ? rawRefresh : [];
    if (!idbRefresh && Array.isArray(lsRefresh)) void idbSet(KEY_REFRESH_HISTORY, mem.refreshHistory);

    const rawMasterHist = idbMasterHist ?? lsMasterHist;
    mem.masterChangeHistory = Array.isArray(rawMasterHist) ? rawMasterHist : [];
    if (!idbMasterHist && Array.isArray(lsMasterHist)) {
      void idbSet(KEY_MASTER_HISTORY, mem.masterChangeHistory);
    }

    const rawLastPic = idbLastPic ?? lsLastPic;
    mem.lastPicName = typeof rawLastPic === 'string' ? rawLastPic : '';
    if (!idbLastPic && typeof lsLastPic === 'string' && lsLastPic) {
      void idbSet(KEY_LAST_PIC, mem.lastPicName);
    }

    const validBinTypes = new Set([
      'assy_record',
      'refresh_history',
      'auto_cut_item',
      'feeder_item',
    ]);
    const rawRecycle = idbRecycle ?? lsRecycle;
    mem.recycleBin = Array.isArray(rawRecycle)
      ? rawRecycle.filter((item) => item && validBinTypes.has(item.itemType))
      : [];
    if (!idbRecycle && Array.isArray(lsRecycle)) void idbSet(KEY_RECYCLE_BIN, mem.recycleBin);

    const rawRecords = idbRecords ?? lsRecords;
    mem.records = hydrateAssyList(rawRecords, mem.stdDb, mem.autoCutList, mem.feederList);
    if (!idbRecords && Array.isArray(lsRecords) && mem.records.length > 0) {
      void idbSet(KEY_RECORDS, cleanAssyPayloads(mem.records));
    }

    return mem;
  })();

  return hydrationPromise;
}

export function loadPendingMasterSync(): boolean {
  return mem.pendingMasterSync;
}

export function savePendingMasterSync(pending: boolean): void {
  mem.pendingMasterSync = pending;
  if (pending) {
    void idbSet(KEY_PENDING_SYNC, true);
  } else {
    void idbDelete(KEY_PENDING_SYNC);
  }
}

export function loadRefreshHistory(): RefreshHistoryEntry[] {
  return mem.refreshHistory;
}

export function saveRefreshHistory(entries: RefreshHistoryEntry[]): void {
  mem.refreshHistory = entries;
  void idbSet(KEY_REFRESH_HISTORY, entries);
}

export function loadLastPicName(): string {
  return mem.lastPicName;
}

export function saveLastPicName(name: string): void {
  mem.lastPicName = name;
  void idbSet(KEY_LAST_PIC, name);
}

export function loadStdDatabase(): StdDatabase {
  return mem.stdDb;
}

export function saveStdDatabase(db: StdDatabase): void {
  mem.stdDb = db;
  void idbSet(KEY_STD_DB, db);
}

export function resetStdDatabase(): StdDatabase {
  const fresh: StdDatabase = structuredClone(DEFAULT_STD_DATABASE);
  saveStdDatabase(fresh);
  return fresh;
}

export function loadAutoCutList(): AutoCutItem[] {
  return mem.autoCutList;
}

export function saveAutoCutList(list: AutoCutItem[]): void {
  mem.autoCutList = list;
  void idbSet(KEY_AUTOCUT, list);
}

export function loadFeederList(): FeederItem[] {
  return mem.feederList;
}

export function saveFeederList(list: FeederItem[]): void {
  mem.feederList = list;
  void idbSet(KEY_FEEDER, list);
}

export function loadAssyRecords(
  _stdDb: StdDatabase,
  _autoCutList: AutoCutItem[],
  _feederList: FeederItem[]
): AssyRecord[] {
  return mem.records;
}

export function saveAssyPayloads(payloads: (AssyInputPayload | AssyRecord)[]): void {
  const clean = cleanAssyPayloads(payloads);
  mem.records = payloads as AssyRecord[];
  void idbSet(KEY_RECORDS, clean);
}

export function loadRecycleBin(): RecycleBinItem[] {
  return mem.recycleBin;
}

export function saveRecycleBin(items: RecycleBinItem[]): void {
  mem.recycleBin = items;
  void idbSet(KEY_RECYCLE_BIN, items);
}

export function loadMasterChangeHistory(): MasterChangeHistoryEntry[] {
  return mem.masterChangeHistory;
}

export function saveMasterChangeHistory(entries: MasterChangeHistoryEntry[]): void {
  mem.masterChangeHistory = entries;
  void idbSet(KEY_MASTER_HISTORY, entries);
}

const CLOUD_CACHE_SCOPE = `${FIREBASE_PROJECT_ID || 'local'}_${FIRESTORE_DATABASE_ID || 'default'}`;
const KEY_CLOUD_CATALOG = `wh_cloud_assy_catalog_v2_${CLOUD_CACHE_SCOPE}`;
const KEY_CLOUD_DETAIL_CACHE = `wh_cloud_assy_details_v2_${CLOUD_CACHE_SCOPE}`;
const KEY_CLOUD_DETAIL_VERSIONS = `wh_cloud_assy_detail_ver_v2_${CLOUD_CACHE_SCOPE}`;
const KEY_CLOUD_MASTER_CACHE = `wh_cloud_master_v2_${CLOUD_CACHE_SCOPE}`;
const KEY_CLOUD_HISTORY_CACHE = `wh_cloud_history_v2_${CLOUD_CACHE_SCOPE}`;
const KEY_CLOUD_RECYCLE_CACHE = `wh_cloud_recycle_v2_${CLOUD_CACHE_SCOPE}`;

// Backward-compatible legacy keys (fallback read on first boot after upgrade so existing cache isn't lost)
const LEGACY_KEY_CLOUD_CATALOG = 'wh_cloud_assy_catalog_v1';
const LEGACY_KEY_CLOUD_DETAIL_CACHE = 'wh_cloud_assy_details_v1';

const MAX_DETAIL_CACHE_RECORDS = 1000;

export const CLOUD_MASTER_TTL_MS = 3 * 60 * 1000; // 3 minutes F5-resistant cooldown
export const CLOUD_LAZY_SECTION_TTL_MS = 5 * 60 * 1000; // 5 minutes for History & Recycle Bin

let detailCacheQueue: Promise<unknown> = Promise.resolve();

function enqueueDetailCacheOp<T>(op: () => Promise<T>): Promise<T> {
  const next = detailCacheQueue.then(op, op);
  detailCacheQueue = next.catch(() => undefined);
  return next;
}

export interface CloudCatalogCachePayload {
  revision: string;
  entries: AssyCatalogEntry[];
  fetchedAt?: number;
}

export interface CloudMasterCachePayload {
  fetchedAt: number;
  stdDb: StdDatabase;
  autoCutList: AutoCutItem[];
  feederList: FeederItem[];
  pendingMasterSync?: boolean;
  updatedByName?: string;
  catalogRevision?: string;
  catalogReady?: boolean;
  catalogShardCount?: number;
}

export interface CloudHistoryCachePayload {
  fetchedAt: number;
  refreshHistory: RefreshHistoryEntry[];
  masterChangeHistory: MasterChangeHistoryEntry[];
}

export interface CloudRecycleCachePayload {
  fetchedAt: number;
  items: RecycleBinItem[];
  cloudAvailable: boolean;
}

export async function loadCloudCatalogCache(): Promise<CloudCatalogCachePayload | null> {
  const cached =
    (await idbGet<CloudCatalogCachePayload>(KEY_CLOUD_CATALOG)) ??
    (await idbGet<CloudCatalogCachePayload>(LEGACY_KEY_CLOUD_CATALOG));
  if (cached && typeof cached.revision === 'string' && Array.isArray(cached.entries)) {
    const validEntries = cached.entries.filter(
      (e): e is AssyCatalogEntry => Boolean(e && typeof e === 'object' && typeof e.id === 'string')
    );
    return {
      revision: cached.revision,
      entries: validEntries,
      fetchedAt: typeof cached.fetchedAt === 'number' ? cached.fetchedAt : 0,
    };
  }
  return null;
}

export async function saveCloudCatalogCache(
  revision: string,
  entries: AssyCatalogEntry[]
): Promise<void> {
  await idbSet(KEY_CLOUD_CATALOG, { revision, entries, fetchedAt: Date.now() });
}

export async function loadCloudMasterCache(): Promise<CloudMasterCachePayload | null> {
  const cached = await idbGet<CloudMasterCachePayload>(KEY_CLOUD_MASTER_CACHE);
  if (
    cached &&
    typeof cached.fetchedAt === 'number' &&
    cached.stdDb &&
    Array.isArray(cached.stdDb.params) &&
    Array.isArray(cached.autoCutList) &&
    Array.isArray(cached.feederList)
  ) {
    return {
      ...cached,
      stdDb: normalizeStdDb(cached.stdDb),
    };
  }
  return null;
}

export async function saveCloudMasterCache(
  payload: Omit<CloudMasterCachePayload, 'fetchedAt'>,
  fetchedAt = Date.now()
): Promise<void> {
  await idbSet(KEY_CLOUD_MASTER_CACHE, { ...payload, fetchedAt });
}

export async function loadCloudHistoryCache(): Promise<CloudHistoryCachePayload | null> {
  const cached = await idbGet<CloudHistoryCachePayload>(KEY_CLOUD_HISTORY_CACHE);
  if (
    cached &&
    typeof cached.fetchedAt === 'number' &&
    Array.isArray(cached.refreshHistory) &&
    Array.isArray(cached.masterChangeHistory)
  ) {
    return cached;
  }
  return null;
}

export async function saveCloudHistoryCache(
  refreshHistory: RefreshHistoryEntry[],
  masterChangeHistory: MasterChangeHistoryEntry[],
  fetchedAt = Date.now()
): Promise<void> {
  await idbSet(KEY_CLOUD_HISTORY_CACHE, {
    fetchedAt,
    refreshHistory,
    masterChangeHistory,
  });
}

export async function loadCloudRecycleCache(): Promise<CloudRecycleCachePayload | null> {
  const cached = await idbGet<CloudRecycleCachePayload>(KEY_CLOUD_RECYCLE_CACHE);
  if (cached && typeof cached.fetchedAt === 'number' && Array.isArray(cached.items)) {
    return {
      fetchedAt: cached.fetchedAt,
      items: cached.items,
      cloudAvailable: cached.cloudAvailable !== false,
    };
  }
  return null;
}

export async function saveCloudRecycleCache(
  items: RecycleBinItem[],
  cloudAvailable = true,
  fetchedAt = Date.now()
): Promise<void> {
  await idbSet(KEY_CLOUD_RECYCLE_CACHE, { fetchedAt, items, cloudAvailable });
}

export async function loadCloudDetailCacheMap(): Promise<Record<string, AssyRecord>> {
  const cached =
    (await idbGet<Record<string, AssyRecord>>(KEY_CLOUD_DETAIL_CACHE)) ??
    (await idbGet<Record<string, AssyRecord>>(LEGACY_KEY_CLOUD_DETAIL_CACHE));
  if (!cached || typeof cached !== 'object' || Array.isArray(cached)) {
    return {};
  }
  const clean: Record<string, AssyRecord> = {};
  for (const [k, v] of Object.entries(cached)) {
    if (
      k !== '__proto__' &&
      k !== 'constructor' &&
      k !== 'prototype' &&
      v &&
      typeof v === 'object' &&
      typeof v.id === 'string' &&
      v.params &&
      typeof v.params === 'object'
    ) {
      clean[k] = v;
    }
  }
  return clean;
}

export async function loadCloudDetailVersionMap(): Promise<Record<string, string>> {
  const cached = await idbGet<Record<string, string>>(KEY_CLOUD_DETAIL_VERSIONS);
  if (!cached || typeof cached !== 'object' || Array.isArray(cached)) {
    return {};
  }
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(cached)) {
    if (
      k !== '__proto__' &&
      k !== 'constructor' &&
      k !== 'prototype' &&
      typeof v === 'string' &&
      v
    ) {
      clean[k] = v;
    }
  }
  return clean;
}

export function putCloudDetailCacheRecords(
  records: AssyRecord[],
  versionTagsById?: Record<string, string>
): Promise<void> {
  if (records.length === 0) return Promise.resolve();
  return enqueueDetailCacheOp(async () => {
    const [map, verMap] = await Promise.all([
      loadCloudDetailCacheMap(),
      loadCloudDetailVersionMap(),
    ]);
    let changed = false;
    records.forEach((rec) => {
      if (rec && !rec._isCatalogStub && typeof rec.id === 'string' && rec.id) {
        map[rec.id] = rec;
        const tag = versionTagsById?.[rec.id] || rec.updatedAt || '';
        if (tag) verMap[rec.id] = tag;
        changed = true;
      }
    });
    if (!changed) return;

    const keys = Object.keys(map);
    if (keys.length > MAX_DETAIL_CACHE_RECORDS) {
      const sorted = keys.sort((a, b) =>
        (map[b]?.updatedAt || '').localeCompare(map[a]?.updatedAt || '')
      );
      const trimmed: Record<string, AssyRecord> = {};
      const trimmedVer: Record<string, string> = {};
      for (let i = 0; i < MAX_DETAIL_CACHE_RECORDS; i += 1) {
        const k = sorted[i];
        trimmed[k] = map[k];
        if (verMap[k]) trimmedVer[k] = verMap[k];
      }
      await Promise.all([
        idbSet(KEY_CLOUD_DETAIL_CACHE, trimmed),
        idbSet(KEY_CLOUD_DETAIL_VERSIONS, trimmedVer),
      ]);
      return;
    }

    await Promise.all([
      idbSet(KEY_CLOUD_DETAIL_CACHE, map),
      idbSet(KEY_CLOUD_DETAIL_VERSIONS, verMap),
    ]);
  });
}

export function deleteCloudDetailCacheIds(ids: string[]): Promise<void> {
  if (ids.length === 0) return Promise.resolve();
  return enqueueDetailCacheOp(async () => {
    const [map, verMap] = await Promise.all([
      loadCloudDetailCacheMap(),
      loadCloudDetailVersionMap(),
    ]);
    let changed = false;
    ids.forEach((id) => {
      if (id in map) {
        delete map[id];
        changed = true;
      }
      if (id in verMap) {
        delete verMap[id];
        changed = true;
      }
    });
    if (changed) {
      await Promise.all([
        idbSet(KEY_CLOUD_DETAIL_CACHE, map),
        idbSet(KEY_CLOUD_DETAIL_VERSIONS, verMap),
      ]);
    }
  });
}

export function clearCloudDetailCache(): Promise<void> {
  return enqueueDetailCacheOp(async () => {
    await Promise.all([
      idbDelete(KEY_CLOUD_DETAIL_CACHE),
      idbDelete(KEY_CLOUD_DETAIL_VERSIONS),
    ]);
  });
}

// Cross-tab BroadcastChannel sync so multiple open tabs share fresh cloud data with 0 extra reads
export type CrossTabSyncMessage =
  | { type: 'master_updated'; fetchedAt: number }
  | { type: 'catalog_updated'; revision: string; shardCount: number }
  | { type: 'history_updated'; fetchedAt: number }
  | { type: 'recycle_updated'; fetchedAt: number };

const BROADCAST_CHANNEL_NAME = `wh_umh_cloud_sync_v1_${CLOUD_CACHE_SCOPE}`;
let sharedBroadcastChannel: BroadcastChannel | null = null;

function getBroadcastChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (!sharedBroadcastChannel) {
    try {
      sharedBroadcastChannel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    } catch {
      return null;
    }
  }
  return sharedBroadcastChannel;
}

export function broadcastCloudSyncEvent(msg: CrossTabSyncMessage): void {
  try {
    getBroadcastChannel()?.postMessage(msg);
  } catch {
    // Ignore channel errors
  }
}

export function subscribeCrossTabCloudSync(
  handler: (msg: CrossTabSyncMessage) => void
): () => void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return () => undefined;
  }
  let ch: BroadcastChannel | null = null;
  try {
    ch = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    ch.onmessage = (ev: MessageEvent<CrossTabSyncMessage>) => {
      if (ev?.data && typeof ev.data.type === 'string') {
        handler(ev.data);
      }
    };
  } catch {
    return () => undefined;
  }
  return () => {
    try {
      ch?.close();
    } catch {
      // ignore
    }
  };
}


