import { User } from 'firebase/auth';
import {
  DocumentData,
  Query,
  QueryDocumentSnapshot,
  QuerySnapshot,
  Timestamp,
  collection,
  deleteDoc,
  deleteField,
  doc,
  documentId,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { upgradeLegacyCotMatrix, upgradeDifficultyMatrix } from '../data/cotMasterV2';
import { upgradeVoMatrix } from '../data/voMaster';
import { PROCESS_META, upgradeAssemblyStdParams } from '../data/defaultStdDb';
import { calculateUmh, getAllowSecForMode } from '../engine/umhCalculator';
import {
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
  OperationType,
  db,
  getLegacyDefaultDb,
  handleFirestoreError,
} from '../lib/firebase';
import {
  AssyCatalogEntry,
  AssyRecord,
  AutoCutItem,
  FeederItem,
  MasterChangeCategory,
  MasterChangeDiffItem,
  MasterChangeHistoryEntry,
  MasterChangeSource,
  ProcessResult,
  RecycleBinItem,
  RecycleBinItemType,
  RecycleBinOriginalCollection,
  RefreshHistoryEntry,
  StdDatabase,
} from '../types/umh';
import firestoreRulesSource from '../../firestore.rules?raw';

export const FIRESTORE_RULES_SOURCE = firestoreRulesSource;
export const SHARED_MASTER_DOC_ID = 'shared';
export const ASSY_PAGE_SIZE = 33;

export interface CloudActor {
  uid: string;
  name: string;
  email?: string;
}

export interface DuplicateAssyMatch {
  id: string;
  assyNo: string;
  customer: string;
  createdByName?: string;
  updatedAt: string;
}

export interface AssyPageResult {
  records: AssyRecord[];
  firstDoc: QueryDocumentSnapshot<DocumentData> | null;
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

export function getGoogleUserDisplayName(user: User | null | undefined): string {
  if (!user) return '';
  return (user.displayName || user.email || 'User').trim().slice(0, 120);
}

export function toCloudActor(user: User): CloudActor {
  return {
    uid: user.uid,
    name: getGoogleUserDisplayName(user) || 'User',
    email: (user.email || '').trim().slice(0, 254) || undefined,
  };
}

export function normalizeAssyNo(assyNo: string): string {
  return assyNo.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 120);
}

function isPermissionDeniedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('Missing or insufficient permissions') ||
    msg.includes('permission-denied') ||
    msg.includes('PERMISSION_DENIED')
  );
}

export function isRecycleBinPermissionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  if (!isPermissionDeniedError(err)) return false;
  return msg.includes('recycleBin');
}

export function isOfflineOrNetworkError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('client is offline') ||
    msg.includes('could not reach cloud firestore backend') ||
    msg.includes('network-request-failed') ||
    msg.includes('err_network') ||
    msg.includes('failed to fetch') ||
    msg.includes('unavailable')
  );
}

export interface CloudUserProfile {
  uid: string;
  displayName?: string;
  email: string;
  photoURL?: string;
  lastPicName?: string;
  pendingMasterSync: boolean;
}

export interface CloudMasterConfig {
  stdDb: StdDatabase;
  autoCutList: AutoCutItem[];
  feederList: FeederItem[];
  pendingMasterSync?: boolean;
  updatedByName?: string;
  catalogRevision?: string;
  catalogReady?: boolean;
  catalogShardCount?: number;
}

export const CATALOG_SHARD_SIZE = 600;
const MAX_CATALOG_SHARD_BYTES = 700_000; // Safe ceiling well below Firestore's 1 MiB document limit
const MAX_BATCH_OPS = 150;
const MAX_BATCH_BYTES = 3_500_000; // Safe ceiling well below Firestore's 10 MiB WriteBatch request limit
const FETCH_BY_IDS_CONCURRENCY = 4;
const FULL_SCAN_PAGE_SIZE = 100;
const WORKSPACE_INIT_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours per browser per project/user
const sessionInitializedUserUids = new Set<string>();
const inFlightMasterFetch = new Map<string, Promise<CloudMasterConfig | null>>();
let inFlightCatalogFetch: Promise<AssyCatalogEntry[]> | null = null;
let inFlightHistoryFetch: Promise<{
  refreshHistory: RefreshHistoryEntry[];
  masterChangeHistory: MasterChangeHistoryEntry[];
}> | null = null;
let inFlightRecycleFetch: Promise<{
  items: RecycleBinItem[];
  cloudAvailable: boolean;
}> | null = null;

function isNotFoundFirestoreError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '').toLowerCase()
      : '';
  return (
    code === 'not-found' ||
    msg.includes('no document to update') ||
    msg.includes('not-found') ||
    msg.includes('not_found')
  );
}

export const MAX_DOC_BYTES = 860_000; // Safe ceiling below Firestore's 1 MiB document limit

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableFirestoreError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  if (
    msg.includes('permission-denied') ||
    msg.includes('permission_denied') ||
    msg.includes('missing or insufficient permissions') ||
    msg.includes('invalid-argument') ||
    msg.includes('unauthenticated') ||
    msg.includes('free daily read units') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded')
  ) {
    return false;
  }
  return (
    msg.includes('aborted') ||
    msg.includes('unavailable') ||
    msg.includes('deadline-exceeded') ||
    msg.includes('deadline exceeded') ||
    msg.includes('internal') ||
    msg.includes('contention') ||
    msg.includes('network-request-failed') ||
    msg.includes('failed to fetch') ||
    msg.includes('too many requests')
  );
}

export async function withFirestoreRetry<T>(
  operation: () => Promise<T>,
  maxAttempts = 4
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      if (attempt >= maxAttempts - 1 || !isRetryableFirestoreError(err)) {
        throw err;
      }
      const backoff = 180 * Math.pow(2, attempt) + Math.floor(Math.random() * 140);
      await sleepMs(backoff);
    }
  }
  throw lastError;
}

async function runWithConcurrencyLimit<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const idx = cursor;
        cursor += 1;
        if (idx >= items.length) break;
        results[idx] = await worker(items[idx], idx);
      }
    })
  );
  return results;
}

export interface SizedBatchOp {
  bytes: number;
  apply: (batch: ReturnType<typeof writeBatch>) => void;
}

export async function commitOpsInSafeBatches(ops: SizedBatchOp[]): Promise<void> {
  if (ops.length === 0) return;
  let idx = 0;
  let batchCount = 0;
  while (idx < ops.length) {
    const chunk: SizedBatchOp[] = [];
    let chunkBytes = 0;
    while (idx < ops.length) {
      const next = ops[idx];
      const opBytes = Math.max(256, next.bytes);
      if (
        chunk.length > 0 &&
        (chunk.length >= MAX_BATCH_OPS || chunkBytes + opBytes > MAX_BATCH_BYTES)
      ) {
        break;
      }
      chunk.push(next);
      chunkBytes += opBytes;
      idx += 1;
    }
    await withFirestoreRetry(async () => {
      const batch = writeBatch(db);
      for (const op of chunk) {
        op.apply(batch);
      }
      await batch.commit();
    });
    batchCount += 1;
    if (idx < ops.length && batchCount > 0) {
      await sleepMs(40);
    }
  }
}

function compactRefreshDiffsForCloud(
  rawDiffs: RefreshHistoryEntry['affectedDiffs']
): unknown[] {
  const safeList = Array.isArray(rawDiffs) ? rawDiffs.slice(0, 500) : [];
  let cleaned = cleanForFirestore(safeList) as unknown as Array<Record<string, unknown>>;
  if (estimateUtf8Bytes(cleaned) <= MAX_DOC_BYTES - 30_000) {
    return cleaned;
  }

  // Tier 1: drop verbose per-substep diffs while keeping all per-process totals & summary metrics
  cleaned = cleaned.map((diff) => {
    const procDiffs = Array.isArray(diff.processDiffs)
      ? (diff.processDiffs as Array<Record<string, unknown>>).map((pd) => {
          const { subStepDiffs: _omitSub, ...restPd } = pd;
          return restPd;
        })
      : [];
    return { ...diff, processDiffs: procDiffs };
  });
  if (estimateUtf8Bytes(cleaned) <= MAX_DOC_BYTES - 30_000) {
    return cleaned;
  }

  // Tier 2: drop processDiffs details, preserve assy-level before/after base & allow totals
  cleaned = cleaned.map((diff) => ({
    ...diff,
    processDiffs: [],
  }));
  if (estimateUtf8Bytes(cleaned) <= MAX_DOC_BYTES - 30_000) {
    return cleaned;
  }

  // Tier 3: trim list length so document strictly stays below 1 MiB
  const out: Array<Record<string, unknown>> = [];
  let bytes = 4096;
  for (const item of cleaned) {
    const itemBytes = estimateUtf8Bytes(item) + 16;
    if (bytes + itemBytes > MAX_DOC_BYTES - 30_000) break;
    out.push(item);
    bytes += itemBytes;
  }
  return out;
}

function compactMasterChangesForCloud(
  changes: MasterChangeDiffItem[]
): MasterChangeDiffItem[] {
  const safeList = Array.isArray(changes) ? changes.slice(0, 500) : [];
  const cleaned = cleanForFirestore(safeList);
  if (estimateUtf8Bytes(cleaned) <= MAX_DOC_BYTES - 40_000) {
    return cleaned;
  }
  const out: MasterChangeDiffItem[] = [];
  let bytes = 8192;
  for (const item of cleaned) {
    const b = estimateUtf8Bytes(item) + 16;
    if (bytes + b > MAX_DOC_BYTES - 40_000) break;
    out.push(item);
    bytes += b;
  }
  return out;
}

export function sanitizeIdPart(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_');
  return cleaned || `item_${Date.now()}`;
}

export function toSharedDocId(rawId: string, prefix = 'doc'): string {
  const clean = sanitizeIdPart(rawId).slice(0, 128);
  if (clean && clean !== 'item_') return clean;
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`.slice(0, 128);
}

export function createLocalRecycleId(prefix = 'bin'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

function matrixToMap(matrix: number[][]): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  matrix.forEach((row, idx) => {
    out[String(idx)] = row.map((v) => (Number.isFinite(v) ? v : 0));
  });
  return out;
}

export function mapToMatrix(
  mapVal: Record<string, number[]> | undefined,
  fallback: number[][]
): number[][] {
  if (!mapVal || typeof mapVal !== 'object') return structuredClone(fallback);
  const keys = Object.keys(mapVal)
    .filter((k) => /^\d+$/.test(k))
    .sort((a, b) => Number(a) - Number(b));
  if (keys.length === 0) return structuredClone(fallback);
  return keys.map((k) =>
    Array.isArray(mapVal[k]) ? mapVal[k].map((n) => Number(n) || 0) : []
  );
}

export function cleanForFirestore<T>(val: T): T {
  if (val === null || typeof val === 'string' || typeof val === 'boolean') {
    return val;
  }
  if (typeof val === 'number') {
    return (Number.isFinite(val) ? val : 0) as unknown as T;
  }
  if (Array.isArray(val)) {
    return val
      .filter((item) => item !== undefined)
      .map((item) => cleanForFirestore(item)) as unknown as T;
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = cleanForFirestore(v);
      }
    }
    return out as T;
  }
  return val;
}

export function estimateUtf8Bytes(obj: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(obj)).length;
  } catch {
    return 0;
  }
}

function tsToIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string' && val) {
    return val;
  }
  return new Date().toISOString();
}

export function hydrateAssyRecordFromDoc(
  docId: string,
  d: Record<string, unknown>,
  recalcContext?: {
    stdDb: StdDatabase;
    autoCutList: AutoCutItem[];
    feederList: FeederItem[];
  }
): AssyRecord {
  const baseRec: AssyRecord = {
    id: String(d.id || docId),
    createdAt: tsToIso(d.createdAt),
    updatedAt: tsToIso(d.updatedAt),
    createdByUid: typeof d.createdByUid === 'string' ? d.createdByUid : undefined,
    createdByName: typeof d.createdByName === 'string' ? d.createdByName : undefined,
    createdByEmail: typeof d.createdByEmail === 'string' ? d.createdByEmail : undefined,
    updatedByUid: typeof d.updatedByUid === 'string' ? d.updatedByUid : undefined,
    updatedByName: typeof d.updatedByName === 'string' ? d.updatedByName : undefined,
    updatedByEmail: typeof d.updatedByEmail === 'string' ? d.updatedByEmail : undefined,
    params: d.params as AssyRecord['params'],
    assemblyComponents: d.assemblyComponents as AssyRecord['assemblyComponents'],
    partList: Array.isArray(d.partList) ? (d.partList as AssyRecord['partList']) : [],
    ppcsList: Array.isArray(d.ppcsList) ? (d.ppcsList as AssyRecord['ppcsList']) : [],
    assemblyCotList: Array.isArray(d.assemblyCotList)
      ? (d.assemblyCotList as AssyRecord['assemblyCotList'])
      : [],
    terminalRatios: (d.terminalRatios as AssyRecord['terminalRatios']) || {},
    calculation: d.calculation as AssyRecord['calculation'],
  };

  if (
    recalcContext &&
    (!baseRec.calculation ||
      !Array.isArray(baseRec.calculation.processes) ||
      baseRec.calculation.processes.length === 0)
  ) {
    baseRec.calculation = calculateUmh(
      baseRec,
      recalcContext.stdDb,
      recalcContext.autoCutList,
      recalcContext.feederList
    );
  }

  return baseRec;
}

function compactAssyRecordPayload(record: AssyRecord): Record<string, unknown> {
  const calculationPayload: Record<string, unknown> = cleanForFirestore(
    record.calculation
  ) as unknown as Record<string, unknown>;

  const payload: Record<string, unknown> = {
    id: record.id,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...(record.createdByUid ? { createdByUid: record.createdByUid } : {}),
    ...(record.createdByName ? { createdByName: record.createdByName } : {}),
    ...(record.createdByEmail ? { createdByEmail: record.createdByEmail } : {}),
    ...(record.updatedByUid ? { updatedByUid: record.updatedByUid } : {}),
    ...(record.updatedByName ? { updatedByName: record.updatedByName } : {}),
    ...(record.updatedByEmail ? { updatedByEmail: record.updatedByEmail } : {}),
    params: cleanForFirestore({
      ...record.params,
      assyNo: (record.params.assyNo || '').trim().slice(0, 120) || 'ASSY',
      customer: (record.params.customer || '').trim().slice(0, 120),
    }),
    assemblyComponents: cleanForFirestore(record.assemblyComponents),
    partList: cleanForFirestore(record.partList.slice(0, 2000)),
    ppcsList: cleanForFirestore(record.ppcsList.slice(0, 5000)),
    assemblyCotList: cleanForFirestore(record.assemblyCotList.slice(0, 1500)),
    terminalRatios: cleanForFirestore(record.terminalRatios),
    calculation: calculationPayload,
  };

  if (estimateUtf8Bytes(payload) > MAX_DOC_BYTES - 40_000) {
    const { smv: _omitSmv, ...regOnly } = calculationPayload;
    payload.calculation = regOnly;
  }
  if (estimateUtf8Bytes(payload) > MAX_DOC_BYTES - 40_000) {
    payload.calculation = {
      lotMetrics: record.calculation.lotMetrics,
      rawTotalBaseSec: record.calculation.rawTotalBaseSec,
      totalBaseSec: record.calculation.totalBaseSec,
      totalAllowByProcessSec: record.calculation.totalAllowByProcessSec,
      totalAllowByFinalSec: record.calculation.totalAllowByFinalSec,
      twistBundlesCount: record.calculation.twistBundlesCount,
      autoCutCandidateTerminals: record.calculation.autoCutCandidateTerminals,
      processes: [],
      _compact: true,
    };
  }
  return payload;
}

export function buildAssyPayloadFields(
  actor: CloudActor,
  record: AssyRecord,
  docId: string,
  existingDocData?: Record<string, unknown>
) {
  const assyNo = (record.params.assyNo || '').trim().slice(0, 120) || 'ASSY';
  const assyNoNormalized = normalizeAssyNo(assyNo) || 'assy';
  const customer = (record.params.customer || '').trim().slice(0, 120);

  const calculationPayload: Record<string, unknown> = cleanForFirestore(
    record.calculation
  ) as unknown as Record<string, unknown>;

  const existingCreatedByUid =
    typeof existingDocData?.createdByUid === 'string' && existingDocData.createdByUid
      ? existingDocData.createdByUid
      : undefined;
  const existingCreatedByName =
    typeof existingDocData?.createdByName === 'string' && existingDocData.createdByName
      ? existingDocData.createdByName
      : record.createdByName;
  const existingCreatedByEmail =
    typeof existingDocData?.createdByEmail === 'string' && existingDocData.createdByEmail
      ? existingDocData.createdByEmail
      : record.createdByEmail;

  // On create (no existingDocData), createdByUid MUST match actor.uid to satisfy Firestore create rules,
  // while createdByName/Email can still preserve original attribution (e.g. recycle-bin restore).
  const createdByUid = sanitizeIdPart(existingCreatedByUid || actor.uid).slice(0, 128);
  const createdByName = (existingCreatedByName || actor.name || 'User').trim().slice(0, 120);
  const createdByEmail = (existingCreatedByEmail || actor.email || '').trim().slice(0, 254);

  const updatedByUid = sanitizeIdPart(actor.uid).slice(0, 128);
  const updatedByName = (actor.name || 'User').trim().slice(0, 120);
  const updatedByEmail = (actor.email || '').trim().slice(0, 254);

  const payload: Record<string, unknown> = {
    id: docId,
    ownerId: actor.uid,
    assyNo,
    assyNoNormalized,
    customer,
    createdByUid,
    createdByName,
    ...(createdByEmail ? { createdByEmail } : {}),
    updatedByUid,
    updatedByName,
    ...(updatedByEmail ? { updatedByEmail } : {}),
    params: cleanForFirestore({
      ...record.params,
      assyNo,
      customer,
    }),
    assemblyComponents: cleanForFirestore(record.assemblyComponents),
    partList: cleanForFirestore(record.partList.slice(0, 2000)),
    ppcsList: cleanForFirestore(record.ppcsList.slice(0, 5000)),
    assemblyCotList: cleanForFirestore(record.assemblyCotList.slice(0, 1500)),
    terminalRatios: cleanForFirestore(record.terminalRatios),
    calculation: calculationPayload,
  };

  if (estimateUtf8Bytes(payload) > MAX_DOC_BYTES) {
    const { smv: _omitSmv, ...regOnly } = calculationPayload;
    payload.calculation = regOnly;
  }
  if (estimateUtf8Bytes(payload) > MAX_DOC_BYTES) {
    payload.calculation = {
      lotMetrics: record.calculation.lotMetrics,
      rawTotalBaseSec: record.calculation.rawTotalBaseSec,
      totalBaseSec: record.calculation.totalBaseSec,
      totalAllowByProcessSec: record.calculation.totalAllowByProcessSec,
      totalAllowByFinalSec: record.calculation.totalAllowByFinalSec,
      twistBundlesCount: record.calculation.twistBundlesCount,
      autoCutCandidateTerminals: record.calculation.autoCutCandidateTerminals,
      processes: [],
      _compact: true,
    };
  }

  return payload;
}

function buildRecycleBinFirestoreDoc(uid: string, item: RecycleBinItem, docBinId: string) {
  const allowedTypes: RecycleBinItemType[] = [
    'assy_record',
    'refresh_history',
    'auto_cut_item',
    'feeder_item',
  ];
  const allowedCols: RecycleBinOriginalCollection[] = [
    'assyRecords',
    'refreshHistory',
    'masterConfigs',
  ];
  const itemType: RecycleBinItemType = allowedTypes.includes(item.itemType)
    ? item.itemType
    : 'assy_record';
  const originalCollection: RecycleBinOriginalCollection = allowedCols.includes(
    item.originalCollection
  )
    ? item.originalCollection
    : 'assyRecords';

  const originalId = sanitizeIdPart(item.originalId || item.id).slice(0, 128);
  const title = (item.title || 'Item').trim().slice(0, 160) || 'Item';
  const subtitle = (item.subtitle || '').trim().slice(0, 240);
  let cleanedPayload = cleanForFirestore(item.payload || {}) as Record<string, unknown>;

  if (estimateUtf8Bytes(cleanedPayload) > MAX_DOC_BYTES - 25_000) {
    if (itemType === 'refresh_history' && Array.isArray(cleanedPayload.affectedDiffs)) {
      cleanedPayload = {
        ...cleanedPayload,
        affectedDiffs: compactRefreshDiffsForCloud(
          cleanedPayload.affectedDiffs as RefreshHistoryEntry['affectedDiffs']
        ),
      };
    } else if (itemType === 'assy_record') {
      const calc = (cleanedPayload.calculation as Record<string, unknown> | undefined) || {};
      cleanedPayload = {
        ...cleanedPayload,
        calculation: {
          lotMetrics: calc.lotMetrics ?? null,
          rawTotalBaseSec: calc.rawTotalBaseSec ?? 0,
          totalBaseSec: calc.totalBaseSec ?? 0,
          totalAllowByProcessSec: calc.totalAllowByProcessSec ?? 0,
          totalAllowByFinalSec: calc.totalAllowByFinalSec ?? 0,
          twistBundlesCount: calc.twistBundlesCount ?? 0,
          autoCutCandidateTerminals: calc.autoCutCandidateTerminals ?? [],
          processes: [],
          _compact: true,
        },
      };
      if (estimateUtf8Bytes(cleanedPayload) > MAX_DOC_BYTES - 25_000) {
        cleanedPayload = {
          ...cleanedPayload,
          ppcsList: Array.isArray(cleanedPayload.ppcsList)
            ? cleanedPayload.ppcsList.slice(0, 1500)
            : [],
          partList: Array.isArray(cleanedPayload.partList)
            ? cleanedPayload.partList.slice(0, 800)
            : [],
        };
      }
    }
  }

  return {
    id: docBinId,
    ownerId: uid,
    itemType,
    originalCollection,
    originalId,
    title,
    subtitle,
    payload: cleanedPayload,
    deletedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
  };
}

export function buildRecycleBinItemFromAssy(record: AssyRecord): RecycleBinItem {
  const allowSec = getAllowSecForMode(
    record.params.allowanceMode,
    record.calculation.totalBaseSec,
    record.calculation.totalAllowByProcessSec,
    record.calculation.totalAllowByFinalSec
  );
  const allowHr = (allowSec / 3600).toFixed(4);
  return {
    id: createLocalRecycleId('bin_assy'),
    itemType: 'assy_record',
    originalCollection: 'assyRecords',
    originalId: sanitizeIdPart(record.id).slice(0, 128),
    title: (record.params.assyNo || 'ASSY').trim().slice(0, 160) || 'ASSY',
    subtitle: `${record.params.customer || '-'} · ${record.params.masterCct} CCT · REG ${allowHr} hr (${allowSec.toFixed(2)}s)`.slice(
      0,
      240
    ),
    deletedAt: new Date().toISOString(),
    payload: compactAssyRecordPayload(record),
  };
}

export function buildRecycleBinItemFromHistory(entry: RefreshHistoryEntry): RecycleBinItem {
  return {
    id: createLocalRecycleId('bin_hist'),
    itemType: 'refresh_history',
    originalCollection: 'refreshHistory',
    originalId: sanitizeIdPart(entry.id).slice(0, 128),
    title: `Refresh UMH · PIC ${entry.responsibleName || 'PIC'}`.slice(0, 160),
    subtitle: `${entry.affectedAssyCount}/${entry.totalSelectedCount} Assy terdampak · ${entry.refreshedAt.slice(0, 19).replace('T', ' ')}`.slice(
      0,
      240
    ),
    deletedAt: new Date().toISOString(),
    payload: cleanForFirestore({
      id: entry.id,
      refreshedAt: entry.refreshedAt,
      responsibleName: entry.responsibleName,
      totalSelectedCount: entry.totalSelectedCount,
      affectedAssyCount: entry.affectedAssyCount,
      unaffectedAssyCount: entry.unaffectedAssyCount,
      affectedDiffs: compactRefreshDiffsForCloud(entry.affectedDiffs),
    }) as unknown as Record<string, unknown>,
  };
}

export function buildRecycleBinItemFromAutoCut(item: AutoCutItem): RecycleBinItem {
  return {
    id: createLocalRecycleId('bin_ac'),
    itemType: 'auto_cut_item',
    originalCollection: 'masterConfigs',
    originalId: sanitizeIdPart(item.id).slice(0, 128),
    title: (item.terminal || 'Terminal').trim().slice(0, 160) || 'Terminal',
    subtitle: `Auto Cutting List · Customer: ${item.customer || 'All'}`.slice(0, 240),
    deletedAt: new Date().toISOString(),
    payload: cleanForFirestore(item) as unknown as Record<string, unknown>,
  };
}

export function buildRecycleBinItemFromFeeder(item: FeederItem): RecycleBinItem {
  return {
    id: createLocalRecycleId('bin_fd'),
    itemType: 'feeder_item',
    originalCollection: 'masterConfigs',
    originalId: sanitizeIdPart(item.id).slice(0, 128),
    title: (item.seal || 'Wire Seal').trim().slice(0, 160) || 'Wire Seal',
    subtitle: 'Feeder List (Wire Seal)'.slice(0, 240),
    deletedAt: new Date().toISOString(),
    payload: cleanForFirestore(item) as unknown as Record<string, unknown>,
  };
}

export async function initializeCloudWorkspace(
  user: User,
  localState: {
    stdDb: StdDatabase;
    autoCutList: AutoCutItem[];
    feederList: FeederItem[];
    records: AssyRecord[];
    refreshHistory: RefreshHistoryEntry[];
    recycleBin: RecycleBinItem[];
    lastPicName: string;
    pendingMasterSync: boolean;
  },
  options?: { skipIfCached?: boolean }
): Promise<{ recycleBinCloudAvailable: boolean; masterConfig?: CloudMasterConfig | null }> {
  const actor = toCloudActor(user);
  const uid = actor.uid;
  const userPath = `users/${uid}`;
  const sharedMasterPath = `masterConfigs/${SHARED_MASTER_DOC_ID}`;
  let recycleBinCloudAvailable = true;

  // 1. Check 24-hour persistent localStorage stamp so repeated F5 reloads / new tabs incur 0 init reads!
  const initCacheKey = `wh_ws_init_v2_${FIREBASE_PROJECT_ID}_${FIRESTORE_DATABASE_ID}_${uid}`;
  const alreadyInitializedInBrowser = (() => {
    if (sessionInitializedUserUids.has(uid)) return true;
    try {
      const ts = Number(window.localStorage?.getItem(initCacheKey) || '0');
      return ts > 0 && Date.now() - ts < WORKSPACE_INIT_TTL_MS;
    } catch {
      return false;
    }
  })();

  if (alreadyInitializedInBrowser && options?.skipIfCached !== false) {
    sessionInitializedUserUids.add(uid);
    return { recycleBinCloudAvailable: true };
  }

  if (!alreadyInitializedInBrowser) {
    try {
      const userRef = doc(db, 'users', uid);
      const userSnap = await getDoc(userRef);
      const displayName = (user.displayName || '').slice(0, 120);
      const email = (user.email || 'user@example.com').slice(0, 254);
      const photoURL = (user.photoURL || '').slice(0, 1000);
      const lastPicName = (actor.name || localState.lastPicName || '').slice(0, 120);

      if (!userSnap.exists()) {
        await setDoc(userRef, {
          uid,
          email,
          ...(displayName ? { displayName } : {}),
          ...(photoURL ? { photoURL } : {}),
          ...(lastPicName ? { lastPicName } : {}),
          pendingMasterSync: localState.pendingMasterSync,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const existingUser = userSnap.data() as Record<string, unknown>;
        const needsUserUpdate =
          existingUser.email !== email ||
          (displayName && existingUser.displayName !== displayName) ||
          (lastPicName && existingUser.lastPicName !== lastPicName);
        if (needsUserUpdate) {
          await updateDoc(userRef, {
            email,
            ...(displayName ? { displayName } : {}),
            ...(photoURL ? { photoURL } : {}),
            ...(lastPicName ? { lastPicName } : {}),
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, userPath);
    }
  }

  // 2. Ensure shared master config (`masterConfigs/shared`) exists.
  //    Return the parsed doc so the caller reuses it immediately without a duplicate getDoc!
  let masterAlreadyInitialized = false;
  let loadedMasterConfig: CloudMasterConfig | null = null;
  try {
    const sharedMasterRef = doc(db, 'masterConfigs', SHARED_MASTER_DOC_ID);
    const sharedMasterSnap = await getDoc(sharedMasterRef);

    if (sharedMasterSnap.exists()) {
      masterAlreadyInitialized = true;
      loadedMasterConfig = parseMasterConfigDoc(
        sharedMasterSnap.data() as Record<string, unknown>,
        localState.stdDb
      );
    } else {
      let legacyData: Record<string, unknown> | null = null;
      try {
        const legacySnap = await getDoc(doc(db, 'masterConfigs', uid));
        if (legacySnap.exists()) {
          legacyData = legacySnap.data() as Record<string, unknown>;
        }
      } catch {
        // Ignore if legacy doc doesn't exist in current DB
      }
      if (!legacyData) {
        const legacyDb = getLegacyDefaultDb();
        if (legacyDb) {
          try {
            const defaultLegacySnap = await getDoc(doc(legacyDb, 'masterConfigs', uid));
            if (defaultLegacySnap.exists()) {
              legacyData = defaultLegacySnap.data() as Record<string, unknown>;
            }
          } catch {
            // Ignore if legacy (default) DB is inaccessible or empty
          }
        }
      }

      const seedStdParams =
        legacyData && Array.isArray(legacyData.params)
          ? upgradeAssemblyStdParams(legacyData.params)
          : localState.stdDb.params;
      const seedAc = legacyData
        ? mapToMatrix(legacyData.acMatrixMap as Record<string, number[]> | undefined, localState.stdDb.acMatrix)
        : localState.stdDb.acMatrix;
      const seedSa = legacyData
        ? mapToMatrix(legacyData.saMatrixMap as Record<string, number[]> | undefined, localState.stdDb.saMatrix)
        : localState.stdDb.saMatrix;
      const seedMc = legacyData
        ? mapToMatrix(legacyData.mcMatrixMap as Record<string, number[]> | undefined, localState.stdDb.mcMatrix)
        : localState.stdDb.mcMatrix;
      const seedCot = legacyData
        ? upgradeLegacyCotMatrix(
            mapToMatrix(legacyData.cotMatrixMap as Record<string, number[]> | undefined, localState.stdDb.cotMatrix)
          )
        : localState.stdDb.cotMatrix;
      const seedVo = legacyData
        ? upgradeVoMatrix(
            mapToMatrix(legacyData.voMatrixMap as Record<string, number[]> | undefined, localState.stdDb.voMatrix)
          )
        : localState.stdDb.voMatrix;
      const seedDiff = legacyData
        ? upgradeDifficultyMatrix(
            mapToMatrix(
              legacyData.difficultyMatrixMap as Record<string, number[]> | undefined,
              localState.stdDb.difficultyMatrix
            )
          )
        : localState.stdDb.difficultyMatrix;
      const seedAutoCut =
        legacyData && Array.isArray(legacyData.autoCutList)
          ? (legacyData.autoCutList as AutoCutItem[])
          : localState.autoCutList;
      const seedFeeder =
        legacyData && Array.isArray(legacyData.feederList)
          ? (legacyData.feederList as FeederItem[])
          : localState.feederList;

      await setDoc(sharedMasterRef, {
        ownerId: uid,
        updatedByUid: uid,
        updatedByName: actor.name,
        pendingMasterSync: Boolean(localState.pendingMasterSync),
        params: cleanForFirestore(seedStdParams.slice(0, 300)),
        acMatrixMap: matrixToMap(seedAc),
        saMatrixMap: matrixToMap(seedSa),
        mcMatrixMap: matrixToMap(seedMc),
        cotMatrixMap: matrixToMap(seedCot),
        voMatrixMap: matrixToMap(seedVo),
        difficultyMatrixMap: matrixToMap(seedDiff),
        autoCutList: cleanForFirestore(seedAutoCut.slice(0, 2000)),
        feederList: cleanForFirestore(seedFeeder.slice(0, 2000)),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, sharedMasterPath);
  }

  if (masterAlreadyInitialized) {
    sessionInitializedUserUids.add(uid);
    try {
      window.localStorage?.setItem(initCacheKey, String(Date.now()));
    } catch {
      // ignore
    }
    return { recycleBinCloudAvailable, masterConfig: loadedMasterConfig };
  }

  // 3. Only on first-time workspace creation: probe shared `/recycleBin` availability
  try {
    await getDocs(query(collection(db, 'recycleBin'), limit(1)));
  } catch (probeErr) {
    if (isPermissionDeniedError(probeErr)) {
      recycleBinCloudAvailable = false;
    } else {
      handleFirestoreError(probeErr, OperationType.LIST, 'recycleBin');
    }
  }

  // 4. Remove any previously auto-seeded KHR sample doc, and seed Assy records only if collection is empty.
  //    Checks legacy `(default)` DB first (if user had real data saved there earlier), then falls back to localState.
  try {
    try {
      const sampleRef = doc(db, 'assyRecords', 'sample_khr55431');
      const sampleSnap = await getDoc(sampleRef);
      if (sampleSnap.exists()) {
        await deleteDoc(sampleRef);
      }
    } catch {
      // Ignore if sample doc doesn't exist
    }

    const anyAssySnap = await getDocs(query(collection(db, 'assyRecords'), limit(1)));
    if (anyAssySnap.empty) {
      const seedRecords: AssyRecord[] = [];
      const seenDocIds = new Set<string>();

      const legacyDb = getLegacyDefaultDb();
      if (legacyDb) {
        try {
          const legacyAssySnap = await getDocs(
            query(collection(legacyDb, 'assyRecords'), where('ownerId', '==', uid))
          );
          legacyAssySnap.forEach((docSnap) => {
            if (docSnap.id === 'sample_khr55431') return;
            const hydrated = hydrateAssyRecordFromDoc(
              docSnap.id,
              docSnap.data() as Record<string, unknown>
            );
            if (!hydrated.params?._recycleBinMeta && hydrated.id !== 'sample_khr55431') {
              const docId = toSharedDocId(hydrated.id, 'assy');
              if (!seenDocIds.has(docId)) {
                seenDocIds.add(docId);
                seedRecords.push({ ...hydrated, id: docId });
              }
            }
          });
        } catch {
          // Ignore if legacy (default) DB is inaccessible or empty
        }
      }

      localState.records.forEach((rec) => {
        if (rec.id === 'sample_khr55431') return;
        const docId = toSharedDocId(rec.id, 'assy');
        if (!seenDocIds.has(docId)) {
          seenDocIds.add(docId);
          seedRecords.push(rec);
        }
      });

      for (const rec of seedRecords) {
        const docId = toSharedDocId(rec.id, 'assy');
        await setDoc(doc(db, 'assyRecords', docId), {
          ...buildAssyPayloadFields(actor, rec, docId),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'assyRecords');
  }

  // 5. Silently migrate prior `refreshHistory` from legacy `(default)` DB if shared history is empty
  try {
    const anyHistSnap = await getDocs(query(collection(db, 'refreshHistory'), limit(1)));
    if (anyHistSnap.empty) {
      const legacyDb = getLegacyDefaultDb();
      if (legacyDb) {
        const legacyHistSnap = await getDocs(
          query(collection(legacyDb, 'refreshHistory'), where('ownerId', '==', uid))
        );
        for (const docSnap of legacyHistSnap.docs) {
          const d = docSnap.data() as Record<string, unknown>;
          const docId = toSharedDocId(String(d.id || docSnap.id), 'hist');
          await setDoc(doc(db, 'refreshHistory', docId), {
            id: docId,
            ownerId: uid,
            refreshedAt: serverTimestamp(),
            responsibleName: String(d.responsibleName || actor.name || 'PIC').slice(0, 120),
            totalSelectedCount: Math.max(0, Math.min(1000, Number(d.totalSelectedCount) || 0)),
            affectedAssyCount: Math.max(0, Math.min(1000, Number(d.affectedAssyCount) || 0)),
            unaffectedAssyCount: Math.max(0, Math.min(1000, Number(d.unaffectedAssyCount) || 0)),
            affectedDiffs: Array.isArray(d.affectedDiffs)
              ? cleanForFirestore(d.affectedDiffs.slice(0, 500))
              : [],
            createdAt: serverTimestamp(),
          });
        }
      }
    }
  } catch {
    // Ignore if legacy (default) history cannot be read
  }

  sessionInitializedUserUids.add(uid);
  try {
    window.localStorage?.setItem(initCacheKey, String(Date.now()));
  } catch {
    // ignore
  }
  return { recycleBinCloudAvailable, masterConfig: loadedMasterConfig };
}

export function subscribeUserProfile(
  uid: string,
  onData: (profile: CloudUserProfile | null) => void,
  onError: (err: Error) => void
) {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const d = snap.data();
      onData({
        uid: String(d.uid || uid),
        displayName: typeof d.displayName === 'string' ? d.displayName : undefined,
        email: String(d.email || ''),
        photoURL: typeof d.photoURL === 'string' ? d.photoURL : undefined,
        lastPicName: typeof d.lastPicName === 'string' ? d.lastPicName : undefined,
        pendingMasterSync: Boolean(d.pendingMasterSync),
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (e) {
        onError(e as Error);
      }
    }
  );
}

export async function updateUserPreferencesInCloud(
  uid: string,
  updates: { pendingMasterSync?: boolean; lastPicName?: string }
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (typeof updates.pendingMasterSync === 'boolean') {
      payload.pendingMasterSync = updates.pendingMasterSync;
    }
    if (typeof updates.lastPicName === 'string') {
      payload.lastPicName = updates.lastPicName.slice(0, 120);
    }
    await updateDoc(doc(db, 'users', uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function parseMasterConfigDoc(
  d: Record<string, unknown>,
  fallbackStd: StdDatabase
): CloudMasterConfig {
  return {
    stdDb: {
      params: Array.isArray(d.params)
        ? upgradeAssemblyStdParams(d.params)
        : structuredClone(fallbackStd.params),
      acMatrix: mapToMatrix(d.acMatrixMap as Record<string, number[]> | undefined, fallbackStd.acMatrix),
      saMatrix: mapToMatrix(d.saMatrixMap as Record<string, number[]> | undefined, fallbackStd.saMatrix),
      mcMatrix: mapToMatrix(d.mcMatrixMap as Record<string, number[]> | undefined, fallbackStd.mcMatrix),
      cotMatrix: upgradeLegacyCotMatrix(
        mapToMatrix(d.cotMatrixMap as Record<string, number[]> | undefined, fallbackStd.cotMatrix)
      ),
      voMatrix: upgradeVoMatrix(
        mapToMatrix(d.voMatrixMap as Record<string, number[]> | undefined, fallbackStd.voMatrix)
      ),
      difficultyMatrix: upgradeDifficultyMatrix(
        mapToMatrix(
          d.difficultyMatrixMap as Record<string, number[]> | undefined,
          fallbackStd.difficultyMatrix
        )
      ),
    },
    autoCutList: Array.isArray(d.autoCutList) ? (d.autoCutList as AutoCutItem[]) : [],
    feederList: Array.isArray(d.feederList) ? (d.feederList as FeederItem[]) : [],
    pendingMasterSync:
      typeof d.pendingMasterSync === 'boolean' ? d.pendingMasterSync : undefined,
    updatedByName: typeof d.updatedByName === 'string' ? d.updatedByName : undefined,
    catalogRevision: typeof d.catalogRevision === 'string' ? d.catalogRevision : undefined,
    catalogReady: typeof d.catalogReady === 'boolean' ? d.catalogReady : undefined,
    catalogShardCount:
      typeof d.catalogShardCount === 'number' ? d.catalogShardCount : undefined,
  };
}

/**
 * Quota-optimal one-time fetch of `masterConfigs/shared` with in-flight deduplication.
 * Replaces always-on `onSnapshot` so 50 concurrent users don't get broadcast storms on every Assy save.
 */
export function fetchMasterConfigOnce(
  fallbackStd: StdDatabase
): Promise<CloudMasterConfig | null> {
  const key = SHARED_MASTER_DOC_ID;
  const existing = inFlightMasterFetch.get(key);
  if (existing) return existing;

  const path = `masterConfigs/${SHARED_MASTER_DOC_ID}`;
  const req = (async () => {
    try {
      const snap = await withFirestoreRetry(() =>
        getDoc(doc(db, 'masterConfigs', SHARED_MASTER_DOC_ID))
      );
      if (!snap.exists()) return null;
      return parseMasterConfigDoc(snap.data() as Record<string, unknown>, fallbackStd);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  })().finally(() => {
    inFlightMasterFetch.delete(key);
  });

  inFlightMasterFetch.set(key, req);
  return req;
}

export function subscribeMasterConfig(
  fallbackStd: StdDatabase,
  onData: (cfg: CloudMasterConfig | null) => void,
  onError: (err: Error) => void
) {
  const path = `masterConfigs/${SHARED_MASTER_DOC_ID}`;
  return onSnapshot(
    doc(db, 'masterConfigs', SHARED_MASTER_DOC_ID),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(parseMasterConfigDoc(snap.data() as Record<string, unknown>, fallbackStd));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (e) {
        onError(e as Error);
      }
    }
  );
}

let masterConfigWriteQueue: Promise<void> = Promise.resolve();

export function saveMasterConfigToCloud(
  actor: CloudActor,
  stdDb: StdDatabase,
  autoCutList: AutoCutItem[],
  feederList: FeederItem[],
  pendingMasterSync?: boolean
): Promise<void> {
  const path = `masterConfigs/${SHARED_MASTER_DOC_ID}`;
  const ref = doc(db, 'masterConfigs', SHARED_MASTER_DOC_ID);
  const bodyFull: Record<string, unknown> = {
    params: cleanForFirestore(stdDb.params.slice(0, 300)),
    acMatrixMap: matrixToMap(stdDb.acMatrix),
    saMatrixMap: matrixToMap(stdDb.saMatrix),
    mcMatrixMap: matrixToMap(stdDb.mcMatrix),
    cotMatrixMap: matrixToMap(stdDb.cotMatrix),
    voMatrixMap: matrixToMap(stdDb.voMatrix),
    difficultyMatrixMap: matrixToMap(stdDb.difficultyMatrix),
    autoCutList: cleanForFirestore(autoCutList.slice(0, 2000)),
    feederList: cleanForFirestore(feederList.slice(0, 2000)),
    updatedByUid: actor.uid,
    updatedByName: (actor.name || 'User').slice(0, 120),
    ...(typeof pendingMasterSync === 'boolean' ? { pendingMasterSync } : {}),
    updatedAt: serverTimestamp(),
  };

  const runWrite = async () => {
    try {
      const approxBytes = estimateUtf8Bytes(bodyFull);
      if (approxBytes > MAX_DOC_BYTES) {
        throw new Error(
          `Ukuran Master Config (${Math.round(approxBytes / 1024)} KB) melebihi batas aman dokumen Firestore.`
        );
      }
      // Direct updateDoc saves reading the entire 200KB+ masterConfigs/shared document on every save;
      // falls back to setDoc only if the document doesn't exist yet.
      await withFirestoreRetry(async () => {
        try {
          await updateDoc(ref, {
            ...bodyFull,
            processDiscs: deleteField(),
            settingWireMatrixMap: deleteField(),
          });
        } catch (updateErr) {
          if (!isNotFoundFirestoreError(updateErr)) {
            throw updateErr;
          }
          await setDoc(ref, {
            ownerId: actor.uid,
            ...bodyFull,
            createdAt: serverTimestamp(),
          });
        }
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const nextOp = masterConfigWriteQueue.then(runWrite, runWrite);
  masterConfigWriteQueue = nextOp.catch(() => undefined);
  return nextOp;
}

export async function updateSharedPendingMasterSyncInCloud(
  actor: CloudActor,
  pendingMasterSync: boolean
): Promise<void> {
  const path = `masterConfigs/${SHARED_MASTER_DOC_ID}`;
  try {
    const ref = doc(db, 'masterConfigs', SHARED_MASTER_DOC_ID);
    try {
      await updateDoc(ref, {
        pendingMasterSync,
        updatedByUid: actor.uid,
        updatedByName: (actor.name || 'User').slice(0, 120),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      if (isNotFoundFirestoreError(err)) return;
      throw err;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Server-side cursor-based pagination for `assyRecords` (fetches ONLY `pageSize` = 33 items per request).
 * Uses `orderBy('updatedAt', 'desc')` with `limit(pageSize + 1)` and optional `startAfter(cursor)`.
 */
export async function fetchAssyRecordsPage(options: {
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  pageSize?: number;
  stdDb?: StdDatabase;
  autoCutList?: AutoCutItem[];
  feederList?: FeederItem[];
}): Promise<AssyPageResult> {
  const pageSize = options.pageSize ?? ASSY_PAGE_SIZE;
  const recalcContext =
    options.stdDb && options.autoCutList && options.feederList
      ? {
          stdDb: options.stdDb,
          autoCutList: options.autoCutList,
          feederList: options.feederList,
        }
      : undefined;

  const activeRecords: AssyRecord[] = [];
  const activeSnaps: QueryDocumentSnapshot<DocumentData>[] = [];
  let currentCursor = options.cursor ?? null;
  let hasMore = false;
  let loopGuard = 0;

  try {
    while (activeRecords.length < pageSize && loopGuard < 5) {
      loopGuard += 1;
      const remaining = pageSize - activeRecords.length;
      const fetchLimit = remaining + 1;
      const q = currentCursor
        ? query(
            collection(db, 'assyRecords'),
            orderBy('updatedAt', 'desc'),
            startAfter(currentCursor),
            limit(fetchLimit)
          )
        : query(collection(db, 'assyRecords'), orderBy('updatedAt', 'desc'), limit(fetchLimit));

      const snap = await getDocs(q);
      if (snap.empty) {
        hasMore = false;
        break;
      }

      const docs = snap.docs;
      let exhaustedBatch = true;
      for (let i = 0; i < docs.length; i += 1) {
        const docSnap = docs[i];
        const data = docSnap.data() as Record<string, unknown>;
        const rec = hydrateAssyRecordFromDoc(docSnap.id, data, recalcContext);
        if (rec.params?._recycleBinMeta) {
          continue;
        }
        if (activeRecords.length < pageSize) {
          activeRecords.push(rec);
          activeSnaps.push(docSnap);
        } else {
          hasMore = true;
          exhaustedBatch = false;
          break;
        }
      }

      if (!exhaustedBatch) {
        break;
      }

      if (docs.length < fetchLimit) {
        hasMore = false;
        break;
      }

      currentCursor = docs[docs.length - 1];
      if (activeRecords.length >= pageSize) {
        // Need to know if there's at least 1 more active doc after this cursor
        hasMore = true;
        break;
      }
    }

    return {
      records: activeRecords,
      firstDoc: activeSnaps[0] ?? null,
      lastDoc: activeSnaps[activeSnaps.length - 1] ?? null,
      hasMore,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'assyRecords');
  }
}

/**
 * Fetches total document count in `assyRecords` from server without downloading all documents.
 */
export async function fetchAssyTotalCount(): Promise<number> {
  try {
    const snap = await getCountFromServer(collection(db, 'assyRecords'));
    return snap.data().count;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'assyRecords');
  }
}

/**
 * On-demand full fetch of all active `assyRecords` ONLY for bulk operations
 * (Refresh UMH, Batch Export ZIP, Daily Summary PDF, Backup JSON, or cross-page search).
 */
export async function fetchAllAssyRecordsFromCloud(
  stdDb?: StdDatabase,
  autoCutList?: AutoCutItem[],
  feederList?: FeederItem[]
): Promise<AssyRecord[]> {
  const recalcContext =
    stdDb && autoCutList && feederList ? { stdDb, autoCutList, feederList } : undefined;
  try {
    // Cursor-paginated scan ordered by built-in documentId() index (0 composite index needed)
    // so large datasets stream cleanly without massive single-response memory/bandwidth spikes.
    const list: AssyRecord[] = [];
    let lastSnap: QueryDocumentSnapshot<DocumentData> | null = null;
    const maxPages = 200; // Up to 20,000 docs safety guard

    for (let page = 0; page < maxPages; page += 1) {
      const q: Query<DocumentData> = lastSnap
        ? query(
            collection(db, 'assyRecords'),
            orderBy(documentId()),
            startAfter(lastSnap),
            limit(FULL_SCAN_PAGE_SIZE)
          )
        : query(
            collection(db, 'assyRecords'),
            orderBy(documentId()),
            limit(FULL_SCAN_PAGE_SIZE)
          );

      const snap: QuerySnapshot<DocumentData> = await withFirestoreRetry(() => getDocs(q));
      if (snap.empty) break;

      snap.docs.forEach((docSnap) => {
        const rec = hydrateAssyRecordFromDoc(
          docSnap.id,
          docSnap.data() as Record<string, unknown>,
          recalcContext
        );
        if (!rec.params?._recycleBinMeta) {
          list.push(rec);
        }
      });

      if (snap.docs.length < FULL_SCAN_PAGE_SIZE) break;
      lastSnap = snap.docs[snap.docs.length - 1];
      await sleepMs(15);
    }

    list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'assyRecords');
  }
}

export function assyRecordToCatalogEntry(rec: AssyRecord): AssyCatalogEntry {
  const smv = rec.calculation.smv;
  const regProcsById = new Map(rec.calculation.processes.map((p) => [p.processId, p]));
  const procAllowSecs = PROCESS_META.map((meta) => {
    const p = regProcsById.get(meta.id);
    if (!p) return 0;
    const val = getAllowSecForMode(
      rec.params.allowanceMode,
      p.baseSec,
      p.allowByProcessSec,
      p.allowByFinalSec
    );
    return Number(val.toFixed(2));
  });

  return {
    id: rec.id,
    assyNo: rec.params.assyNo,
    customer: rec.params.customer || '',
    masterCct: Number(rec.params.masterCct) || 0,
    lot: Number(rec.params.lot ?? rec.calculation.lotMetrics?.effectiveLot ?? 15) || 15,
    allowanceMode: rec.params.allowanceMode,
    pfdAllowancePct: Number(rec.params.pfdAllowancePct) || 0,
    ...(typeof rec.params.difficultyRating === 'number'
      ? { difficultyRating: rec.params.difficultyRating }
      : {}),
    ...(typeof rec.calculation.difficultyPct === 'number'
      ? { difficultyPct: Number(rec.calculation.difficultyPct.toFixed(3)) }
      : {}),
    ppcsCount: Array.isArray(rec.ppcsList) ? rec.ppcsList.length : 0,
    totalBaseSec: Number((rec.calculation.totalBaseSec || 0).toFixed(2)),
    totalAllowByProcessSec: Number((rec.calculation.totalAllowByProcessSec || 0).toFixed(2)),
    totalAllowByFinalSec: Number((rec.calculation.totalAllowByFinalSec || 0).toFixed(2)),
    smvBaseSec: Number((smv?.totalBaseSec ?? rec.calculation.totalBaseSec ?? 0).toFixed(2)),
    smvAllowByProcessSec: Number(
      (smv?.totalAllowByProcessSec ?? rec.calculation.totalAllowByProcessSec ?? 0).toFixed(2)
    ),
    smvAllowByFinalSec: Number(
      (smv?.totalAllowByFinalSec ?? rec.calculation.totalAllowByFinalSec ?? 0).toFixed(2)
    ),
    procAllowSecs,
    ...(rec.createdByName ? { createdByName: rec.createdByName } : {}),
    ...(rec.updatedByName ? { updatedByName: rec.updatedByName } : {}),
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
  };
}

export function catalogEntryToStubAssyRecord(entry: AssyCatalogEntry): AssyRecord {
  const procSecs = Array.isArray(entry.procAllowSecs) ? entry.procAllowSecs : [];
  const processes: ProcessResult[] = PROCESS_META.map((meta, idx) => {
    const val = Number(procSecs[idx]) || 0;
    return {
      processId: meta.id,
      processName: meta.name,
      jpName: meta.jp,
      weight: meta.weight,
      active: val > 0,
      summaryNote: '',
      baseSec: val,
      allowByProcessSec: val,
      allowByFinalSec: val,
      subSteps: [],
    };
  });

  const ppcsPlaceholderCount = Math.max(0, Number(entry.ppcsCount) || 0);
  const ppcsPlaceholder: AssyRecord['ppcsList'] =
    ppcsPlaceholderCount > 0
      ? new Array(ppcsPlaceholderCount).fill(null).map((_, idx) => ({
          assyNo: entry.assyNo,
          cctNo: String(idx + 1),
          kind: '',
          sizeRaw: '',
          colour: '',
          isShield: false,
          cl: 0,
          from: '',
          to: '',
          jointNo: '',
          twist: '',
          tubeR: '',
          tubeF: '',
          hd: '',
          sd: '',
          termR: '',
          markerR: '',
          dcR: '',
          accR1: '',
          accR2: '',
          termF: '',
          markerF: '',
          accF1: '',
          accF2: '',
          dcF: '',
          rAf: false,
          fAf: false,
          rAc: false,
          fAc: false,
          af: '',
          ag: '',
        }))
      : [];

  return {
    id: entry.id,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    createdByName: entry.createdByName,
    updatedByName: entry.updatedByName,
    params: {
      assyNo: entry.assyNo,
      customer: entry.customer,
      lot: entry.lot,
      masterCct: entry.masterCct,
      pfdAllowancePct: entry.pfdAllowancePct,
      allowanceMode: entry.allowanceMode,
      difficultyRating: entry.difficultyRating,
    },
    assemblyComponents: {
      markerQty: 0,
      spotTapeQty: 0,
      namePlateQty: 0,
      clipQty: 0,
      clampQty: 0,
    },
    partList: [],
    ppcsList: ppcsPlaceholder,
    assemblyCotList: [],
    terminalRatios: {},
    calculation: {
      lotMetrics: {
        monthlyQty: 0,
        dailyQty: 0,
        rawLot: entry.lot,
        effectiveLot: entry.lot,
        isAutoCutActive: true,
      },
      totalBaseSec: entry.totalBaseSec,
      totalAllowByProcessSec: entry.totalAllowByProcessSec,
      totalAllowByFinalSec: entry.totalAllowByFinalSec,
      processes,
      twistBundlesCount: 0,
      autoCutCandidateTerminals: [],
      difficultyRating: entry.difficultyRating,
      difficultyPct: entry.difficultyPct,
      smv: {
        totalBaseSec: entry.smvBaseSec,
        totalAllowByProcessSec: entry.smvAllowByProcessSec,
        totalAllowByFinalSec: entry.smvAllowByFinalSec,
        processes,
        twistBundlesCount: 0,
      },
    },
    _isCatalogStub: true,
  };
}

let catalogWriteQueue: Promise<unknown> = Promise.resolve();

function partitionCatalogEntriesIntoShards(entries: AssyCatalogEntry[]): AssyCatalogEntry[][] {
  const sorted = [...entries].sort((a, b) =>
    (b.updatedAt || '').localeCompare(a.updatedAt || '')
  );
  if (sorted.length === 0) return [[]];

  const shards: AssyCatalogEntry[][] = [];
  let current: AssyCatalogEntry[] = [];
  let currentBytes = 512;

  for (const entry of sorted) {
    const cleaned = cleanForFirestore(entry);
    const entryBytes = estimateUtf8Bytes(cleaned) + 16;
    if (
      current.length > 0 &&
      (current.length >= CATALOG_SHARD_SIZE ||
        currentBytes + entryBytes > MAX_CATALOG_SHARD_BYTES)
    ) {
      shards.push(current);
      current = [];
      currentBytes = 512;
    }
    current.push(cleaned);
    currentBytes += entryBytes;
  }

  if (current.length > 0 || shards.length === 0) {
    shards.push(current);
  }
  return shards;
}

export function fetchAssyCatalogFromCloud(): Promise<AssyCatalogEntry[]> {
  if (inFlightCatalogFetch) return inFlightCatalogFetch;
  const req = (async () => {
    try {
      const snap = await withFirestoreRetry(() => getDocs(collection(db, 'assyCatalog')));
      const dedupedMap = new Map<string, AssyCatalogEntry>();
      const shardDocs = [...snap.docs].sort((a, b) => {
        const idxA = Number(a.data()?.shardIndex ?? 0);
        const idxB = Number(b.data()?.shardIndex ?? 0);
        return idxA - idxB;
      });
      shardDocs.forEach((docSnap) => {
        const entries = docSnap.data()?.entries;
        if (Array.isArray(entries)) {
          entries.forEach((e) => {
            if (e && typeof e === 'object' && e.id) {
              const entry = e as AssyCatalogEntry;
              const prev = dedupedMap.get(entry.id);
              if (!prev || (entry.updatedAt || '') >= (prev.updatedAt || '')) {
                dedupedMap.set(entry.id, entry);
              }
            }
          });
        }
      });
      const allEntries = Array.from(dedupedMap.values());
      allEntries.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      return allEntries;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'assyCatalog');
    }
  })().finally(() => {
    inFlightCatalogFetch = null;
  });
  inFlightCatalogFetch = req;
  return req;
}

export function syncAssyCatalogShardsInCloud(
  actor: CloudActor,
  entries: AssyCatalogEntry[],
  prevShardCount = 0
): Promise<{ revision: string; shardCount: number }> {
  const runSync = async (): Promise<{ revision: string; shardCount: number }> => {
    const revision = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`.slice(0, 64);
    const shards = partitionCatalogEntriesIntoShards(entries);
    const totalShards = Math.min(1000, Math.max(1, shards.length));

    try {
      const existingShardSnap = await withFirestoreRetry(() =>
        getDocs(collection(db, 'assyCatalog'))
      );
      const existingShardIds = new Set(existingShardSnap.docs.map((d) => d.id));

      const ops: SizedBatchOp[] = [];
      for (let s = 0; s < totalShards; s += 1) {
        const shardId = `shard_${s}`;
        const slice = shards[s] || [];
        const shardRef = doc(db, 'assyCatalog', shardId);
        const cleanedSlice = cleanForFirestore(slice);
        const bytes = estimateUtf8Bytes(cleanedSlice) + 512;
        if (existingShardIds.has(shardId)) {
          ops.push({
            bytes,
            apply: (b) =>
              b.update(shardRef, {
                shardIndex: s,
                revision,
                entries: cleanedSlice,
                updatedByUid: actor.uid,
                updatedAt: serverTimestamp(),
              }),
          });
        } else {
          ops.push({
            bytes,
            apply: (b) =>
              b.set(shardRef, {
                id: shardId,
                ownerId: actor.uid,
                shardIndex: s,
                revision,
                entries: cleanedSlice,
                updatedByUid: actor.uid,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              }),
          });
        }
      }

      const deleteIds = new Set<string>();
      existingShardIds.forEach((id) => {
        const m = /^shard_(\d+)$/.exec(id);
        if (!m || Number(m[1]) >= totalShards) {
          deleteIds.add(id);
        }
      });
      for (let s = totalShards; s < prevShardCount; s += 1) {
        const staleId = `shard_${s}`;
        if (existingShardIds.has(staleId)) {
          deleteIds.add(staleId);
        }
      }
      deleteIds.forEach((id) => {
        ops.push({
          bytes: 256,
          apply: (b) => b.delete(doc(db, 'assyCatalog', id)),
        });
      });

      ops.push({
        bytes: 512,
        apply: (b) =>
          b.update(doc(db, 'masterConfigs', SHARED_MASTER_DOC_ID), {
            catalogRevision: revision,
            catalogReady: true,
            catalogShardCount: totalShards,
            updatedByUid: actor.uid,
            updatedByName: (actor.name || 'User').slice(0, 120),
            updatedAt: serverTimestamp(),
          }),
      });

      await commitOpsInSafeBatches(ops);
      return { revision, shardCount: totalShards };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'assyCatalog');
    }
  };

  const nextOp = catalogWriteQueue.then(runSync, runSync);
  catalogWriteQueue = nextOp.catch(() => undefined);
  return nextOp;
}

/**
 * Conflict-safe atomic delta merge for multi-user concurrency:
 * Reads the live `assyCatalog` from Firestore before writing, merges `upserts` and `deleteIds`
 * so concurrent saves by multiple users never overwrite each other's Assy entries!
 * Uses a true Firestore `runTransaction` when the catalog fits in shard_0 (single-shard fast path).
 */
export function mergeAssyCatalogDeltaInCloud(
  actor: CloudActor,
  delta: {
    upserts?: AssyCatalogEntry[];
    deleteIds?: string[];
  }
): Promise<{ revision: string; shardCount: number; entries: AssyCatalogEntry[] }> {
  const runMerge = async (): Promise<{
    revision: string;
    shardCount: number;
    entries: AssyCatalogEntry[];
  }> => {
    const upserts = delta.upserts ?? [];
    const deleteIdSet = new Set(
      (delta.deleteIds ?? []).flatMap((id) => [id, toSharedDocId(id, 'assy')])
    );
    const masterRef = doc(db, 'masterConfigs', SHARED_MASTER_DOC_ID);
    const shard0Ref = doc(db, 'assyCatalog', 'shard_0');

    const applyDeltaToMap = (existingEntries: AssyCatalogEntry[]): AssyCatalogEntry[] => {
      const map = new Map<string, AssyCatalogEntry>();
      for (const e of existingEntries) {
        if (!e || typeof e !== 'object' || !e.id) continue;
        if (deleteIdSet.has(e.id)) continue;
        map.set(e.id, e);
      }
      for (const u of upserts) {
        if (!u || !u.id) continue;
        const cleanId = toSharedDocId(u.id, 'assy');
        const normalized: AssyCatalogEntry = { ...u, id: cleanId };
        map.delete(u.id);
        map.set(cleanId, normalized);
      }
      return Array.from(map.values()).sort((a, b) =>
        (b.updatedAt || '').localeCompare(a.updatedAt || '')
      );
    };

    try {
      // Fast path: attempt a true atomic Firestore Transaction on masterConfigs/shared + shard_0
      // when catalog currently has <= 1 shard and merged result still fits in 1 shard.
      let fallbackNeeded = false;
      let txResult: { revision: string; shardCount: number; entries: AssyCatalogEntry[] } | null =
        null;

      await withFirestoreRetry(async () => {
        fallbackNeeded = false;
        txResult = null;
        await runTransaction(db, async (tx) => {
          const [masterSnap, shard0Snap] = await Promise.all([
            tx.get(masterRef),
            tx.get(shard0Ref),
          ]);
          const currentShardCount = Number(masterSnap.data()?.catalogShardCount ?? 1);
          if (currentShardCount > 1) {
            fallbackNeeded = true;
            return;
          }

          const existingRaw = shard0Snap.exists() ? shard0Snap.data()?.entries : [];
          const existingEntries: AssyCatalogEntry[] = Array.isArray(existingRaw)
            ? existingRaw.filter((e): e is AssyCatalogEntry => Boolean(e && typeof e === 'object' && e.id))
            : [];
          const mergedEntries = applyDeltaToMap(existingEntries);
          const partitioned = partitionCatalogEntriesIntoShards(mergedEntries);
          if (partitioned.length > 1) {
            fallbackNeeded = true;
            return;
          }

          const revision = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`.slice(0, 64);
          const cleanedEntries = cleanForFirestore(partitioned[0] || []);

          if (shard0Snap.exists()) {
            tx.update(shard0Ref, {
              shardIndex: 0,
              revision,
              entries: cleanedEntries,
              updatedByUid: actor.uid,
              updatedAt: serverTimestamp(),
            });
          } else {
            tx.set(shard0Ref, {
              id: 'shard_0',
              ownerId: actor.uid,
              shardIndex: 0,
              revision,
              entries: cleanedEntries,
              updatedByUid: actor.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }

          if (masterSnap.exists()) {
            tx.update(masterRef, {
              catalogRevision: revision,
              catalogReady: true,
              catalogShardCount: 1,
              updatedByUid: actor.uid,
              updatedByName: (actor.name || 'User').slice(0, 120),
              updatedAt: serverTimestamp(),
            });
          }

          txResult = { revision, shardCount: 1, entries: mergedEntries };
        });
      });

      if (!fallbackNeeded && txResult) {
        return txResult;
      }

      // Multi-shard path (>600 Assys or >700 KB catalog): single getDocs read for both entries & shard IDs!
      const existingShardSnap = await withFirestoreRetry(() =>
        getDocs(collection(db, 'assyCatalog'))
      );
      const existingShardIds = new Set(existingShardSnap.docs.map((d) => d.id));
      const dedupedLive = new Map<string, AssyCatalogEntry>();
      existingShardSnap.docs.forEach((docSnap) => {
        const entries = docSnap.data()?.entries;
        if (Array.isArray(entries)) {
          entries.forEach((e) => {
            if (e && typeof e === 'object' && e.id) {
              const entry = e as AssyCatalogEntry;
              const prev = dedupedLive.get(entry.id);
              if (!prev || (entry.updatedAt || '') >= (prev.updatedAt || '')) {
                dedupedLive.set(entry.id, entry);
              }
            }
          });
        }
      });
      const liveEntries = Array.from(dedupedLive.values());
      const mergedEntries = applyDeltaToMap(liveEntries);
      const revision = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`.slice(0, 64);
      const shards = partitionCatalogEntriesIntoShards(mergedEntries);
      const totalShards = Math.min(1000, Math.max(1, shards.length));

      const ops: SizedBatchOp[] = [];
      for (let s = 0; s < totalShards; s += 1) {
        const shardId = `shard_${s}`;
        const cleanedSlice = cleanForFirestore(shards[s] || []);
        const shardRef = doc(db, 'assyCatalog', shardId);
        const bytes = estimateUtf8Bytes(cleanedSlice) + 512;
        if (existingShardIds.has(shardId)) {
          ops.push({
            bytes,
            apply: (b) =>
              b.update(shardRef, {
                shardIndex: s,
                revision,
                entries: cleanedSlice,
                updatedByUid: actor.uid,
                updatedAt: serverTimestamp(),
              }),
          });
        } else {
          ops.push({
            bytes,
            apply: (b) =>
              b.set(shardRef, {
                id: shardId,
                ownerId: actor.uid,
                shardIndex: s,
                revision,
                entries: cleanedSlice,
                updatedByUid: actor.uid,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              }),
          });
        }
      }

      existingShardIds.forEach((id) => {
        const m = /^shard_(\d+)$/.exec(id);
        if (!m || Number(m[1]) >= totalShards) {
          ops.push({
            bytes: 256,
            apply: (b) => b.delete(doc(db, 'assyCatalog', id)),
          });
        }
      });

      ops.push({
        bytes: 512,
        apply: (b) =>
          b.update(masterRef, {
            catalogRevision: revision,
            catalogReady: true,
            catalogShardCount: totalShards,
            updatedByUid: actor.uid,
            updatedByName: (actor.name || 'User').slice(0, 120),
            updatedAt: serverTimestamp(),
          }),
      });

      await commitOpsInSafeBatches(ops);
      return { revision, shardCount: totalShards, entries: mergedEntries };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'assyCatalog');
    }
  };

  const nextOp = catalogWriteQueue.then(runMerge, runMerge);
  catalogWriteQueue = nextOp.catch(() => undefined);
  return nextOp;
}

export async function rebuildAssyCatalogFromCloud(
  actor: CloudActor,
  stdDb?: StdDatabase,
  autoCutList?: AutoCutItem[],
  feederList?: FeederItem[]
): Promise<{ entries: AssyCatalogEntry[]; revision: string; shardCount: number; fullRecords: AssyRecord[] }> {
  const fullRecords = await fetchAllAssyRecordsFromCloud(stdDb, autoCutList, feederList);
  const entries = fullRecords.map((rec) => assyRecordToCatalogEntry(rec));
  const { revision, shardCount } = await syncAssyCatalogShardsInCloud(actor, entries, 0);
  return { entries, revision, shardCount, fullRecords };
}

export async function fetchAssyRecordByIdFromCloud(
  docId: string,
  stdDb?: StdDatabase,
  autoCutList?: AutoCutItem[],
  feederList?: FeederItem[]
): Promise<AssyRecord | null> {
  const cleanId = toSharedDocId(docId, 'assy');
  const path = `assyRecords/${cleanId}`;
  const recalcContext =
    stdDb && autoCutList && feederList ? { stdDb, autoCutList, feederList } : undefined;
  try {
    const snap = await getDoc(doc(db, 'assyRecords', cleanId));
    if (!snap.exists()) return null;
    const rec = hydrateAssyRecordFromDoc(
      snap.id,
      snap.data() as Record<string, unknown>,
      recalcContext
    );
    return rec.params?._recycleBinMeta ? null : rec;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchAssyRecordsByIdsFromCloud(
  ids: string[],
  stdDb?: StdDatabase,
  autoCutList?: AutoCutItem[],
  feederList?: FeederItem[]
): Promise<AssyRecord[]> {
  const uniqueIds = Array.from(new Set(ids.map((id) => toSharedDocId(id, 'assy')).filter(Boolean)));
  if (uniqueIds.length === 0) return [];
  const recalcContext =
    stdDb && autoCutList && feederList ? { stdDb, autoCutList, feederList } : undefined;
  try {
    const CHUNK = 30; // Firestore 'in' operator limit is 30
    const chunks: string[][] = [];
    for (let i = 0; i < uniqueIds.length; i += CHUNK) {
      chunks.push(uniqueIds.slice(i, i + CHUNK));
    }
    const snaps = await runWithConcurrencyLimit(
      chunks,
      FETCH_BY_IDS_CONCURRENCY,
      (chunk) =>
        withFirestoreRetry(() =>
          getDocs(query(collection(db, 'assyRecords'), where(documentId(), 'in', chunk)))
        )
    );
    const out: AssyRecord[] = [];
    snaps.forEach((snap) => {
      snap.docs.forEach((docSnap) => {
        const rec = hydrateAssyRecordFromDoc(
          docSnap.id,
          docSnap.data() as Record<string, unknown>,
          recalcContext
        );
        if (!rec.params?._recycleBinMeta) {
          out.push(rec);
        }
      });
    });
    return out;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'assyRecords');
  }
}

/**
 * Checks Firestore server-side whether an Assy with the same `assyNo` already exists
 * across the entire shared database (not just the currently visible 33-row page).
 */
export async function findDuplicateAssyInCloud(
  assyNo: string,
  excludeId?: string
): Promise<DuplicateAssyMatch | null> {
  const trimmed = assyNo.trim();
  const norm = normalizeAssyNo(trimmed);
  if (!norm) return null;

  try {
    const [byNormSnap, byExactSnap] = await Promise.all([
      getDocs(query(collection(db, 'assyRecords'), where('assyNoNormalized', '==', norm), limit(5))),
      getDocs(query(collection(db, 'assyRecords'), where('assyNo', '==', trimmed), limit(5))),
    ]);

    const seen = new Set<string>();
    const combinedDocs = [...byNormSnap.docs, ...byExactSnap.docs];
    for (const docSnap of combinedDocs) {
      if (seen.has(docSnap.id)) continue;
      seen.add(docSnap.id);

      const d = docSnap.data() as Record<string, unknown>;
      const recId = String(d.id || docSnap.id);
      if (excludeId && (recId === excludeId || docSnap.id === excludeId)) continue;

      const params = d.params as AssyRecord['params'] | undefined;
      if (params?._recycleBinMeta) continue;

      const foundAssyNo = String(d.assyNo || params?.assyNo || '').trim();
      if (normalizeAssyNo(foundAssyNo) !== norm) continue;

      return {
        id: recId,
        assyNo: foundAssyNo,
        customer: String(d.customer || params?.customer || ''),
        createdByName: typeof d.createdByName === 'string' ? d.createdByName : undefined,
        updatedAt: tsToIso(d.updatedAt),
      };
    }

    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'assyRecords');
  }
}

export async function upsertAssyRecordInCloud(
  actor: CloudActor,
  record: AssyRecord
): Promise<AssyRecord> {
  const docId = toSharedDocId(record.id, 'assy');
  const path = `assyRecords/${docId}`;
  const ref = doc(db, 'assyRecords', docId);

  let existsInCloud = false;
  let committedFields: Record<string, unknown> = {};
  try {
    await withFirestoreRetry(async () => {
      await runTransaction(db, async (tx) => {
        const existingSnap = await tx.get(ref);
        existsInCloud = existingSnap.exists();
        const existingData = existsInCloud
          ? (existingSnap.data() as Record<string, unknown>)
          : undefined;

        const fields = buildAssyPayloadFields(actor, record, docId, existingData);
        committedFields = fields;

        if (existsInCloud) {
          const updateBody: Record<string, unknown> = {
            assyNo: fields.assyNo,
            assyNoNormalized: fields.assyNoNormalized,
            customer: fields.customer,
            params: fields.params,
            assemblyComponents: fields.assemblyComponents,
            partList: fields.partList,
            ppcsList: fields.ppcsList,
            assemblyCotList: fields.assemblyCotList,
            terminalRatios: fields.terminalRatios,
            calculation: fields.calculation,
            updatedByUid: fields.updatedByUid,
            updatedByName: fields.updatedByName,
            ...(fields.updatedByEmail ? { updatedByEmail: fields.updatedByEmail } : {}),
            updatedAt: serverTimestamp(),
          };
          // Backfill createdBy* only if the legacy document does not have it yet
          if (!existingData?.createdByUid && fields.createdByUid) {
            updateBody.createdByUid = fields.createdByUid;
            updateBody.createdByName = fields.createdByName;
            if (fields.createdByEmail) updateBody.createdByEmail = fields.createdByEmail;
          }
          tx.update(ref, updateBody);
        } else {
          tx.set(ref, {
            ...fields,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });
    });

    return {
      ...record,
      id: docId,
      createdByUid: String(committedFields.createdByUid || actor.uid),
      createdByName: String(committedFields.createdByName || actor.name),
      createdByEmail: committedFields.createdByEmail
        ? String(committedFields.createdByEmail)
        : undefined,
      updatedByUid: String(committedFields.updatedByUid || actor.uid),
      updatedByName: String(committedFields.updatedByName || actor.name),
      updatedByEmail: committedFields.updatedByEmail
        ? String(committedFields.updatedByEmail)
        : undefined,
    };
  } catch (error) {
    handleFirestoreError(
      error,
      existsInCloud ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }
}

export async function batchUpdateAssyRecordsInCloud(
  actor: CloudActor,
  records: AssyRecord[]
): Promise<void> {
  if (records.length === 0) return;
  const path = 'assyRecords';
  try {
    // Byte-budgeted & op-bounded WriteBatches (<= 150 ops & <= 3.5 MiB per request)
    // so large bulk refreshes never breach Firestore's 10 MiB WriteBatch payload ceiling.
    const ops: SizedBatchOp[] = records.map((rec) => {
      const docId = toSharedDocId(rec.id, 'assy');
      const ref = doc(db, 'assyRecords', docId);
      const fields = buildAssyPayloadFields(actor, rec, docId, {
        createdByUid: rec.createdByUid,
        createdByName: rec.createdByName,
        createdByEmail: rec.createdByEmail,
      });
      const updateBody: Record<string, unknown> = {
        assyNo: fields.assyNo,
        assyNoNormalized: fields.assyNoNormalized,
        customer: fields.customer,
        params: fields.params,
        assemblyComponents: fields.assemblyComponents,
        partList: fields.partList,
        ppcsList: fields.ppcsList,
        assemblyCotList: fields.assemblyCotList,
        terminalRatios: fields.terminalRatios,
        calculation: fields.calculation,
        updatedByUid: fields.updatedByUid,
        updatedByName: fields.updatedByName,
        ...(fields.updatedByEmail ? { updatedByEmail: fields.updatedByEmail } : {}),
        updatedAt: serverTimestamp(),
      };
      return {
        bytes: estimateUtf8Bytes(fields) + 512,
        apply: (b) => b.update(ref, updateBody),
      };
    });

    await commitOpsInSafeBatches(ops);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function moveAssyRecordToRecycleBinInCloud(
  actor: CloudActor,
  record: AssyRecord,
  binItem: RecycleBinItem,
  useDedicatedRecycleBin = true
): Promise<string> {
  const assyDocId = toSharedDocId(record.id, 'assy');
  const binDocId = toSharedDocId(binItem.id, 'bin_assy');

  if (!useDedicatedRecycleBin) {
    const assyPath = `assyRecords/${assyDocId}`;
    try {
      const { _recycleBinMeta: _omit, ...cleanParams } = record.params;
      await updateDoc(doc(db, 'assyRecords', assyDocId), {
        params: cleanForFirestore({
          ...cleanParams,
          _recycleBinMeta: {
            binId: `inplace_${assyDocId}`,
            deletedAt: binItem.deletedAt,
          },
        }),
        updatedByUid: actor.uid,
        updatedByName: actor.name,
        updatedAt: serverTimestamp(),
      });
      return `inplace_${assyDocId}`;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, assyPath);
    }
  }

  const path = `recycleBin/${binDocId}`;
  try {
    // batch.delete is idempotent in Firestore — skip pre-reading the 300KB+ Assy doc!
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'recycleBin', binDocId),
      buildRecycleBinFirestoreDoc(actor.uid, { ...binItem, originalId: assyDocId }, binDocId)
    );
    batch.delete(doc(db, 'assyRecords', assyDocId));
    await batch.commit();
    return binDocId;
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      return moveAssyRecordToRecycleBinInCloud(actor, record, binItem, false);
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function restoreInPlaceAssyInCloud(
  actor: CloudActor,
  record: AssyRecord
): Promise<void> {
  const assyDocId = toSharedDocId(record.id, 'assy');
  const path = `assyRecords/${assyDocId}`;
  try {
    const { _recycleBinMeta: _omit, ...cleanParams } = record.params;
    await updateDoc(doc(db, 'assyRecords', assyDocId), {
      params: cleanForFirestore(cleanParams),
      updatedByUid: actor.uid,
      updatedByName: actor.name,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function permanentlyDeleteInPlaceAssyInCloud(originalId: string): Promise<void> {
  const assyDocId = toSharedDocId(originalId, 'assy');
  const path = `assyRecords/${assyDocId}`;
  try {
    await deleteDoc(doc(db, 'assyRecords', assyDocId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function isMasterLogDoc(d: Record<string, unknown>): boolean {
  const diffs = d.affectedDiffs;
  return (
    Array.isArray(diffs) &&
    diffs.length > 0 &&
    typeof diffs[0] === 'object' &&
    diffs[0] !== null &&
    (diffs[0] as Record<string, unknown>)._masterLog === true
  );
}

function parseMasterHistoryDoc(
  docId: string,
  d: Record<string, unknown>
): MasterChangeHistoryEntry {
  const meta = ((Array.isArray(d.affectedDiffs) ? d.affectedDiffs[0] : {}) || {}) as Record<
    string,
    unknown
  >;
  const rawChanges = Array.isArray(meta.changes)
    ? (meta.changes as MasterChangeDiffItem[])
    : [];
  return {
    id: String(d.id || docId),
    changedAt: tsToIso(d.refreshedAt),
    responsibleName: String(d.responsibleName || 'PIC'),
    category: (meta.category as MasterChangeCategory) || 'std_params',
    source: (meta.source as MasterChangeSource) || 'manual_edit',
    ...(typeof meta.sourceFileName === 'string' && meta.sourceFileName
      ? { sourceFileName: meta.sourceFileName }
      : {}),
    ...(typeof meta.note === 'string' && meta.note ? { note: meta.note } : {}),
    totalItemsCount: Number(d.totalSelectedCount) || 0,
    addedCount: Number(meta.addedCount) || 0,
    modifiedCount: Number(meta.modifiedCount) || 0,
    removedCount: Number(meta.removedCount) || 0,
    changes: rawChanges,
  };
}

function splitRefreshHistorySnap(snap: QuerySnapshot<DocumentData>): {
  refreshHistory: RefreshHistoryEntry[];
  masterChangeHistory: MasterChangeHistoryEntry[];
} {
  const refreshEntries: RefreshHistoryEntry[] = [];
  const masterEntries: MasterChangeHistoryEntry[] = [];

  snap.docs.forEach((docSnap) => {
    const d = docSnap.data() as Record<string, unknown>;
    if (isMasterLogDoc(d)) {
      masterEntries.push(parseMasterHistoryDoc(docSnap.id, d));
    } else {
      refreshEntries.push({
        id: String(d.id || docSnap.id),
        refreshedAt: tsToIso(d.refreshedAt),
        responsibleName: String(d.responsibleName || ''),
        totalSelectedCount: Number(d.totalSelectedCount) || 0,
        affectedAssyCount: Number(d.affectedAssyCount) || 0,
        unaffectedAssyCount: Number(d.unaffectedAssyCount) || 0,
        affectedDiffs: Array.isArray(d.affectedDiffs)
          ? (d.affectedDiffs as RefreshHistoryEntry['affectedDiffs'])
          : [],
      });
    }
  });

  refreshEntries.sort((a, b) => b.refreshedAt.localeCompare(a.refreshedAt));
  masterEntries.sort((a, b) => b.changedAt.localeCompare(a.changedAt));
  return { refreshHistory: refreshEntries, masterChangeHistory: masterEntries };
}

/**
 * Lazy, one-time fetch of Refresh & Master Change History (deduplicated in-flight).
 * Only called when user opens a History modal or triggers explicit Cloud Refresh.
 */
export function fetchRefreshHistoryOnce(maxDocs = 30): Promise<{
  refreshHistory: RefreshHistoryEntry[];
  masterChangeHistory: MasterChangeHistoryEntry[];
}> {
  if (inFlightHistoryFetch) return inFlightHistoryFetch;
  const path = 'refreshHistory';
  const req = (async () => {
    try {
      const q = query(
        collection(db, 'refreshHistory'),
        orderBy('refreshedAt', 'desc'),
        limit(maxDocs)
      );
      const snap = await withFirestoreRetry(() => getDocs(q));
      return splitRefreshHistorySnap(snap);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  })().finally(() => {
    inFlightHistoryFetch = null;
  });
  inFlightHistoryFetch = req;
  return req;
}

export function subscribeRefreshHistory(
  onData: (entries: RefreshHistoryEntry[]) => void,
  onError: (err: Error) => void,
  onMasterHistory?: (entries: MasterChangeHistoryEntry[]) => void
) {
  const path = 'refreshHistory';
  const q = query(collection(db, 'refreshHistory'), orderBy('refreshedAt', 'desc'), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const { refreshHistory: refreshEntries, masterChangeHistory: masterEntries } =
        splitRefreshHistorySnap(snap);
      onData(refreshEntries);
      if (onMasterHistory) {
        onMasterHistory(masterEntries);
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError(e as Error);
      }
    }
  );
}

export async function createRefreshHistoryInCloud(
  uid: string,
  entry: RefreshHistoryEntry
): Promise<RefreshHistoryEntry> {
  const docId = toSharedDocId(entry.id, 'hist');
  const path = `refreshHistory/${docId}`;
  try {
    const compactedDiffs = compactRefreshDiffsForCloud(entry.affectedDiffs);
    await withFirestoreRetry(() =>
      setDoc(doc(db, 'refreshHistory', docId), {
        id: docId,
        ownerId: uid,
        refreshedAt: serverTimestamp(),
        responsibleName: (entry.responsibleName || 'PIC').slice(0, 120),
        totalSelectedCount: Math.max(0, Math.min(1000, entry.totalSelectedCount)),
        affectedAssyCount: Math.max(0, Math.min(1000, entry.affectedAssyCount)),
        unaffectedAssyCount: Math.max(0, Math.min(1000, entry.unaffectedAssyCount)),
        affectedDiffs: compactedDiffs,
        createdAt: serverTimestamp(),
      })
    );
    return { ...entry, id: docId };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createMasterChangeHistoryInCloud(
  uid: string,
  entry: MasterChangeHistoryEntry
): Promise<MasterChangeHistoryEntry> {
  const docId = toSharedDocId(entry.id, 'mhist');
  const path = `refreshHistory/${docId}`;
  const totalChanged = entry.addedCount + entry.modifiedCount + entry.removedCount;
  const clampedTotal = Math.max(0, Math.min(1000, entry.totalItemsCount));
  const clampedChanged = Math.max(0, Math.min(1000, totalChanged));
  const clampedUnchanged = Math.max(0, Math.min(1000, Math.max(0, clampedTotal - clampedChanged)));

  try {
    const compactedChanges = compactMasterChangesForCloud(entry.changes);
    await withFirestoreRetry(() =>
      setDoc(doc(db, 'refreshHistory', docId), {
        id: docId,
        ownerId: uid,
        refreshedAt: serverTimestamp(),
        responsibleName: (entry.responsibleName || 'PIC').slice(0, 120),
        totalSelectedCount: clampedTotal,
        affectedAssyCount: clampedChanged,
        unaffectedAssyCount: clampedUnchanged,
        affectedDiffs: [
          cleanForFirestore({
            _masterLog: true,
            category: entry.category,
            source: entry.source,
            ...(entry.sourceFileName
              ? { sourceFileName: entry.sourceFileName.slice(0, 160) }
              : {}),
            ...(entry.note ? { note: entry.note.slice(0, 240) } : {}),
            addedCount: entry.addedCount,
            modifiedCount: entry.modifiedCount,
            removedCount: entry.removedCount,
            changes: compactedChanges,
          }),
        ],
        createdAt: serverTimestamp(),
      })
    );
    return { ...entry, id: docId };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteMasterChangeHistoryInCloud(entryId: string): Promise<void> {
  const docId = toSharedDocId(entryId, 'mhist');
  const path = `refreshHistory/${docId}`;
  try {
    await deleteDoc(doc(db, 'refreshHistory', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearMasterChangeHistoryInCloud(entryIds: string[]): Promise<void> {
  if (entryIds.length === 0) return;
  const path = 'refreshHistory';
  try {
    const uniqueIds = Array.from(new Set(entryIds.map((id) => toSharedDocId(id, 'mhist'))));
    const CHUNK = 200;
    for (let i = 0; i < uniqueIds.length; i += CHUNK) {
      const batch = writeBatch(db);
      uniqueIds.slice(i, i + CHUNK).forEach((docId) => {
        batch.delete(doc(db, 'refreshHistory', docId));
      });
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function moveRefreshHistoryToRecycleBinInCloud(
  uid: string,
  entry: RefreshHistoryEntry,
  binItem: RecycleBinItem,
  useDedicatedRecycleBin = true
): Promise<string> {
  const histDocId = toSharedDocId(entry.id, 'hist');
  const binDocId = toSharedDocId(binItem.id, 'bin_hist');
  const path = useDedicatedRecycleBin ? `recycleBin/${binDocId}` : `refreshHistory/${histDocId}`;
  try {
    if (!useDedicatedRecycleBin) {
      await deleteDoc(doc(db, 'refreshHistory', histDocId));
      return binDocId;
    }

    const batch = writeBatch(db);
    batch.set(
      doc(db, 'recycleBin', binDocId),
      buildRecycleBinFirestoreDoc(uid, { ...binItem, originalId: histDocId }, binDocId)
    );
    batch.delete(doc(db, 'refreshHistory', histDocId));
    await batch.commit();
    return binDocId;
  } catch (error) {
    if (useDedicatedRecycleBin && isPermissionDeniedError(error)) {
      return moveRefreshHistoryToRecycleBinInCloud(uid, entry, binItem, false);
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function moveManyRefreshHistoryToRecycleBinInCloud(
  uid: string,
  pairs: { entry: RefreshHistoryEntry; binItem: RecycleBinItem }[],
  useDedicatedRecycleBin = true
): Promise<void> {
  if (pairs.length === 0) return;
  const path = useDedicatedRecycleBin ? 'recycleBin' : 'refreshHistory';
  try {
    const CHUNK = 200;
    for (let i = 0; i < pairs.length; i += CHUNK) {
      const slice = pairs.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      slice.forEach(({ entry, binItem }) => {
        const histDocId = toSharedDocId(entry.id, 'hist');
        const binDocId = toSharedDocId(binItem.id, 'bin_hist');
        if (useDedicatedRecycleBin) {
          batch.set(
            doc(db, 'recycleBin', binDocId),
            buildRecycleBinFirestoreDoc(uid, { ...binItem, originalId: histDocId }, binDocId)
          );
        }
        batch.delete(doc(db, 'refreshHistory', histDocId));
      });
      await batch.commit();
    }
  } catch (error) {
    if (useDedicatedRecycleBin && isPermissionDeniedError(error)) {
      return moveManyRefreshHistoryToRecycleBinInCloud(uid, pairs, false);
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function addMasterItemToRecycleBinInCloud(
  uid: string,
  binItem: RecycleBinItem
): Promise<string> {
  const binDocId = toSharedDocId(binItem.id, 'bin');
  const path = `recycleBin/${binDocId}`;
  try {
    await setDoc(
      doc(db, 'recycleBin', binDocId),
      buildRecycleBinFirestoreDoc(uid, binItem, binDocId)
    );
    return binDocId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

function parseRecycleBinSnap(snap: QuerySnapshot<DocumentData>): RecycleBinItem[] {
  const validTypes = new Set<string>([
    'assy_record',
    'refresh_history',
    'auto_cut_item',
    'feeder_item',
  ]);
  const items: RecycleBinItem[] = snap.docs
    .map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        itemType: d.itemType as RecycleBinItemType,
        originalCollection: d.originalCollection as RecycleBinOriginalCollection,
        originalId: String(d.originalId || ''),
        title: String(d.title || 'Item'),
        subtitle: String(d.subtitle || ''),
        deletedAt: tsToIso(d.deletedAt),
        payload: (d.payload && typeof d.payload === 'object' ? d.payload : {}) as Record<
          string,
          unknown
        >,
      };
    })
    .filter((item) => validTypes.has(item.itemType));
  items.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  return items;
}

/**
 * Lazy, one-time fetch of Recycle Bin (deduplicated in-flight).
 * Only called when user navigates to the Recycle Bin tab or clicks explicit Cloud Refresh.
 */
export function fetchRecycleBinOnce(
  maxDocs = 30
): Promise<{ items: RecycleBinItem[]; cloudAvailable: boolean }> {
  if (inFlightRecycleFetch) return inFlightRecycleFetch;
  const path = 'recycleBin';
  const req = (async () => {
    try {
      const q = query(collection(db, 'recycleBin'), orderBy('deletedAt', 'desc'), limit(maxDocs));
      const snap = await withFirestoreRetry(() => getDocs(q));
      return { items: parseRecycleBinSnap(snap), cloudAvailable: true };
    } catch (error) {
      if (isPermissionDeniedError(error)) {
        return { items: [], cloudAvailable: false };
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  })().finally(() => {
    inFlightRecycleFetch = null;
  });
  inFlightRecycleFetch = req;
  return req;
}

export function subscribeRecycleBin(
  onData: (items: RecycleBinItem[]) => void,
  onError: (err: Error) => void
) {
  const path = 'recycleBin';
  const q = query(collection(db, 'recycleBin'), orderBy('deletedAt', 'desc'), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      onData(parseRecycleBinSnap(snap));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError(e as Error);
      }
    }
  );
}

export async function restoreAssyFromRecycleBinInCloud(
  actor: CloudActor,
  binItem: RecycleBinItem,
  restoredRecord: AssyRecord
): Promise<AssyRecord> {
  const binDocId = toSharedDocId(binItem.id, 'bin_assy');
  const path = `recycleBin/${binDocId}`;
  try {
    let targetAssyId = toSharedDocId(binItem.originalId || restoredRecord.id, 'assy');
    const existingAssySnap = await getDoc(doc(db, 'assyRecords', targetAssyId));

    if (existingAssySnap.exists()) {
      targetAssyId = `restored_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    }

    const fields = buildAssyPayloadFields(
      actor,
      { ...restoredRecord, id: targetAssyId },
      targetAssyId
    );
    const batch = writeBatch(db);
    batch.set(doc(db, 'assyRecords', targetAssyId), {
      ...fields,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.delete(doc(db, 'recycleBin', binDocId));
    await batch.commit();
    return {
      ...restoredRecord,
      id: targetAssyId,
      createdByUid: String(fields.createdByUid || actor.uid),
      createdByName: String(fields.createdByName || actor.name),
      updatedByUid: actor.uid,
      updatedByName: actor.name,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function restoreHistoryFromRecycleBinInCloud(
  uid: string,
  binItem: RecycleBinItem,
  restoredEntry: RefreshHistoryEntry
): Promise<RefreshHistoryEntry> {
  const binDocId = toSharedDocId(binItem.id, 'bin_hist');
  const path = `recycleBin/${binDocId}`;
  try {
    let targetHistId = toSharedDocId(binItem.originalId || restoredEntry.id, 'hist');
    const existingHistSnap = await getDoc(doc(db, 'refreshHistory', targetHistId));

    if (existingHistSnap.exists()) {
      targetHistId = `restored_hist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    }

    const compactedDiffs = compactRefreshDiffsForCloud(restoredEntry.affectedDiffs || []);
    const batch = writeBatch(db);
    batch.set(doc(db, 'refreshHistory', targetHistId), {
      id: targetHistId,
      ownerId: uid,
      refreshedAt: serverTimestamp(),
      responsibleName: (restoredEntry.responsibleName || 'PIC').slice(0, 120),
      totalSelectedCount: Math.max(0, Math.min(1000, restoredEntry.totalSelectedCount || 0)),
      affectedAssyCount: Math.max(0, Math.min(1000, restoredEntry.affectedAssyCount || 0)),
      unaffectedAssyCount: Math.max(0, Math.min(1000, restoredEntry.unaffectedAssyCount || 0)),
      affectedDiffs: compactedDiffs,
      createdAt: serverTimestamp(),
    });
    batch.delete(doc(db, 'recycleBin', binDocId));
    await withFirestoreRetry(() => batch.commit());
    return { ...restoredEntry, id: targetHistId };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function permanentlyDeleteRecycleBinItemFromCloud(binId: string): Promise<void> {
  const binDocId = toSharedDocId(binId, 'bin');
  const path = `recycleBin/${binDocId}`;
  try {
    await deleteDoc(doc(db, 'recycleBin', binDocId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function emptyRecycleBinInCloud(binIds: string[]): Promise<void> {
  if (binIds.length === 0) return;
  const path = 'recycleBin';
  try {
    const uniqueIds = Array.from(new Set(binIds.map((id) => toSharedDocId(id, 'bin'))));
    const CHUNK = 400;
    for (let i = 0; i < uniqueIds.length; i += CHUNK) {
      const slice = uniqueIds.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      slice.forEach((docId) => {
        batch.delete(doc(db, 'recycleBin', docId));
      });
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function replaceAllAssyRecordsInCloud(
  actor: CloudActor,
  existingRecords: AssyRecord[],
  newRecords: AssyRecord[],
  useDedicatedRecycleBin = true,
  knownExistingIds?: Set<string>
): Promise<AssyRecord[]> {
  const path = 'assyRecords';
  try {
    // Use catalog/passed IDs when available to avoid re-scanning the entire collection!
    const existingIdSet = new Set<string>();
    const existingRawMap = new Map<string, AssyRecord>();

    if (knownExistingIds) {
      knownExistingIds.forEach((id) => existingIdSet.add(toSharedDocId(id, 'assy')));
      existingRecords.forEach((r) => existingRawMap.set(toSharedDocId(r.id, 'assy'), r));
    } else {
      existingRecords.forEach((r) => {
        const docId = toSharedDocId(r.id, 'assy');
        existingIdSet.add(docId);
        existingRawMap.set(docId, r);
      });
    }

    const ops: SizedBatchOp[] = [];
    const newDocIds = new Set<string>();
    const resultRecords: AssyRecord[] = [];

    newRecords.forEach((rec) => {
      const docId = toSharedDocId(rec.id, 'assy');
      newDocIds.add(docId);
      const { _recycleBinMeta: _omit, ...cleanParams } = rec.params;
      const cleanRec = { ...rec, params: cleanParams };
      const existingRec = existingRawMap.get(docId);
      const existsInCloud = existingIdSet.has(docId);
      const fields = buildAssyPayloadFields(
        actor,
        cleanRec,
        docId,
        existsInCloud
          ? {
              createdByUid: existingRec?.createdByUid || cleanRec.createdByUid,
              createdByName: existingRec?.createdByName || cleanRec.createdByName,
              createdByEmail: existingRec?.createdByEmail || cleanRec.createdByEmail,
            }
          : undefined
      );
      const ref = doc(db, 'assyRecords', docId);
      const fieldBytes = estimateUtf8Bytes(fields) + 512;
      if (existsInCloud) {
        const updateBody: Record<string, unknown> = {
          assyNo: fields.assyNo,
          assyNoNormalized: fields.assyNoNormalized,
          customer: fields.customer,
          params: fields.params,
          assemblyComponents: fields.assemblyComponents,
          partList: fields.partList,
          ppcsList: fields.ppcsList,
          assemblyCotList: fields.assemblyCotList,
          terminalRatios: fields.terminalRatios,
          calculation: fields.calculation,
          updatedByUid: fields.updatedByUid,
          updatedByName: fields.updatedByName,
          ...(fields.updatedByEmail ? { updatedByEmail: fields.updatedByEmail } : {}),
          updatedAt: serverTimestamp(),
        };
        ops.push({ bytes: fieldBytes, apply: (b) => b.update(ref, updateBody) });
      } else {
        ops.push({
          bytes: fieldBytes,
          apply: (b) =>
            b.set(ref, {
              ...fields,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }),
        });
      }
      resultRecords.push({
        ...cleanRec,
        id: docId,
        createdByUid: String(fields.createdByUid || actor.uid),
        createdByName: String(fields.createdByName || actor.name),
        updatedByUid: actor.uid,
        updatedByName: actor.name,
      });
    });

    existingIdSet.forEach((docId) => {
      if (!newDocIds.has(docId)) {
        const snapshotRec = existingRawMap.get(docId);
        if (snapshotRec && !snapshotRec.params?._recycleBinMeta) {
          const binItem = buildRecycleBinItemFromAssy(snapshotRec);
          if (useDedicatedRecycleBin) {
            const binDocId = toSharedDocId(binItem.id, 'bin_assy');
            const binDoc = buildRecycleBinFirestoreDoc(
              actor.uid,
              { ...binItem, originalId: docId },
              binDocId
            );
            ops.push({
              bytes: estimateUtf8Bytes(binDoc) + 512,
              apply: (b) => b.set(doc(db, 'recycleBin', binDocId), binDoc),
            });
            ops.push({ bytes: 256, apply: (b) => b.delete(doc(db, 'assyRecords', docId)) });
          } else {
            ops.push({
              bytes: 1024,
              apply: (b) =>
                b.update(doc(db, 'assyRecords', docId), {
                  params: cleanForFirestore({
                    ...snapshotRec.params,
                    _recycleBinMeta: {
                      binId: `inplace_${docId}`,
                      deletedAt: binItem.deletedAt,
                    },
                  }),
                  updatedByUid: actor.uid,
                  updatedByName: actor.name,
                  updatedAt: serverTimestamp(),
                }),
            });
          }
        } else {
          ops.push({ bytes: 256, apply: (b) => b.delete(doc(db, 'assyRecords', docId)) });
        }
      }
    });

    await commitOpsInSafeBatches(ops);

    return resultRecords;
  } catch (error) {
    if (useDedicatedRecycleBin && isPermissionDeniedError(error)) {
      return replaceAllAssyRecordsInCloud(
        actor,
        existingRecords,
        newRecords,
        false,
        knownExistingIds
      );
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

