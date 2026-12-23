import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  CheckCircle2,
  Cloud,
  Copy,
  Cpu,
  Database,
  ExternalLink,
  Home,
  LogIn,
  LogOut,
  Menu,
  Plus,
  RefreshCw,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import estaLogoUrl from './assets/esta-logo.webp';
import { AssyDetailModal } from './components/AssyDetailModal';
import { AutoCutFeederView } from './components/AutoCutFeederView';
import { DatabaseAssyView } from './components/DatabaseAssyView';
import { HomeView } from './components/HomeView';
import { InputWizardModal } from './components/InputWizardModal';
import { MasterChangeHistoryModal } from './components/MasterChangeHistoryModal';
import { PdfReportModal } from './components/PdfReportModal';
import { RecycleBinView } from './components/RecycleBinView';
import { RefreshHistoryModal } from './components/RefreshHistoryModal';
import { RefreshHistoryPdfModal } from './components/RefreshHistoryPdfModal';
import { RefreshUmhModal } from './components/RefreshUmhModal';
import { StdParamsView } from './components/StdParamsView';
import { DEFAULT_STD_DATABASE, getDefaultLotFromStdDb } from './data/defaultStdDb';
import { calculateUmh } from './engine/umhCalculator';
import {
  FIREBASE_PROJECT_ID,
  FIRESTORE_CONSOLE_RULES_URL,
  FIRESTORE_DATABASE_ID,
  FIRESTORE_QUOTA_UPGRADE_URL,
  auth,
  googleProvider,
  isQuotaExceededError,
} from './lib/firebase';
import {
  ASSY_PAGE_SIZE,
  DuplicateAssyMatch,
  FIRESTORE_RULES_SOURCE,
  addMasterItemToRecycleBinInCloud,
  assyRecordToCatalogEntry,
  batchUpdateAssyRecordsInCloud,
  buildRecycleBinItemFromAssy,
  buildRecycleBinItemFromAutoCut,
  buildRecycleBinItemFromFeeder,
  buildRecycleBinItemFromHistory,
  catalogEntryToStubAssyRecord,
  clearMasterChangeHistoryInCloud,
  createMasterChangeHistoryInCloud,
  createRefreshHistoryInCloud,
  deleteMasterChangeHistoryInCloud,
  emptyRecycleBinInCloud,
  fetchAllAssyRecordsFromCloud,
  fetchAssyCatalogFromCloud,
  fetchAssyRecordByIdFromCloud,
  fetchAssyRecordsByIdsFromCloud,
  fetchMasterConfigOnce,
  fetchRecycleBinOnce,
  fetchRefreshHistoryOnce,
  findDuplicateAssyInCloud,
  getGoogleUserDisplayName,
  initializeCloudWorkspace,
  isOfflineOrNetworkError,
  isRecycleBinPermissionError,
  mergeAssyCatalogDeltaInCloud,
  moveAssyRecordToRecycleBinInCloud,
  moveManyRefreshHistoryToRecycleBinInCloud,
  moveRefreshHistoryToRecycleBinInCloud,
  normalizeAssyNo,
  permanentlyDeleteInPlaceAssyInCloud,
  permanentlyDeleteRecycleBinItemFromCloud,
  rebuildAssyCatalogFromCloud,
  replaceAllAssyRecordsInCloud,
  restoreAssyFromRecycleBinInCloud,
  restoreHistoryFromRecycleBinInCloud,
  restoreInPlaceAssyInCloud,
  saveMasterConfigToCloud,
  syncAssyCatalogShardsInCloud,
  toCloudActor,
  toSharedDocId,
  updateSharedPendingMasterSyncInCloud,
  upsertAssyRecordInCloud,
  CloudMasterConfig,
} from './services/firestoreService';
import {
  AllowanceMode,
  AssyCatalogEntry,
  AssyInputPayload,
  AssyRecord,
  AutoCutItem,
  FeederItem,
  MasterChangeCategory,
  MasterChangeHistoryEntry,
  NavTab,
  RecycleBinItem,
  RefreshHistoryEntry,
  StdDatabase,
  UiLang,
} from './types/umh';
import { validateAndSanitizeAssyPayloads } from './utils/excelParser';
import { computeAssyManualEditDiff, createMasterChangeEntry } from './utils/masterDiffEngine';
import { PdfLayoutMode } from './utils/pdfExporter';
import {
  CLOUD_LAZY_SECTION_TTL_MS,
  CLOUD_MASTER_TTL_MS,
  broadcastCloudSyncEvent,
  deleteCloudDetailCacheIds,
  hydrateLocalWorkspaceFromIdb,
  loadAssyRecords,
  loadAutoCutList,
  loadCloudCatalogCache,
  loadCloudDetailCacheMap,
  loadCloudDetailVersionMap,
  loadCloudHistoryCache,
  loadCloudMasterCache,
  loadCloudRecycleCache,
  loadFeederList,
  loadLastPicName,
  loadMasterChangeHistory,
  loadPendingMasterSync,
  loadRecycleBin,
  loadRefreshHistory,
  loadStdDatabase,
  putCloudDetailCacheRecords,
  saveAssyPayloads,
  saveAutoCutList,
  saveCloudCatalogCache,
  saveCloudHistoryCache,
  saveCloudMasterCache,
  saveCloudRecycleCache,
  saveLastPicName,
  saveMasterChangeHistory,
  savePendingMasterSync,
  saveRecycleBin,
  saveRefreshHistory,
  saveStdDatabase,
  saveFeederList,
  subscribeCrossTabCloudSync,
} from './utils/storage';

interface GlobalToast {
  id: number;
  message: string;
  tone: 'success' | 'info' | 'warning';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [stdDb, setStdDb] = useState<StdDatabase>(() => loadStdDatabase());
  const [autoCutList, setAutoCutList] = useState<AutoCutItem[]>(() => loadAutoCutList());
  const [feederList, setFeederList] = useState<FeederItem[]>(() => loadFeederList());

  // Offline/local full list (used when not signed in to Firebase)
  const [localRecords, setLocalRecords] = useState<AssyRecord[]>(() =>
    loadAssyRecords(loadStdDatabase(), loadAutoCutList(), loadFeederList())
  );

  // Low-read Sharded Cloud Catalog + IndexedDB detail cache
  const [cloudCatalogEntries, setCloudCatalogEntries] = useState<AssyCatalogEntry[]>([]);
  const [cloudCatalogShardCount, setCloudCatalogShardCount] = useState<number>(0);
  const [pageIndex, setPageIndex] = useState<number>(0);
  const [isLoadingAssyPage, setIsLoadingAssyPage] = useState<boolean>(false);
  const loadedCatalogRevisionRef = useRef<string>('');
  const catalogSyncInFlightRef = useRef<boolean>(false);

  const catalogStubRecords = useMemo(
    () => cloudCatalogEntries.map(catalogEntryToStubAssyRecord),
    [cloudCatalogEntries]
  );

  const [hasPendingMasterChanges, setHasPendingMasterChanges] = useState<boolean>(() =>
    loadPendingMasterSync()
  );
  const [refreshHistory, setRefreshHistory] = useState<RefreshHistoryEntry[]>(() =>
    loadRefreshHistory()
  );
  const [masterChangeHistory, setMasterChangeHistory] = useState<MasterChangeHistoryEntry[]>(() =>
    loadMasterChangeHistory()
  );
  const [recycleBin, setRecycleBin] = useState<RecycleBinItem[]>(() => loadRecycleBin());

  // Firebase Auth & Sync state
  const [idbReady, setIdbReady] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [cloudReady, setCloudReady] = useState(false);
  const [cloudQuotaPaused, setCloudQuotaPaused] = useState(false);
  const [cloudNotice, setCloudNotice] = useState<string | null>(null);
  const [recycleBinNeedsRulesPublish, setRecycleBinNeedsRulesPublish] = useState(false);
  const [copiedRulesBanner, setCopiedRulesBanner] = useState(false);
  const [cloudRetryNonce, setCloudRetryNonce] = useState(0);
  const [isManualCloudSyncing, setIsManualCloudSyncing] = useState(false);
  const [dismissLoginHint, setDismissLoginHint] = useState(false);
  const [fatalCloudError, setFatalCloudError] = useState<Error | null>(null);

  const lastMasterSyncAtRef = useRef<number>(0);
  const lastHistorySyncAtRef = useRef<number>(0);
  const lastRecycleSyncAtRef = useRef<number>(0);
  const lastManualSyncClickAtRef = useRef<number>(0);
  const masterSyncInFlightRef = useRef<boolean>(false);

  if (fatalCloudError) {
    throw fatalCloudError;
  }

  // Modals & Toast
  const [wizardOpen, setWizardOpen] = useState(false);
  const [editingPayload, setEditingPayload] = useState<AssyInputPayload | null>(null);
  const [editingOriginalRecord, setEditingOriginalRecord] = useState<AssyRecord | null>(null);

  // Draft preview state opened right after InputWizardModal calculation BEFORE saving to DB
  const [draftPreviewState, setDraftPreviewState] = useState<{
    record: AssyRecord;
    originalRecord: AssyRecord | null;
    duplicateWarning: DuplicateAssyMatch | null;
  } | null>(null);

  const [detailRecord, setDetailRecord] = useState<AssyRecord | null>(null);
  const [pdfPreview, setPdfPreview] = useState<{
    record?: AssyRecord;
    records?: AssyRecord[];
    mode?: AllowanceMode;
    lang: UiLang;
    layout: PdfLayoutMode;
  } | null>(null);
  const [refreshModalOpen, setRefreshModalOpen] = useState(false);
  const [refreshModalRecords, setRefreshModalRecords] = useState<AssyRecord[]>([]);
  const [refreshModalOptions, setRefreshModalOptions] = useState<{
    applyDefaultLot: boolean;
    selectAll: boolean;
  }>({ applyDefaultLot: false, selectAll: false });
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [masterHistoryModal, setMasterHistoryModal] = useState<{
    open: boolean;
    category: 'all' | MasterChangeCategory;
  }>({ open: false, category: 'all' });
  const [pdfHistoryEntry, setPdfHistoryEntry] = useState<RefreshHistoryEntry | null>(null);
  const [refreshNotice, setRefreshNotice] = useState<string | null>(null);
  const [globalToast, setGlobalToast] = useState<GlobalToast | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const currentUserName = getGoogleUserDisplayName(authUser);
  const cloudActor = authUser ? toCloudActor(authUser) : null;
  const isCloudActive = Boolean(authUser && authUser.emailVerified && cloudReady);

  const showToast = useCallback(
    (message: string, tone: 'success' | 'info' | 'warning' = 'success') => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      const next: GlobalToast = { id: Date.now(), message, tone };
      setGlobalToast(next);
      toastTimerRef.current = setTimeout(() => {
        setGlobalToast((cur) => (cur?.id === next.id ? null : cur));
      }, 4500);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Latest local state snapshot ref for synchronous master sync & initial cloud seeding
  const localSnapshotRef = useRef({
    stdDb,
    autoCutList,
    feederList,
    localRecords,
    cloudCatalogEntries,
    cloudCatalogShardCount,
    refreshHistory,
    recycleBin,
    hasPendingMasterChanges,
    pageIndex,
  });
  localSnapshotRef.current = {
    stdDb,
    autoCutList,
    feederList,
    localRecords,
    cloudCatalogEntries,
    cloudCatalogShardCount,
    refreshHistory,
    recycleBin,
    hasPendingMasterChanges,
    pageIndex,
  };

  const handleCopyFirestoreRules = async (): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(FIRESTORE_RULES_SOURCE);
      return true;
    } catch {
      return false;
    }
  };

  const handleCloudMutationError = useCallback((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    const lowerMsg = msg.toLowerCase();
    if (isRecycleBinPermissionError(err)) {
      setRecycleBinNeedsRulesPublish(true);
      return;
    }
    if (
      lowerMsg.includes('permission-denied') ||
      lowerMsg.includes('permission_denied') ||
      lowerMsg.includes('missing or insufficient permissions')
    ) {
      setCloudReady(false);
      setRecycleBinNeedsRulesPublish(true);
      setCloudNotice(
        'Akses Firestore ditolak (PERMISSION_DENIED). Pastikan Firestore Rules pada proyek Firebase Anda sudah dipublikasikan dan email akun Google Anda terverifikasi.'
      );
      return;
    }
    if (isOfflineOrNetworkError(err)) {
      setCloudReady(false);
      setCloudNotice(
        'Koneksi ke server database sedang offline atau lambat. Anda tetap dapat bekerja dengan data lokal — klik "Sinkronkan Ulang" saat jaringan stabil.'
      );
      return;
    }
    if (isQuotaExceededError(err)) {
      setCloudQuotaPaused(true);
      setCloudReady(false);
      setCloudNotice(
        'Kuota baca harian gratis Firestore (50.000 reads/hari) telah tercapai dan akan di-reset besok. Sinkronisasi cloud dijeda sementara agar Anda tetap dapat bekerja dengan cache lokal IndexedDB.'
      );
      return;
    }
    setFatalCloudError(err instanceof Error ? err : new Error(msg));
  }, []);

  const pendingCatalogCfgRef = useRef<{
    catalogReady?: boolean;
    catalogRevision?: string;
    catalogShardCount?: number;
    stdDb: StdDatabase;
    autoCutList: AutoCutItem[];
    feederList: FeederItem[];
  } | null>(null);
  const inFlightAssyFetchRef = useRef<Map<string, Promise<AssyRecord | null>>>(new Map());

  const syncCatalogFromRevision = useCallback(
    async (cfg: {
      catalogReady?: boolean;
      catalogRevision?: string;
      catalogShardCount?: number;
      stdDb: StdDatabase;
      autoCutList: AutoCutItem[];
      feederList: FeederItem[];
    }) => {
      const rev = cfg.catalogRevision || '';
      if (cfg.catalogReady && rev && loadedCatalogRevisionRef.current === rev) {
        return;
      }

      if (catalogSyncInFlightRef.current) {
        // Queue latest revision so remote updates arriving mid-sync are never dropped or overlapped
        pendingCatalogCfgRef.current = cfg;
        return;
      }

      catalogSyncInFlightRef.current = true;
      setIsLoadingAssyPage(true);
      try {
        if (cfg.catalogReady && rev) {
          const cached = await loadCloudCatalogCache();
          if (cached && cached.revision === rev) {
            setCloudCatalogEntries(cached.entries);
            setCloudCatalogShardCount(cfg.catalogShardCount ?? 1);
            loadedCatalogRevisionRef.current = rev;
            return;
          }

          // Anti-thundering-herd jitter when reacting to a live remote revision bump while already loaded
          if (loadedCatalogRevisionRef.current) {
            const jitterMs = 120 + Math.floor(Math.random() * 360);
            await new Promise((resolve) => setTimeout(resolve, jitterMs));
            if (loadedCatalogRevisionRef.current === rev) return;
          }

          const cloudEntries = await fetchAssyCatalogFromCloud();
          const shardCount =
            cfg.catalogShardCount ?? Math.max(1, Math.ceil(cloudEntries.length / 600));
          setCloudCatalogEntries(cloudEntries);
          setCloudCatalogShardCount(shardCount);
          loadedCatalogRevisionRef.current = rev;
          await saveCloudCatalogCache(rev, cloudEntries);
          broadcastCloudSyncEvent({ type: 'catalog_updated', revision: rev, shardCount });
          return;
        }

        // One-time bootstrap for legacy DB without assyCatalog shards yet
        if (!authUser) return;
        const actor = toCloudActor(authUser);
        const built = await rebuildAssyCatalogFromCloud(
          actor,
          cfg.stdDb,
          cfg.autoCutList,
          cfg.feederList
        );
        setCloudCatalogEntries(built.entries);
        setCloudCatalogShardCount(built.shardCount);
        loadedCatalogRevisionRef.current = built.revision;
        await saveCloudCatalogCache(built.revision, built.entries);
        await putCloudDetailCacheRecords(built.fullRecords);
        broadcastCloudSyncEvent({
          type: 'catalog_updated',
          revision: built.revision,
          shardCount: built.shardCount,
        });
      } catch (err) {
        handleCloudMutationError(err);
      } finally {
        catalogSyncInFlightRef.current = false;
        setIsLoadingAssyPage(false);
        const queued = pendingCatalogCfgRef.current;
        if (queued) {
          pendingCatalogCfgRef.current = null;
          if (!queued.catalogReady || queued.catalogRevision !== loadedCatalogRevisionRef.current) {
            void syncCatalogFromRevision(queued);
          }
        }
      }
    },
    [authUser, handleCloudMutationError]
  );

  const persistMasterCacheSnapshot = useCallback(
    async (
      overrides?: Partial<{
        stdDb: StdDatabase;
        autoCutList: AutoCutItem[];
        feederList: FeederItem[];
        pendingMasterSync: boolean;
        catalogRevision: string;
        catalogReady: boolean;
        catalogShardCount: number;
      }>,
      fetchedAt = Date.now(),
      broadcast = true
    ) => {
      const snap = localSnapshotRef.current;
      const rev = overrides?.catalogRevision ?? loadedCatalogRevisionRef.current;
      const shardCount = overrides?.catalogShardCount ?? snap.cloudCatalogShardCount;
      await saveCloudMasterCache(
        {
          stdDb: overrides?.stdDb ?? snap.stdDb,
          autoCutList: overrides?.autoCutList ?? snap.autoCutList,
          feederList: overrides?.feederList ?? snap.feederList,
          pendingMasterSync: overrides?.pendingMasterSync ?? snap.hasPendingMasterChanges,
          ...(rev ? { catalogRevision: rev, catalogReady: overrides?.catalogReady ?? true } : {}),
          ...(shardCount > 0 ? { catalogShardCount: shardCount } : {}),
        },
        fetchedAt
      );
      lastMasterSyncAtRef.current = fetchedAt;
      if (broadcast) {
        broadcastCloudSyncEvent({ type: 'master_updated', fetchedAt });
      }
    },
    []
  );

  const applyMasterConfigFromCloud = useCallback(
    async (cfg: CloudMasterConfig, fetchedAt = Date.now(), broadcast = true) => {
      localSnapshotRef.current.stdDb = cfg.stdDb;
      localSnapshotRef.current.autoCutList = cfg.autoCutList;
      localSnapshotRef.current.feederList = cfg.feederList;
      setStdDb(cfg.stdDb);
      saveStdDatabase(cfg.stdDb);
      setAutoCutList(cfg.autoCutList);
      saveAutoCutList(cfg.autoCutList);
      setFeederList(cfg.feederList);
      saveFeederList(cfg.feederList);
      if (typeof cfg.pendingMasterSync === 'boolean') {
        localSnapshotRef.current.hasPendingMasterChanges = cfg.pendingMasterSync;
        setHasPendingMasterChanges(cfg.pendingMasterSync);
        savePendingMasterSync(cfg.pendingMasterSync);
      }
      await saveCloudMasterCache(
        {
          stdDb: cfg.stdDb,
          autoCutList: cfg.autoCutList,
          feederList: cfg.feederList,
          pendingMasterSync: cfg.pendingMasterSync,
          updatedByName: cfg.updatedByName,
          catalogRevision: cfg.catalogRevision,
          catalogReady: cfg.catalogReady,
          catalogShardCount: cfg.catalogShardCount,
        },
        fetchedAt
      );
      lastMasterSyncAtRef.current = fetchedAt;
      if (broadcast) {
        broadcastCloudSyncEvent({ type: 'master_updated', fetchedAt });
      }
      await syncCatalogFromRevision(cfg);
    },
    [syncCatalogFromRevision]
  );

  // Lazy one-time fetcher for Refresh & Master Change History (5-min IndexedDB TTL)
  const syncHistoryFromCloud = useCallback(
    async (force = false) => {
      if (!authUser || !authUser.emailVerified || cloudQuotaPaused) return;
      const now = Date.now();
      if (!force && now - lastHistorySyncAtRef.current < CLOUD_LAZY_SECTION_TTL_MS) {
        return;
      }
      if (!force) {
        const cachedHist = await loadCloudHistoryCache();
        if (cachedHist && now - cachedHist.fetchedAt < CLOUD_LAZY_SECTION_TTL_MS) {
          setRefreshHistory(cachedHist.refreshHistory);
          saveRefreshHistory(cachedHist.refreshHistory);
          setMasterChangeHistory(cachedHist.masterChangeHistory);
          saveMasterChangeHistory(cachedHist.masterChangeHistory);
          lastHistorySyncAtRef.current = cachedHist.fetchedAt;
          return;
        }
      }
      try {
        const { refreshHistory: cloudHistory, masterChangeHistory: cloudMasterHist } =
          await fetchRefreshHistoryOnce(30);
        const fetchedAt = Date.now();
        setRefreshHistory(cloudHistory);
        saveRefreshHistory(cloudHistory);
        setMasterChangeHistory(cloudMasterHist);
        saveMasterChangeHistory(cloudMasterHist);
        await saveCloudHistoryCache(cloudHistory, cloudMasterHist, fetchedAt);
        lastHistorySyncAtRef.current = fetchedAt;
        broadcastCloudSyncEvent({ type: 'history_updated', fetchedAt });
      } catch (err) {
        handleCloudMutationError(err);
      }
    },
    [authUser, cloudQuotaPaused, handleCloudMutationError]
  );

  // Lazy one-time fetcher for Recycle Bin (5-min IndexedDB TTL; only runs when Recycle Bin tab is opened)
  const syncRecycleBinFromCloud = useCallback(
    async (force = false) => {
      if (!authUser || !authUser.emailVerified || cloudQuotaPaused) return;
      const now = Date.now();
      if (!force && now - lastRecycleSyncAtRef.current < CLOUD_LAZY_SECTION_TTL_MS) {
        return;
      }
      if (!force) {
        const cachedBin = await loadCloudRecycleCache();
        if (cachedBin && now - cachedBin.fetchedAt < CLOUD_LAZY_SECTION_TTL_MS) {
          setRecycleBinNeedsRulesPublish(!cachedBin.cloudAvailable);
          setRecycleBin((prev) => {
            const inPlaceOnly = prev.filter((b) => b.id.startsWith('inplace_'));
            const merged = [...cachedBin.items, ...inPlaceOnly].sort((a, b) =>
              b.deletedAt.localeCompare(a.deletedAt)
            );
            saveRecycleBin(merged);
            return merged;
          });
          lastRecycleSyncAtRef.current = cachedBin.fetchedAt;
          return;
        }
      }
      try {
        const res = await fetchRecycleBinOnce(30);
        const fetchedAt = Date.now();
        setRecycleBinNeedsRulesPublish(!res.cloudAvailable);
        if (res.cloudAvailable) {
          setRecycleBin((prev) => {
            const inPlaceOnly = prev.filter((b) => b.id.startsWith('inplace_'));
            const merged = [...res.items, ...inPlaceOnly].sort((a, b) =>
              b.deletedAt.localeCompare(a.deletedAt)
            );
            saveRecycleBin(merged);
            return merged;
          });
        }
        await saveCloudRecycleCache(res.items, res.cloudAvailable, fetchedAt);
        lastRecycleSyncAtRef.current = fetchedAt;
        broadcastCloudSyncEvent({ type: 'recycle_updated', fetchedAt });
      } catch (err) {
        handleCloudMutationError(err);
      }
    },
    [authUser, cloudQuotaPaused, handleCloudMutationError]
  );

  // TTL-gated master + catalog pull (0 reads if IndexedDB cache is fresh within 3 minutes)
  const syncMasterAndCatalogFromCloud = useCallback(
    async (force = false) => {
      if (!authUser || !authUser.emailVerified || cloudQuotaPaused) return;
      if (masterSyncInFlightRef.current) return;

      const now = Date.now();
      if (!force) {
        const cachedMaster = await loadCloudMasterCache();
        if (cachedMaster && now - cachedMaster.fetchedAt < CLOUD_MASTER_TTL_MS) {
          lastMasterSyncAtRef.current = cachedMaster.fetchedAt;
          const rev = cachedMaster.catalogRevision || '';
          if (!cachedMaster.catalogReady || !rev || loadedCatalogRevisionRef.current === rev) {
            return;
          }
          await syncCatalogFromRevision(cachedMaster);
          return;
        }
      }

      masterSyncInFlightRef.current = true;
      try {
        const cfg = await fetchMasterConfigOnce(DEFAULT_STD_DATABASE);
        if (cfg) {
          await applyMasterConfigFromCloud(cfg, Date.now(), true);
        }
      } catch (err) {
        handleCloudMutationError(err);
      } finally {
        masterSyncInFlightRef.current = false;
      }
    },
    [
      applyMasterConfigFromCloud,
      authUser,
      cloudQuotaPaused,
      handleCloudMutationError,
      syncCatalogFromRevision,
    ]
  );

  // Hydrate offline workspace from IndexedDB (and purge any legacy localStorage keys)
  useEffect(() => {
    let active = true;
    void hydrateLocalWorkspaceFromIdb().then((ws) => {
      if (!active) return;
      localSnapshotRef.current.stdDb = ws.stdDb;
      localSnapshotRef.current.autoCutList = ws.autoCutList;
      localSnapshotRef.current.feederList = ws.feederList;
      localSnapshotRef.current.localRecords = ws.records;
      localSnapshotRef.current.refreshHistory = ws.refreshHistory;
      localSnapshotRef.current.recycleBin = ws.recycleBin;
      localSnapshotRef.current.hasPendingMasterChanges = ws.pendingMasterSync;

      setStdDb(ws.stdDb);
      setAutoCutList(ws.autoCutList);
      setFeederList(ws.feederList);
      setLocalRecords(ws.records);
      setRefreshHistory(ws.refreshHistory);
      setMasterChangeHistory(ws.masterChangeHistory);
      setRecycleBin(ws.recycleBin);
      setHasPendingMasterChanges(ws.pendingMasterSync);
      setIdbReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Auth listener
  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
      if (user) {
        const displayName = getGoogleUserDisplayName(user);
        if (displayName) saveLastPicName(displayName);
      } else {
        setCloudReady(false);
        setPageIndex(0);
        loadedCatalogRevisionRef.current = '';
        lastMasterSyncAtRef.current = 0;
        lastHistorySyncAtRef.current = 0;
        lastRecycleSyncAtRef.current = 0;
      }
    });
    return () => unsubAuth();
  }, []);

  // Cross-tab BroadcastChannel sync so multiple open tabs share IndexedDB updates with 0 extra reads
  useEffect(() => {
    if (!idbReady) return;
    return subscribeCrossTabCloudSync((msg) => {
      if (msg.type === 'master_updated') {
        void loadCloudMasterCache().then((cached) => {
          if (!cached || cached.fetchedAt <= lastMasterSyncAtRef.current) return;
          lastMasterSyncAtRef.current = cached.fetchedAt;
          localSnapshotRef.current.stdDb = cached.stdDb;
          localSnapshotRef.current.autoCutList = cached.autoCutList;
          localSnapshotRef.current.feederList = cached.feederList;
          setStdDb(cached.stdDb);
          setAutoCutList(cached.autoCutList);
          setFeederList(cached.feederList);
          if (typeof cached.pendingMasterSync === 'boolean') {
            localSnapshotRef.current.hasPendingMasterChanges = cached.pendingMasterSync;
            setHasPendingMasterChanges(cached.pendingMasterSync);
          }
          if (cached.catalogRevision && cached.catalogRevision !== loadedCatalogRevisionRef.current) {
            void loadCloudCatalogCache().then((cat) => {
              if (cat && cat.revision === cached.catalogRevision) {
                loadedCatalogRevisionRef.current = cat.revision;
                localSnapshotRef.current.cloudCatalogEntries = cat.entries;
                setCloudCatalogEntries(cat.entries);
                setCloudCatalogShardCount(cached.catalogShardCount ?? 1);
              }
            });
          }
        });
      } else if (msg.type === 'catalog_updated') {
        void loadCloudCatalogCache().then((cat) => {
          if (!cat || cat.revision === loadedCatalogRevisionRef.current) return;
          loadedCatalogRevisionRef.current = cat.revision;
          localSnapshotRef.current.cloudCatalogEntries = cat.entries;
          localSnapshotRef.current.cloudCatalogShardCount = msg.shardCount;
          setCloudCatalogEntries(cat.entries);
          setCloudCatalogShardCount(msg.shardCount);
        });
      } else if (msg.type === 'history_updated') {
        void loadCloudHistoryCache().then((hist) => {
          if (!hist || hist.fetchedAt <= lastHistorySyncAtRef.current) return;
          lastHistorySyncAtRef.current = hist.fetchedAt;
          setRefreshHistory(hist.refreshHistory);
          setMasterChangeHistory(hist.masterChangeHistory);
        });
      } else if (msg.type === 'recycle_updated') {
        void loadCloudRecycleCache().then((bin) => {
          if (!bin || bin.fetchedAt <= lastRecycleSyncAtRef.current) return;
          lastRecycleSyncAtRef.current = bin.fetchedAt;
          setRecycleBinNeedsRulesPublish(!bin.cloudAvailable);
          setRecycleBin(bin.items);
        });
      }
    });
  }, [idbReady]);

  // Refresh-resistant quota-minimal cloud bootstrap (ZERO always-on onSnapshot fanout; 0 reads on F5 within TTL!)
  useEffect(() => {
    if (!idbReady || !authReady || !authUser || !authUser.emailVerified) {
      return;
    }

    let cancelled = false;

    if (cloudQuotaPaused) {
      void loadCloudCatalogCache().then((cachedCat) => {
        if (!cancelled && cachedCat && cachedCat.entries.length > 0) {
          setCloudCatalogEntries(cachedCat.entries);
          loadedCatalogRevisionRef.current = cachedCat.revision;
        }
      });
      return () => {
        cancelled = true;
      };
    }

    const setupCloud = async () => {
      try {
        // 1. Pre-warm EVERYTHING instantly from IndexedDB (0 Firestore reads!)
        const [cachedMaster, cachedCat, cachedHist, cachedBin] = await Promise.all([
          loadCloudMasterCache(),
          loadCloudCatalogCache(),
          loadCloudHistoryCache(),
          loadCloudRecycleCache(),
        ]);
        if (cancelled) return;

        if (cachedCat && cachedCat.entries.length > 0) {
          localSnapshotRef.current.cloudCatalogEntries = cachedCat.entries;
          setCloudCatalogEntries(cachedCat.entries);
          loadedCatalogRevisionRef.current = cachedCat.revision;
        }
        if (cachedMaster) {
          localSnapshotRef.current.stdDb = cachedMaster.stdDb;
          localSnapshotRef.current.autoCutList = cachedMaster.autoCutList;
          localSnapshotRef.current.feederList = cachedMaster.feederList;
          setStdDb(cachedMaster.stdDb);
          setAutoCutList(cachedMaster.autoCutList);
          setFeederList(cachedMaster.feederList);
          if (typeof cachedMaster.pendingMasterSync === 'boolean') {
            localSnapshotRef.current.hasPendingMasterChanges = cachedMaster.pendingMasterSync;
            setHasPendingMasterChanges(cachedMaster.pendingMasterSync);
          }
          if (typeof cachedMaster.catalogShardCount === 'number') {
            localSnapshotRef.current.cloudCatalogShardCount = cachedMaster.catalogShardCount;
            setCloudCatalogShardCount(cachedMaster.catalogShardCount);
          }
          lastMasterSyncAtRef.current = cachedMaster.fetchedAt;
        }
        if (cachedHist) {
          setRefreshHistory(cachedHist.refreshHistory);
          setMasterChangeHistory(cachedHist.masterChangeHistory);
          lastHistorySyncAtRef.current = cachedHist.fetchedAt;
        }
        if (cachedBin) {
          setRecycleBinNeedsRulesPublish(!cachedBin.cloudAvailable);
          setRecycleBin(cachedBin.items);
          lastRecycleSyncAtRef.current = cachedBin.fetchedAt;
        }

        // 2. One-time per-24h workspace check (0 Firestore reads on F5 reloads!)
        const snap = localSnapshotRef.current;
        const initRes = await initializeCloudWorkspace(
          authUser,
          {
            stdDb: snap.stdDb,
            autoCutList: snap.autoCutList,
            feederList: snap.feederList,
            records: snap.localRecords,
            refreshHistory: snap.refreshHistory,
            recycleBin: snap.recycleBin,
            lastPicName: getGoogleUserDisplayName(authUser) || loadLastPicName(),
            pendingMasterSync: snap.hasPendingMasterChanges,
          },
          { skipIfCached: cloudRetryNonce === 0 }
        );
        if (cancelled) return;

        if (!initRes.recycleBinCloudAvailable) {
          setRecycleBinNeedsRulesPublish(true);
        }

        // 3. Reuse masterConfig if init just loaded it; otherwise honor 3-min IndexedDB TTL (0 reads on F5!)
        const isForceRetry = cloudRetryNonce > 0;
        const isMasterCacheFresh =
          !isForceRetry &&
          Boolean(cachedMaster) &&
          Date.now() - (cachedMaster?.fetchedAt ?? 0) < CLOUD_MASTER_TTL_MS;

        if (initRes.masterConfig) {
          await applyMasterConfigFromCloud(initRes.masterConfig, Date.now(), true);
        } else if (isMasterCacheFresh && cachedMaster) {
          // Master cache is still fresh (<3 min): 0 Firestore reads for masterConfigs/shared!
          // Only fetch assyCatalog if local catalog cache doesn't match the cached revision yet.
          const rev = cachedMaster.catalogRevision || '';
          if (cachedMaster.catalogReady && rev && loadedCatalogRevisionRef.current !== rev) {
            await syncCatalogFromRevision(cachedMaster);
          } else if (!cachedMaster.catalogReady) {
            await syncCatalogFromRevision(cachedMaster);
          }
        } else {
          const liveMaster = await fetchMasterConfigOnce(DEFAULT_STD_DATABASE);
          if (!cancelled && liveMaster) {
            await applyMasterConfigFromCloud(liveMaster, Date.now(), true);
          }
        }

        if (cancelled) return;
        setCloudReady(true);
        setCloudNotice(null);
      } catch (err) {
        if (!cancelled) {
          handleCloudMutationError(err);
        }
      }
    };

    void setupCloud();

    return () => {
      cancelled = true;
    };
  }, [
    idbReady,
    authReady,
    authUser,
    cloudQuotaPaused,
    cloudRetryNonce,
    applyMasterConfigFromCloud,
    handleCloudMutationError,
    syncCatalogFromRevision,
  ]);

  // Lazy-fetch Recycle Bin ONLY when the user actually navigates to the Recycle Bin tab (and cache is stale)
  useEffect(() => {
    if (activeTab === 'recycle_bin' && isCloudActive) {
      void syncRecycleBinFromCloud(false);
    }
  }, [activeTab, isCloudActive, syncRecycleBinFromCloud]);

  // Visibility-aware soft refresh when user returns to an idle tab after TTL expires (with anti-stampede jitter)
  useEffect(() => {
    if (!isCloudActive || cloudQuotaPaused) return;
    let jitterTimer: ReturnType<typeof setTimeout> | null = null;

    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastMasterSyncAtRef.current < CLOUD_MASTER_TTL_MS) return;
      if (jitterTimer) clearTimeout(jitterTimer);
      const jitterMs = 300 + Math.floor(Math.random() * 900);
      jitterTimer = setTimeout(() => {
        jitterTimer = null;
        if (document.visibilityState === 'visible') {
          void syncMasterAndCatalogFromCloud(false);
        }
      }, jitterMs);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      if (jitterTimer) clearTimeout(jitterTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [cloudQuotaPaused, isCloudActive, syncMasterAndCatalogFromCloud]);

  // Automatically retry cloud sync when browser regains connectivity
  useEffect(() => {
    if (!authUser || !authUser.emailVerified || cloudReady || cloudQuotaPaused) return;
    const handleOnline = () => {
      setCloudNotice(null);
      setCloudRetryNonce((n) => n + 1);
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [authUser, cloudQuotaPaused, cloudReady]);

  // Explicit on-demand Cloud Sync button handler (15s anti-spam cooldown)
  const handleManualCloudSync = async () => {
    if (!authUser || !authUser.emailVerified || isManualCloudSyncing) return;
    const now = Date.now();
    if (now - lastManualSyncClickAtRef.current < 15_000) {
      showToast('Data baru saja disinkronkan. Tunggu beberapa detik sebelum menyinkronkan ulang.', 'info');
      return;
    }
    lastManualSyncClickAtRef.current = now;
    setIsManualCloudSyncing(true);
    setCloudQuotaPaused(false);
    setCloudNotice(null);
    try {
      await syncMasterAndCatalogFromCloud(true);
      if (activeTab === 'recycle_bin') {
        await syncRecycleBinFromCloud(true);
      }
      if (historyModalOpen || masterHistoryModal.open) {
        await syncHistoryFromCloud(true);
      }
      setCloudReady(true);
      showToast('Data terbaru berhasil disinkronkan dari Firebase.');
    } finally {
      setIsManualCloudSyncing(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    setCloudQuotaPaused(false);
    setCloudNotice(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      const host = typeof window !== 'undefined' ? window.location.hostname : '';

      if (code === 'auth/popup-closed-by-user' || msg.includes('popup-closed-by-user')) {
        return;
      }
      if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
        setCloudNotice(
          `Domain "${host}" belum diizinkan di Firebase Authentication. Tambahkan "${host}" di Firebase Console → Authentication → Settings → Authorized domains.`
        );
      } else if (code === 'auth/operation-not-allowed' || msg.includes('operation-not-allowed')) {
        setCloudNotice(
          'Provider Login Google belum diaktifkan di Firebase Console → Authentication → Sign-in method.'
        );
      } else if (code === 'auth/popup-blocked' || msg.includes('popup-blocked')) {
        setCloudNotice(
          'Pop-up login Google diblokir oleh browser. Izinkan pop-up untuk situs ini lalu coba masuk lagi.'
        );
      } else if (code === 'auth/invalid-api-key' || msg.includes('invalid-api-key')) {
        setCloudNotice(
          'Konfigurasi VITE_FIREBASE_API_KEY belum terbaca. Pastikan environment variable Firebase sudah terpasang saat build/dev.'
        );
      } else {
        setCloudNotice(`Gagal masuk Google: ${msg}`);
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleSignOut = async () => {
    setAuthBusy(true);
    try {
      await signOut(auth);
      setCloudReady(false);
      setCloudQuotaPaused(false);
      setCloudNotice(null);
    } finally {
      setAuthBusy(false);
    }
  };

  const masterCloudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (masterCloudTimerRef.current) {
        clearTimeout(masterCloudTimerRef.current);
      }
    };
  }, []);

  const syncMasterToCloud = (immediate: boolean) => {
    if (!isCloudActive || !cloudActor) return;
    if (masterCloudTimerRef.current) {
      clearTimeout(masterCloudTimerRef.current);
      masterCloudTimerRef.current = null;
    }
    const actor = cloudActor;
    const flush = () => {
      const snap = localSnapshotRef.current;
      void saveMasterConfigToCloud(
        actor,
        snap.stdDb,
        snap.autoCutList,
        snap.feederList,
        snap.hasPendingMasterChanges
      )
        .then(() => persistMasterCacheSnapshot(undefined, Date.now(), true))
        .catch(handleCloudMutationError);
    };
    if (immediate) {
      flush();
    } else {
      masterCloudTimerRef.current = setTimeout(() => {
        masterCloudTimerRef.current = null;
        flush();
      }, 1500);
    }
  };

  // Updates pendingMasterSync locally; saveMasterConfigToCloud persists it in the same single write (eliminates double-writes!)
  const markMasterChanged = () => {
    setHasPendingMasterChanges(true);
    localSnapshotRef.current.hasPendingMasterChanges = true;
    savePendingMasterSync(true);
  };

  const handleSaveStdDb = (nextDb: StdDatabase) => {
    localSnapshotRef.current.stdDb = nextDb;
    setStdDb(nextDb);
    saveStdDatabase(nextDb);
    markMasterChanged();
    syncMasterToCloud(true);
  };

  const handleUpdateAutoCut = (nextList: AutoCutItem[], immediate = true) => {
    localSnapshotRef.current.autoCutList = nextList;
    setAutoCutList(nextList);
    saveAutoCutList(nextList);
    markMasterChanged();
    syncMasterToCloud(immediate);
  };

  const handleUpdateFeeder = (nextList: FeederItem[], immediate = true) => {
    localSnapshotRef.current.feederList = nextList;
    setFeederList(nextList);
    saveFeederList(nextList);
    markMasterChanged();
    syncMasterToCloud(immediate);
  };

  const recordMasterHistoryEntries = (entries: MasterChangeHistoryEntry[]) => {
    if (entries.length === 0) return;
    const stampedEntries = currentUserName
      ? entries.map((e) => ({ ...e, responsibleName: currentUserName }))
      : entries;

    setMasterChangeHistory((prev) => {
      const next = [...stampedEntries, ...prev];
      saveMasterChangeHistory(next);
      void saveCloudHistoryCache(localSnapshotRef.current.refreshHistory, next);
      broadcastCloudSyncEvent({ type: 'history_updated', fetchedAt: Date.now() });
      return next;
    });
    const pic = stampedEntries[0]?.responsibleName;
    if (pic) {
      saveLastPicName(pic);
    }
    if (isCloudActive && authUser) {
      const uid = authUser.uid;
      stampedEntries.forEach((entry) => {
        void createMasterChangeHistoryInCloud(uid, entry).catch(handleCloudMutationError);
      });
    }
  };

  const handleCommitStdBulkEdit = (
    nextDb: StdDatabase,
    entries: MasterChangeHistoryEntry[]
  ) => {
    handleSaveStdDb(nextDb);
    recordMasterHistoryEntries(entries);
    showToast('Perubahan Parameter STD berhasil disimpan & dicatat di Riwayat Perubahan.');
  };

  const handleDeleteMasterHistoryEntry = (id: string) => {
    setMasterChangeHistory((prev) => {
      const next = prev.filter((e) => e.id !== id);
      saveMasterChangeHistory(next);
      void saveCloudHistoryCache(localSnapshotRef.current.refreshHistory, next);
      broadcastCloudSyncEvent({ type: 'history_updated', fetchedAt: Date.now() });
      return next;
    });
    if (isCloudActive && authUser) {
      void deleteMasterChangeHistoryInCloud(id).catch(handleCloudMutationError);
    }
  };

  const handleClearMasterHistory = () => {
    if (masterChangeHistory.length === 0) return;
    const ids = masterChangeHistory.map((e) => e.id);
    setMasterChangeHistory([]);
    saveMasterChangeHistory([]);
    void saveCloudHistoryCache(localSnapshotRef.current.refreshHistory, []);
    broadcastCloudSyncEvent({ type: 'history_updated', fetchedAt: Date.now() });
    if (isCloudActive && authUser) {
      void clearMasterChangeHistoryInCloud(ids).catch(handleCloudMutationError);
    }
  };

  const applyCatalogMutation = useCallback(
    async (
      updater: AssyCatalogEntry[] | ((prev: AssyCatalogEntry[]) => AssyCatalogEntry[])
    ): Promise<AssyCatalogEntry[]> => {
      const prev = localSnapshotRef.current.cloudCatalogEntries;
      const rawNext = typeof updater === 'function' ? updater(prev) : updater;
      const next = [...rawNext].sort((a, b) =>
        (b.updatedAt || '').localeCompare(a.updatedAt || '')
      );
      localSnapshotRef.current.cloudCatalogEntries = next;
      setCloudCatalogEntries(next);

      const maxPage = Math.max(0, Math.ceil(next.length / ASSY_PAGE_SIZE) - 1);
      if (localSnapshotRef.current.pageIndex > maxPage) {
        setPageIndex(maxPage);
      }

      if (isCloudActive && cloudActor) {
        try {
          const { revision, shardCount } = await syncAssyCatalogShardsInCloud(
            cloudActor,
            next,
            localSnapshotRef.current.cloudCatalogShardCount
          );
          loadedCatalogRevisionRef.current = revision;
          localSnapshotRef.current.cloudCatalogShardCount = shardCount;
          setCloudCatalogShardCount(shardCount);
          await saveCloudCatalogCache(revision, next);
          await persistMasterCacheSnapshot(
            { catalogRevision: revision, catalogReady: true, catalogShardCount: shardCount },
            Date.now(),
            false
          );
          broadcastCloudSyncEvent({ type: 'catalog_updated', revision, shardCount });
        } catch (err) {
          handleCloudMutationError(err);
        }
      }
      return next;
    },
    [cloudActor, handleCloudMutationError, isCloudActive, persistMasterCacheSnapshot]
  );

  // Conflict-free atomic delta catalog sync for concurrent multi-user edits/deletes/refreshes
  const applyCatalogDeltaMutation = useCallback(
    async (delta: {
      upserts?: AssyCatalogEntry[];
      deleteIds?: string[];
    }): Promise<AssyCatalogEntry[]> => {
      const upserts = delta.upserts ?? [];
      const deleteIdSet = new Set(
        (delta.deleteIds ?? []).flatMap((id) => [id, toSharedDocId(id, 'assy')])
      );

      // Optimistic local merge for instant UI feedback
      const prev = localSnapshotRef.current.cloudCatalogEntries;
      const optimisticMap = new Map<string, AssyCatalogEntry>();
      prev.forEach((e) => {
        if (!deleteIdSet.has(e.id)) optimisticMap.set(e.id, e);
      });
      upserts.forEach((u) => {
        const cleanId = toSharedDocId(u.id, 'assy');
        optimisticMap.delete(u.id);
        optimisticMap.set(cleanId, { ...u, id: cleanId });
      });
      const optimisticNext = Array.from(optimisticMap.values()).sort((a, b) =>
        (b.updatedAt || '').localeCompare(a.updatedAt || '')
      );

      localSnapshotRef.current.cloudCatalogEntries = optimisticNext;
      setCloudCatalogEntries(optimisticNext);

      const maxPage = Math.max(0, Math.ceil(optimisticNext.length / ASSY_PAGE_SIZE) - 1);
      if (localSnapshotRef.current.pageIndex > maxPage) {
        setPageIndex(maxPage);
      }

      if (isCloudActive && cloudActor) {
        try {
          const { revision, shardCount, entries: serverMerged } = await mergeAssyCatalogDeltaInCloud(
            cloudActor,
            delta
          );
          loadedCatalogRevisionRef.current = revision;
          localSnapshotRef.current.cloudCatalogEntries = serverMerged;
          localSnapshotRef.current.cloudCatalogShardCount = shardCount;
          setCloudCatalogEntries(serverMerged);
          setCloudCatalogShardCount(shardCount);
          await saveCloudCatalogCache(revision, serverMerged);
          await persistMasterCacheSnapshot(
            { catalogRevision: revision, catalogReady: true, catalogShardCount: shardCount },
            Date.now(),
            false
          );
          broadcastCloudSyncEvent({ type: 'catalog_updated', revision, shardCount });
          return serverMerged;
        } catch (err) {
          handleCloudMutationError(err);
        }
      }
      return optimisticNext;
    },
    [cloudActor, handleCloudMutationError, isCloudActive, persistMasterCacheSnapshot]
  );

  // Lazy per-ID hydration using versioned IndexedDB detail cache first + in-flight request deduplication
  const ensureFullAssyRecords = useCallback(
    async (records: AssyRecord[]): Promise<AssyRecord[]> => {
      if (!isCloudActive || records.length === 0) {
        return records;
      }
      const needHydration = records.filter(
        (r) =>
          r._isCatalogStub ||
          (r.partList.length === 0 && r.ppcsList.length === 0 && r.assemblyCotList.length === 0)
      );
      if (needHydration.length === 0) {
        return records;
      }

      const snap = localSnapshotRef.current;
      const [cacheMap, versionMap] = await Promise.all([
        loadCloudDetailCacheMap(),
        loadCloudDetailVersionMap(),
      ]);
      const resolvedMap = new Map<string, AssyRecord>();
      const stubVersionByDocId: Record<string, string> = {};
      const missingIds: string[] = [];
      const awaitingInFlight: { id: string; promise: Promise<AssyRecord | null> }[] = [];

      needHydration.forEach((stub) => {
        const docId = toSharedDocId(stub.id, 'assy');
        if (stub.updatedAt) {
          stubVersionByDocId[docId] = stub.updatedAt;
          stubVersionByDocId[stub.id] = stub.updatedAt;
        }
        const cached = cacheMap[docId] || cacheMap[stub.id];
        const cachedVer = versionMap[docId] || versionMap[stub.id] || '';
        const isFresh =
          Boolean(cached && !cached._isCatalogStub) &&
          (!stub.updatedAt ||
            cached.updatedAt === stub.updatedAt ||
            cachedVer === stub.updatedAt);

        if (isFresh && cached) {
          resolvedMap.set(stub.id, cached);
          resolvedMap.set(docId, cached);
        } else {
          const existingReq = inFlightAssyFetchRef.current.get(docId);
          if (existingReq) {
            awaitingInFlight.push({ id: docId, promise: existingReq });
          } else {
            missingIds.push(docId);
          }
        }
      });

      if (awaitingInFlight.length > 0) {
        const waited = await Promise.all(awaitingInFlight.map((item) => item.promise));
        waited.forEach((rec, idx) => {
          if (rec) {
            resolvedMap.set(rec.id, rec);
            resolvedMap.set(awaitingInFlight[idx].id, rec);
          }
        });
      }

      if (missingIds.length > 0) {
        const uniqueMissing = Array.from(new Set(missingIds));
        let fetched: AssyRecord[] = [];
        // Only do a paginated collection scan when almost the entire large DB is missing from local IDB
        if (
          uniqueMissing.length > 200 &&
          snap.cloudCatalogEntries.length > 0 &&
          uniqueMissing.length >= snap.cloudCatalogEntries.length * 0.7
        ) {
          fetched = await fetchAllAssyRecordsFromCloud(
            snap.stdDb,
            snap.autoCutList,
            snap.feederList
          );
        } else if (uniqueMissing.length === 1) {
          const targetId = uniqueMissing[0];
          const singlePromise = fetchAssyRecordByIdFromCloud(
            targetId,
            snap.stdDb,
            snap.autoCutList,
            snap.feederList
          ).finally(() => {
            inFlightAssyFetchRef.current.delete(targetId);
          });
          inFlightAssyFetchRef.current.set(targetId, singlePromise);
          const single = await singlePromise;
          if (single) fetched = [single];
        } else {
          fetched = await fetchAssyRecordsByIdsFromCloud(
            uniqueMissing,
            snap.stdDb,
            snap.autoCutList,
            snap.feederList
          );
        }

        if (fetched.length > 0) {
          await putCloudDetailCacheRecords(fetched, stubVersionByDocId);
          fetched.forEach((rec) => {
            resolvedMap.set(rec.id, rec);
            resolvedMap.set(toSharedDocId(rec.id, 'assy'), rec);
          });
        }
      }

      return records.map(
        (rec) =>
          resolvedMap.get(rec.id) ||
          resolvedMap.get(toSharedDocId(rec.id, 'assy')) ||
          rec
      );
    },
    [isCloudActive]
  );

  const ensureFullAssyRecord = useCallback(
    async (record: AssyRecord): Promise<AssyRecord> => {
      const [full] = await ensureFullAssyRecords([record]);
      return full ?? record;
    },
    [ensureFullAssyRecords]
  );

  // On-demand full database fetch (uses IndexedDB detail cache first, only downloads uncached docs)
  const handleFetchAllAssyRecords = useCallback(async (): Promise<AssyRecord[]> => {
    if (isCloudActive) {
      if (catalogStubRecords.length > 0) {
        return ensureFullAssyRecords(catalogStubRecords);
      }
      const snap = localSnapshotRef.current;
      const all = await fetchAllAssyRecordsFromCloud(snap.stdDb, snap.autoCutList, snap.feederList);
      if (all.length > 0) {
        await putCloudDetailCacheRecords(all);
      }
      return all;
    }
    return localSnapshotRef.current.localRecords;
  }, [catalogStubRecords, ensureFullAssyRecords, isCloudActive]);

  // Duplicate Assy Number check across the entire shared database (0 Firestore reads via catalog!)
  const handleCheckDuplicateAssy = useCallback(
    async (assyNo: string, excludeId?: string): Promise<DuplicateAssyMatch | null> => {
      const trimmed = assyNo.trim();
      const norm = normalizeAssyNo(trimmed);
      if (!norm) return null;

      if (isCloudActive) {
        const entries = localSnapshotRef.current.cloudCatalogEntries;
        if (entries.length > 0 || loadedCatalogRevisionRef.current) {
          const exclShared = excludeId ? toSharedDocId(excludeId, 'assy') : undefined;
          const hit = entries.find(
            (e) =>
              e.id !== excludeId &&
              e.id !== exclShared &&
              normalizeAssyNo(e.assyNo) === norm
          );
          if (!hit) return null;
          return {
            id: hit.id,
            assyNo: hit.assyNo,
            customer: hit.customer || '-',
            createdByName: hit.createdByName,
            updatedAt: hit.updatedAt,
          };
        }
        return findDuplicateAssyInCloud(trimmed, excludeId);
      }

      const found = localSnapshotRef.current.localRecords.find(
        (r) =>
          r.id !== excludeId &&
          !r.params._recycleBinMeta &&
          normalizeAssyNo(r.params.assyNo) === norm
      );
      if (!found) return null;
      return {
        id: found.id,
        assyNo: found.params.assyNo,
        customer: found.params.customer || '-',
        createdByName: found.createdByName,
        updatedAt: found.updatedAt,
      };
    },
    [isCloudActive]
  );

  // Zero-read pagination backed by in-memory catalog (cloud or quota-paused cache) or localRecords (offline)
  const allActiveRecords =
    isCloudActive || (cloudQuotaPaused && catalogStubRecords.length > localRecords.length)
      ? catalogStubRecords
      : localRecords;
  const visiblePageRecords = allActiveRecords.slice(
    pageIndex * ASSY_PAGE_SIZE,
    (pageIndex + 1) * ASSY_PAGE_SIZE
  );
  const totalAssyCount = allActiveRecords.length;
  const hasNextPage = (pageIndex + 1) * ASSY_PAGE_SIZE < totalAssyCount;
  const hasPrevPage = pageIndex > 0;

  const handleNextPage = () => {
    if (!hasNextPage) return;
    setPageIndex((p) => p + 1);
  };

  const handlePrevPage = () => {
    if (!hasPrevPage) return;
    setPageIndex((p) => Math.max(0, p - 1));
  };

  const handleFirstPage = () => {
    if (pageIndex === 0) return;
    setPageIndex(0);
  };

  const handleOpenRefreshModal = (options?: {
    applyDefaultLot?: boolean;
    selectAll?: boolean;
  }) => {
    setRefreshNotice(null);
    // Open immediately from catalog stubs (0 Firestore reads!); selected Assys are hydrated lazily on start
    setRefreshModalRecords(allActiveRecords);
    setRefreshModalOptions({
      applyDefaultLot: Boolean(options?.applyDefaultLot),
      selectAll: Boolean(options?.selectAll),
    });
    setRefreshModalOpen(true);
  };

  const handleCompleteRefresh = (
    updatedMap: Map<string, AssyRecord>,
    historyEntry: RefreshHistoryEntry
  ) => {
    const stampedEntry: RefreshHistoryEntry = currentUserName
      ? { ...historyEntry, responsibleName: currentUserName }
      : historyEntry;
    const updatedList = Array.from(updatedMap.values());

    if (updatedMap.size > 0) {
      setLocalRecords((prev) => {
        const next = prev.map((rec) => updatedMap.get(rec.id) ?? rec);
        saveAssyPayloads(next);
        return next;
      });
    }

    setRefreshHistory((prev) => {
      const next = [stampedEntry, ...prev];
      saveRefreshHistory(next);
      void saveCloudHistoryCache(next, masterChangeHistory);
      broadcastCloudSyncEvent({ type: 'history_updated', fetchedAt: Date.now() });
      return next;
    });

    saveLastPicName(stampedEntry.responsibleName);

    const shouldClearPending =
      updatedMap.size > 0 || stampedEntry.totalSelectedCount >= totalAssyCount;
    if (shouldClearPending) {
      setHasPendingMasterChanges(false);
      localSnapshotRef.current.hasPendingMasterChanges = false;
      savePendingMasterSync(false);
    }

    if (isCloudActive && authUser && cloudActor) {
      if (updatedList.length > 0) {
        void putCloudDetailCacheRecords(updatedList);
        const updatedEntries = updatedList.map((r) => assyRecordToCatalogEntry(r));
        void batchUpdateAssyRecordsInCloud(cloudActor, updatedList)
          .then(() => applyCatalogDeltaMutation({ upserts: updatedEntries }))
          .catch(handleCloudMutationError);
      }
      void createRefreshHistoryInCloud(authUser.uid, stampedEntry).catch(
        handleCloudMutationError
      );
      if (shouldClearPending) {
        void updateSharedPendingMasterSyncInCloud(cloudActor, false)
          .then(() => persistMasterCacheSnapshot({ pendingMasterSync: false }, Date.now(), true))
          .catch(handleCloudMutationError);
      }
    }

    const noticeMsg =
      updatedMap.size > 0
        ? `Refresh selesai oleh ${stampedEntry.responsibleName}: ${updatedMap.size} Assy terdampak diperbarui & tercatat di Riwayat Refresh.`
        : `Refresh selesai oleh ${stampedEntry.responsibleName}: tidak ada Assy yang mengalami perubahan.`;
    setRefreshNotice(noticeMsg);
    showToast(noticeMsg);
  };

  const useDedicatedCloudBin = isCloudActive && Boolean(authUser) && !recycleBinNeedsRulesPublish;

  const handleCommitAutoCutChange = (
    nextList: AutoCutItem[],
    entry: MasterChangeHistoryEntry,
    removedItems: AutoCutItem[]
  ) => {
    handleUpdateAutoCut(nextList, true);
    recordMasterHistoryEntries([entry]);

    if (removedItems.length > 0) {
      const binItems: RecycleBinItem[] = removedItems.map((item) => {
        const base = buildRecycleBinItemFromAutoCut(item);
        return {
          ...base,
          id: isCloudActive ? toSharedDocId(base.id, 'bin_ac') : base.id,
        };
      });
      setRecycleBin((prev) => {
        const next = [...binItems, ...prev];
        saveRecycleBin(next);
        void saveCloudRecycleCache(next);
        broadcastCloudSyncEvent({ type: 'recycle_updated', fetchedAt: Date.now() });
        return next;
      });
      if (useDedicatedCloudBin && authUser) {
        const uid = authUser.uid;
        binItems.forEach((b) => {
          void addMasterItemToRecycleBinInCloud(uid, b).catch(handleCloudMutationError);
        });
      }
    }
    showToast('Perubahan Auto-Cut List disimpan & dicatat di Riwayat Perubahan.');
  };

  const handleCommitFeederChange = (
    nextList: FeederItem[],
    entry: MasterChangeHistoryEntry,
    removedItems: FeederItem[]
  ) => {
    handleUpdateFeeder(nextList, true);
    recordMasterHistoryEntries([entry]);

    if (removedItems.length > 0) {
      const binItems: RecycleBinItem[] = removedItems.map((item) => {
        const base = buildRecycleBinItemFromFeeder(item);
        return {
          ...base,
          id: isCloudActive ? toSharedDocId(base.id, 'bin_fd') : base.id,
        };
      });
      setRecycleBin((prev) => {
        const next = [...binItems, ...prev];
        saveRecycleBin(next);
        void saveCloudRecycleCache(next);
        broadcastCloudSyncEvent({ type: 'recycle_updated', fetchedAt: Date.now() });
        return next;
      });
      if (useDedicatedCloudBin && authUser) {
        const uid = authUser.uid;
        binItems.forEach((b) => {
          void addMasterItemToRecycleBinInCloud(uid, b).catch(handleCloudMutationError);
        });
      }
    }
    showToast('Perubahan Feeder List disimpan & dicatat di Riwayat Perubahan.');
  };

  const handleDeleteHistoryEntry = (id: string) => {
    const target = refreshHistory.find((e) => e.id === id);
    if (!target) return;

    const binItem = buildRecycleBinItemFromHistory(target);
    const scopedBinItem: RecycleBinItem = {
      ...binItem,
      id: isCloudActive ? toSharedDocId(binItem.id, 'bin_hist') : binItem.id,
    };

    setRefreshHistory((prev) => {
      const next = prev.filter((e) => e.id !== id);
      saveRefreshHistory(next);
      void saveCloudHistoryCache(next, masterChangeHistory);
      broadcastCloudSyncEvent({ type: 'history_updated', fetchedAt: Date.now() });
      return next;
    });
    setRecycleBin((prev) => {
      const next = [scopedBinItem, ...prev];
      saveRecycleBin(next);
      void saveCloudRecycleCache(next);
      broadcastCloudSyncEvent({ type: 'recycle_updated', fetchedAt: Date.now() });
      return next;
    });

    if (isCloudActive && authUser) {
      void moveRefreshHistoryToRecycleBinInCloud(
        authUser.uid,
        target,
        scopedBinItem,
        useDedicatedCloudBin
      ).catch(handleCloudMutationError);
    }
  };

  const handleClearHistory = () => {
    if (refreshHistory.length === 0) return;
    const pairs = refreshHistory.map((entry) => {
      const binItem = buildRecycleBinItemFromHistory(entry);
      const scopedBinItem: RecycleBinItem = {
        ...binItem,
        id: isCloudActive ? toSharedDocId(binItem.id, 'bin_hist') : binItem.id,
      };
      return { entry, binItem: scopedBinItem };
    });

    setRefreshHistory([]);
    saveRefreshHistory([]);
    void saveCloudHistoryCache([], masterChangeHistory);
    broadcastCloudSyncEvent({ type: 'history_updated', fetchedAt: Date.now() });
    setRecycleBin((prev) => {
      const next = [...pairs.map((p) => p.binItem), ...prev];
      saveRecycleBin(next);
      void saveCloudRecycleCache(next);
      broadcastCloudSyncEvent({ type: 'recycle_updated', fetchedAt: Date.now() });
      return next;
    });

    if (isCloudActive && authUser) {
      void moveManyRefreshHistoryToRecycleBinInCloud(
        authUser.uid,
        pairs,
        useDedicatedCloudBin
      ).catch(handleCloudMutationError);
    }
  };

  // Step 1 of Assy flow: Calculate & open Preview BEFORE saving to database
  const handleWizardCalculatePreview = async (payload: AssyInputPayload) => {
    const calc = calculateUmh(payload, stdDb, autoCutList, feederList);
    const original = editingOriginalRecord;
    const finalId = isCloudActive ? toSharedDocId(payload.id, 'assy') : payload.id;

    const draftRecord: AssyRecord = {
      ...payload,
      id: finalId,
      createdByUid: original?.createdByUid || payload.createdByUid || cloudActor?.uid,
      createdByName:
        original?.createdByName || payload.createdByName || currentUserName || undefined,
      createdByEmail: original?.createdByEmail || payload.createdByEmail || cloudActor?.email,
      updatedByUid: cloudActor?.uid || payload.updatedByUid,
      updatedByName: currentUserName || payload.updatedByName,
      updatedByEmail: cloudActor?.email || payload.updatedByEmail,
      calculation: calc,
    };

    const dupWarning = await handleCheckDuplicateAssy(
      payload.params.assyNo,
      original?.id || undefined
    );

    setWizardOpen(false);
    setEditingPayload(null);
    setEditingOriginalRecord(null);
    setDraftPreviewState({
      record: draftRecord,
      originalRecord: original,
      duplicateWarning: dupWarning,
    });
  };

  // Step 2 of Assy flow: Primary bottom Save button commits Assy to DB + logs manual edit history + shows Toast
  const handleCommitAssyRecord = async (
    finalRecord: AssyRecord,
    originalRecord: AssyRecord | null,
    isFromDraftPreview: boolean
  ) => {
    const finalId = isCloudActive ? toSharedDocId(finalRecord.id, 'assy') : finalRecord.id;
    const now = new Date().toISOString();

    const stampedRecord: AssyRecord = {
      ...finalRecord,
      id: finalId,
      updatedAt: now,
      createdByUid: originalRecord?.createdByUid || finalRecord.createdByUid || cloudActor?.uid,
      createdByName:
        originalRecord?.createdByName || finalRecord.createdByName || currentUserName || undefined,
      createdByEmail:
        originalRecord?.createdByEmail || finalRecord.createdByEmail || cloudActor?.email,
      updatedByUid: cloudActor?.uid || finalRecord.updatedByUid,
      updatedByName: currentUserName || finalRecord.updatedByName,
      updatedByEmail: cloudActor?.email || finalRecord.updatedByEmail,
    };

    // Update local cache
    setLocalRecords((prev) => {
      const exists = prev.some((r) => r.id === finalId || r.id === finalRecord.id);
      const nextRecords = exists
        ? prev.map((r) => (r.id === finalId || r.id === finalRecord.id ? stampedRecord : r))
        : [stampedRecord, ...prev];
      saveAssyPayloads(nextRecords);
      return nextRecords;
    });

    let committedRecord = stampedRecord;
    if (isCloudActive && cloudActor) {
      try {
        committedRecord = await upsertAssyRecordInCloud(cloudActor, stampedRecord);
        await putCloudDetailCacheRecords([committedRecord]);
        const newEntry = assyRecordToCatalogEntry(committedRecord);
        await applyCatalogDeltaMutation({ upserts: [newEntry] });
        if (!originalRecord) {
          setPageIndex(0);
        }
      } catch (err) {
        handleCloudMutationError(err);
        return;
      }
    } else if (authReady && !authUser) {
      setCloudNotice(
        `Assy "${stampedRecord.params.assyNo}" tersimpan di lokal browser. Klik "Masuk Google" untuk menyimpannya langsung ke server Firebase.`
      );
    }

    // Record manual edit history whenever an existing Assy is modified
    let loggedManualEdit = false;
    if (originalRecord) {
      const diffs = computeAssyManualEditDiff(originalRecord, stampedRecord);
      if (diffs.length > 0) {
        const picName = currentUserName || loadLastPicName() || 'User';
        const entry = createMasterChangeEntry({
          responsibleName: picName,
          category: 'assy_manual_edit',
          source: 'manual_edit',
          note: `Perubahan manual Assy ${stampedRecord.params.assyNo} (${stampedRecord.params.customer || '-'})`,
          totalItemsCount: 1,
          changes: diffs,
        });
        recordMasterHistoryEntries([entry]);
        loggedManualEdit = true;
      }
    }

    if (isFromDraftPreview) {
      setDraftPreviewState(null);
      setDetailRecord(null);
    } else {
      setDetailRecord(null);
    }

    if (originalRecord) {
      showToast(
        loggedManualEdit
          ? `Perubahan Assy "${stampedRecord.params.assyNo}" berhasil disimpan & tercatat di Riwayat Perubahan.`
          : `Assy "${stampedRecord.params.assyNo}" berhasil diperbarui.`
      );
    } else {
      showToast(
        `Assy "${stampedRecord.params.assyNo}" berhasil disimpan ke database${
          isCloudActive ? ' Firebase' : ' lokal'
        }.`
      );
    }
  };

  const handleDeleteRecord = async (id: string) => {
    const rawTarget =
      visiblePageRecords.find((r) => r.id === id) ||
      catalogStubRecords.find((r) => r.id === id) ||
      localRecords.find((r) => r.id === id);
    if (!rawTarget) return;

    const sharedId = isCloudActive ? toSharedDocId(rawTarget.id, 'assy') : rawTarget.id;

    // Optimistic UI removal
    setLocalRecords((prev) => {
      const next = prev.filter((r) => r.id !== id && r.id !== sharedId);
      saveAssyPayloads(next);
      return next;
    });
    if (detailRecord?.id === id || detailRecord?.id === sharedId) {
      setDetailRecord(null);
    }

    const msg = `Assy "${rawTarget.params.assyNo}" dipindahkan ke Recycle Bin${
      isCloudActive ? ' Firebase' : ''
    } dan dapat dipulihkan kapan saja.`;
    setRefreshNotice(msg);
    showToast(msg, 'info');

    // Hydrate full payload before archiving to Recycle Bin if target came from catalog stub
    const target = rawTarget._isCatalogStub
      ? await ensureFullAssyRecord(rawTarget).catch(() => rawTarget)
      : rawTarget;

    const binItem = buildRecycleBinItemFromAssy(target);
    const scopedBinItem: RecycleBinItem = {
      ...binItem,
      id: useDedicatedCloudBin
        ? toSharedDocId(binItem.id, 'bin_assy')
        : isCloudActive
        ? `inplace_${sharedId}`
        : binItem.id,
      originalId: sharedId,
    };

    setRecycleBin((prev) => {
      const next = [scopedBinItem, ...prev.filter((b) => b.id !== scopedBinItem.id)];
      saveRecycleBin(next);
      void saveCloudRecycleCache(next);
      broadcastCloudSyncEvent({ type: 'recycle_updated', fetchedAt: Date.now() });
      return next;
    });

    if (isCloudActive && cloudActor) {
      void deleteCloudDetailCacheIds([sharedId, id]);
      void moveAssyRecordToRecycleBinInCloud(
        cloudActor,
        target,
        scopedBinItem,
        useDedicatedCloudBin
      )
        .then(() => applyCatalogDeltaMutation({ deleteIds: [id, sharedId] }))
        .catch(handleCloudMutationError);
    }
  };

  const handleRestoreRecycleItem = (item: RecycleBinItem) => {
    const removeLocalBin = () => {
      setRecycleBin((prev) => {
        const next = prev.filter((b) => b.id !== item.id);
        saveRecycleBin(next);
        void saveCloudRecycleCache(next);
        broadcastCloudSyncEvent({ type: 'recycle_updated', fetchedAt: Date.now() });
        return next;
      });
    };

    if (item.itemType === 'assy_record') {
      const raw = item.payload as Partial<AssyRecord>;
      const basePayload: AssyInputPayload = {
        id: item.originalId || String(raw.id || `assy_${Date.now()}`),
        createdAt: String(raw.createdAt || new Date().toISOString()),
        updatedAt: new Date().toISOString(),
        createdByUid: raw.createdByUid,
        createdByName: raw.createdByName,
        createdByEmail: raw.createdByEmail,
        updatedByUid: cloudActor?.uid || raw.updatedByUid,
        updatedByName: currentUserName || raw.updatedByName,
        updatedByEmail: cloudActor?.email || raw.updatedByEmail,
        params: raw.params!,
        assemblyComponents: raw.assemblyComponents!,
        partList: Array.isArray(raw.partList) ? raw.partList : [],
        ppcsList: Array.isArray(raw.ppcsList) ? raw.ppcsList : [],
        assemblyCotList: Array.isArray(raw.assemblyCotList) ? raw.assemblyCotList : [],
        terminalRatios: raw.terminalRatios || {},
      };
      const needsRecompute =
        !raw.calculation ||
        !raw.calculation.smv ||
        !Array.isArray(raw.calculation.processes) ||
        raw.calculation.processes.length === 0;
      const restoredRecord: AssyRecord = {
        ...basePayload,
        calculation: needsRecompute
          ? calculateUmh(basePayload, stdDb, autoCutList, feederList)
          : raw.calculation!,
      };

      removeLocalBin();
      setLocalRecords((prev) => {
        const collision = prev.some((r) => r.id === restoredRecord.id);
        const finalLocalRecord = collision
          ? { ...restoredRecord, id: `restored_${Date.now()}` }
          : restoredRecord;
        const next = [finalLocalRecord, ...prev];
        saveAssyPayloads(next);
        return next;
      });

      if (isCloudActive && cloudActor) {
        const restorePromise: Promise<AssyRecord> = item.id.startsWith('inplace_')
          ? restoreInPlaceAssyInCloud(cloudActor, restoredRecord).then(() => restoredRecord)
          : useDedicatedCloudBin
          ? restoreAssyFromRecycleBinInCloud(cloudActor, item, restoredRecord)
          : upsertAssyRecordInCloud(cloudActor, restoredRecord);
        void restorePromise
          .then(async (saved) => {
            await putCloudDetailCacheRecords([saved]);
            const entry = assyRecordToCatalogEntry(saved);
            await applyCatalogDeltaMutation({ upserts: [entry] });
            setPageIndex(0);
          })
          .catch(handleCloudMutationError);
      }
      showToast(`Assy "${restoredRecord.params.assyNo}" berhasil dipulihkan dari Recycle Bin.`);
      return;
    }

    if (item.itemType === 'refresh_history') {
      const raw = item.payload as Partial<RefreshHistoryEntry>;
      const restoredEntry: RefreshHistoryEntry = {
        id: item.originalId || String(raw.id || `hist_${Date.now()}`),
        refreshedAt: String(raw.refreshedAt || new Date().toISOString()),
        responsibleName: String(raw.responsibleName || 'PIC'),
        totalSelectedCount: Number(raw.totalSelectedCount) || 0,
        affectedAssyCount: Number(raw.affectedAssyCount) || 0,
        unaffectedAssyCount: Number(raw.unaffectedAssyCount) || 0,
        affectedDiffs: Array.isArray(raw.affectedDiffs) ? raw.affectedDiffs : [],
      };

      removeLocalBin();
      setRefreshHistory((prev) => {
        const collision = prev.some((h) => h.id === restoredEntry.id);
        const finalEntry = collision
          ? { ...restoredEntry, id: `restored_hist_${Date.now()}` }
          : restoredEntry;
        const next = [finalEntry, ...prev];
        saveRefreshHistory(next);
        void saveCloudHistoryCache(next, masterChangeHistory);
        broadcastCloudSyncEvent({ type: 'history_updated', fetchedAt: Date.now() });
        return next;
      });

      if (isCloudActive && authUser) {
        if (useDedicatedCloudBin) {
          void restoreHistoryFromRecycleBinInCloud(authUser.uid, item, restoredEntry).catch(
            handleCloudMutationError
          );
        } else {
          void createRefreshHistoryInCloud(authUser.uid, restoredEntry).catch(
            handleCloudMutationError
          );
        }
      }
      return;
    }

    if (item.itemType === 'auto_cut_item') {
      const raw = item.payload as Partial<AutoCutItem>;
      const restored: AutoCutItem = {
        id: String(raw.id || `acl_${Date.now()}`),
        customer: String(raw.customer || 'All'),
        terminal: String(raw.terminal || item.title),
        process: String(raw.process || 'auto cut'),
      };
      const nextList = [restored, ...autoCutList.filter((a) => a.id !== restored.id)];
      removeLocalBin();
      localSnapshotRef.current.autoCutList = nextList;
      setAutoCutList(nextList);
      saveAutoCutList(nextList);
      markMasterChanged();
      if (isCloudActive && cloudActor) {
        const snap = localSnapshotRef.current;
        void saveMasterConfigToCloud(cloudActor, snap.stdDb, snap.autoCutList, snap.feederList, true)
          .then(() => persistMasterCacheSnapshot(undefined, Date.now(), true))
          .then(() =>
            useDedicatedCloudBin ? permanentlyDeleteRecycleBinItemFromCloud(item.id) : undefined
          )
          .catch(handleCloudMutationError);
      }
      return;
    }

    if (item.itemType === 'feeder_item') {
      const raw = item.payload as Partial<FeederItem>;
      const restored: FeederItem = {
        id: String(raw.id || `fl_${Date.now()}`),
        seal: String(raw.seal || item.title),
        process: String(raw.process || 'auto feeder'),
      };
      const nextList = [restored, ...feederList.filter((f) => f.id !== restored.id)];
      removeLocalBin();
      localSnapshotRef.current.feederList = nextList;
      setFeederList(nextList);
      saveFeederList(nextList);
      markMasterChanged();
      if (isCloudActive && cloudActor) {
        const snap = localSnapshotRef.current;
        void saveMasterConfigToCloud(cloudActor, snap.stdDb, snap.autoCutList, snap.feederList, true)
          .then(() => persistMasterCacheSnapshot(undefined, Date.now(), true))
          .then(() =>
            useDedicatedCloudBin ? permanentlyDeleteRecycleBinItemFromCloud(item.id) : undefined
          )
          .catch(handleCloudMutationError);
      }
      return;
    }
  };

  const handlePermanentDeleteRecycleItem = (binId: string) => {
    const target = recycleBin.find((b) => b.id === binId);
    setRecycleBin((prev) => {
      const next = prev.filter((b) => b.id !== binId);
      saveRecycleBin(next);
      void saveCloudRecycleCache(next);
      broadcastCloudSyncEvent({ type: 'recycle_updated', fetchedAt: Date.now() });
      return next;
    });
    if (isCloudActive && authUser) {
      if (binId.startsWith('inplace_') && target) {
        void permanentlyDeleteInPlaceAssyInCloud(target.originalId).catch(
          handleCloudMutationError
        );
      } else if (useDedicatedCloudBin) {
        void permanentlyDeleteRecycleBinItemFromCloud(binId).catch(handleCloudMutationError);
      }
    }
  };

  const handleEmptyRecycleBin = () => {
    const inPlaceTargets = recycleBin.filter((b) => b.id.startsWith('inplace_'));
    const dedicatedIds = recycleBin
      .filter((b) => !b.id.startsWith('inplace_'))
      .map((b) => b.id);
    setRecycleBin([]);
    saveRecycleBin([]);
    void saveCloudRecycleCache([]);
    broadcastCloudSyncEvent({ type: 'recycle_updated', fetchedAt: Date.now() });
    if (isCloudActive && authUser) {
      inPlaceTargets.forEach((t) => {
        void permanentlyDeleteInPlaceAssyInCloud(t.originalId).catch(handleCloudMutationError);
      });
      if (useDedicatedCloudBin && dedicatedIds.length > 0) {
        void emptyRecycleBinInCloud(dedicatedIds).catch(handleCloudMutationError);
      }
    }
  };

  const handleImportJson = async (rawPayloads: AssyInputPayload[]) => {
    const { payloads, skippedCount } = validateAndSanitizeAssyPayloads(rawPayloads);
    if (payloads.length === 0) {
      showToast('File JSON tidak berisi data Assy yang valid. Restore dibatalkan.', 'warning');
      return;
    }

    const recalculated: AssyRecord[] = payloads.map((p) => ({
      ...p,
      id: isCloudActive ? toSharedDocId(p.id, 'assy') : p.id,
      createdByName: p.createdByName || currentUserName || undefined,
      updatedByName: currentUserName || p.updatedByName,
      calculation: calculateUmh(p, stdDb, autoCutList, feederList),
    }));
    const newIdSet = new Set(recalculated.map((r) => r.id));
    const skippedNote = skippedCount > 0 ? ` (${skippedCount} baris rusak dilewati)` : '';

    if (!isCloudActive) {
      const removedLocally = localRecords.filter((r) => !newIdSet.has(r.id));
      if (removedLocally.length > 0) {
        const archived = removedLocally.map((r) => buildRecycleBinItemFromAssy(r));
        setRecycleBin((prev) => {
          const next = [...archived, ...prev];
          saveRecycleBin(next);
          return next;
        });
      }
      setLocalRecords(recalculated);
      saveAssyPayloads(recalculated);
      setPageIndex(0);
      showToast(`Restore JSON selesai: ${recalculated.length} Assy dimuat.`);
      return;
    }

    setLocalRecords(recalculated);
    saveAssyPayloads(recalculated);

    if (cloudActor) {
      const knownIds = new Set(
        localSnapshotRef.current.cloudCatalogEntries.map((e) => toSharedDocId(e.id, 'assy'))
      );
      const removedStubs = catalogStubRecords.filter(
        (r) => !newIdSet.has(toSharedDocId(r.id, 'assy'))
      );
      // Only fetch details of records about to be archived so unchanged/added records incur 0 reads
      const hydratedRemoved =
        removedStubs.length > 0 && removedStubs.length <= 150
          ? await ensureFullAssyRecords(removedStubs).catch(() => removedStubs)
          : removedStubs;
      const existingMap = new Map<string, AssyRecord>(
        catalogStubRecords.map((r) => [toSharedDocId(r.id, 'assy'), r])
      );
      hydratedRemoved.forEach((r) => existingMap.set(toSharedDocId(r.id, 'assy'), r));

      try {
        const saved = await replaceAllAssyRecordsInCloud(
          cloudActor,
          Array.from(existingMap.values()),
          recalculated,
          useDedicatedCloudBin,
          knownIds
        );
        await putCloudDetailCacheRecords(saved);
        await applyCatalogMutation(saved.map(assyRecordToCatalogEntry));
        setPageIndex(0);
      } catch (err) {
        handleCloudMutationError(err);
      }
    }
    showToast(`Restore JSON selesai: ${recalculated.length} Assy dimuat${skippedNote}.`);
  };

  const navItems: { id: NavTab; num: string; label: string; jp: string; icon: typeof Home }[] = [
    { id: 'home', num: '01', label: 'Beranda', jp: 'ホーム', icon: Home },
    { id: 'database', num: '02', label: 'Database Assy', jp: '品番一覧', icon: Database },
    { id: 'std_params', num: '03', label: 'Parameter STD (Sec)', jp: '標準時間', icon: Sliders },
    { id: 'lists', num: '04', label: 'Auto-Cut & Feeder List', jp: '設備マスタ', icon: Cpu },
    { id: 'recycle_bin', num: '05', label: 'Recycle Bin', jp: 'ゴミ箱', icon: Trash2 },
  ];

  const manualEditHistoryCount = masterChangeHistory.filter(
    (e) => e.category === 'assy_manual_edit'
  ).length;

  return (
    <div className="min-h-screen flex flex-col">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 glass-header print:hidden">
        <div className="max-w-[1600px] w-full mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden p-2 rounded-xl text-slate-600 hover:bg-slate-100 cursor-pointer"
              aria-label="Menu Navigasi"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            <img
              src={estaLogoUrl}
              onError={(e) => {
                const target = e.currentTarget;
                const fallback = `${import.meta.env.BASE_URL}assets/aistudio/esta-logo_2782e44a.webp`;
                if (!target.src.endsWith('esta-logo_2782e44a.webp')) {
                  target.src = fallback;
                }
              }}
              alt="ESTA"
              className="h-9 sm:h-10 w-auto object-contain shrink-0 select-none"
            />
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {authUser ? (
              <div className="inline-flex items-center rounded-xl bg-white border border-slate-200 divide-x divide-slate-200 overflow-hidden">
                <div className="hidden md:flex items-center gap-2 px-3 py-2 text-xs bg-slate-50/70">
                  <Cloud className="w-3.5 h-3.5 text-[#047857] shrink-0" />
                  <span className="font-semibold text-slate-800 max-w-[160px] truncate">
                    {currentUserName || authUser.email}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={isManualCloudSyncing || authBusy}
                  onClick={() => void handleManualCloudSync()}
                  title="Sinkronkan data terbaru dari Firebase"
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-[#1E3A8A] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isManualCloudSyncing ? 'animate-spin text-[#1E3A8A]' : ''}`}
                  />
                  <span className="hidden xl:inline">Sinkronkan</span>
                </button>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleGoogleSignOut}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Keluar</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={authBusy || !authReady}
                onClick={handleGoogleSignIn}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5 text-[#1E3A8A]" />
                <span>Masuk Google</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setEditingPayload(null);
                setEditingOriginalRecord(null);
                setWizardOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1E3A8A] text-white text-xs sm:text-sm font-semibold hover:bg-[#172E6E] active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Input Assy</span>
            </button>
          </div>
        </div>
      </header>

      {!authUser && authReady && !dismissLoginHint && !cloudNotice && (
        <div className="max-w-[1600px] w-full mx-auto px-4 sm:px-6 pt-3 print:hidden">
          <div className="px-4 py-2.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-[#1E3A8A] flex flex-wrap items-center justify-between gap-3">
            <span>
              <strong>Mode Lokal Browser:</strong> Masuk dengan akun Google manapun agar seluruh
              database bersama (Assy, Master STD, Riwayat Perubahan &amp; Recycle Bin) tersinkron
              otomatis ke database cloud tim dengan nama penginput &amp; PIC otomatis dari akun
              Google Anda.
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={authBusy}
                onClick={handleGoogleSignIn}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E3A8A] text-white text-xs font-semibold hover:bg-[#172E6E] cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Masuk Google &amp; Sinkronkan</span>
              </button>
              <button
                type="button"
                onClick={() => setDismissLoginHint(true)}
                className="text-blue-700 hover:text-blue-950 cursor-pointer"
                aria-label="Tutup pemberitahuan"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {isCloudActive && recycleBinNeedsRulesPublish && (
        <div className="max-w-[1600px] w-full mx-auto px-4 sm:px-6 pt-3 print:hidden">
          <div className="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-3">
            <span>
              <strong>Perlu Publish Rules di Database Firestore:</strong> Data Assy &amp; Master
              sudah tersinkron ke{' '}
              <span className="font-mono-num">
                {FIREBASE_PROJECT_ID} ({FIRESTORE_DATABASE_ID})
              </span>
              , namun koleksi <span className="font-mono-num">/recycleBin</span> butuh aturan
              terbaru di Firebase Console.
            </span>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  const ok = await handleCopyFirestoreRules();
                  if (ok) {
                    setCopiedRulesBanner(true);
                    setTimeout(() => setCopiedRulesBanner(false), 3000);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-900 text-white text-xs font-semibold hover:bg-amber-950 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copiedRulesBanner ? 'Rules Tersalin!' : 'Salin Firestore Rules'}</span>
              </button>
              <a
                href={FIRESTORE_CONSOLE_RULES_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-950 text-xs font-semibold hover:bg-amber-100"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Buka Rules Console</span>
              </a>
              <button
                type="button"
                onClick={() => setCloudRetryNonce((n) => n + 1)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1E3A8A] text-white text-xs font-semibold hover:bg-[#172E6E] cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Sinkronkan Ulang</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {cloudNotice && (
        <div className="max-w-[1600px] w-full mx-auto px-4 sm:px-6 pt-3 print:hidden">
          <div className="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-3">
            <span>{cloudNotice}</span>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {cloudQuotaPaused && (
                <a
                  href={FIRESTORE_QUOTA_UPGRADE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-950 text-xs font-semibold hover:bg-amber-100 whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Cek Kuota / Upgrade Firestore</span>
                </a>
              )}
              {authUser && !cloudReady && (
                <button
                  type="button"
                  onClick={() => {
                    setCloudQuotaPaused(false);
                    setCloudNotice(null);
                    setCloudRetryNonce((n) => n + 1);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1E3A8A] text-white text-xs font-semibold hover:bg-[#172E6E] cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Sinkronkan Ulang</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setCloudNotice(null)}
                className="text-amber-700 hover:text-amber-950 cursor-pointer"
                aria-label="Tutup pemberitahuan"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Layout: Left Sidebar + Content */}
      <div className="flex-1 flex max-w-[1600px] w-full mx-auto px-4 sm:px-6 py-6 gap-6 print:hidden">
        {/* Left Sidebar Navigation (Desktop) */}
        <aside className="hidden lg:flex flex-col w-[252px] shrink-0">
          <div className="glass-surface rounded-2xl p-3 sticky top-22 flex flex-col gap-3">
            <div className="px-2.5 pt-1 pb-2 border-b border-slate-100">
              <p className="text-[11px] font-semibold text-slate-400 tracking-wide">
                工程管理ナビゲーション
              </p>
            </div>

            <nav className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-[13px] font-semibold transition-all text-left cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${isActive ? 'text-blue-300' : 'text-slate-400'}`}
                      />
                      <span className="truncate">
                        {item.label}
                        {item.id === 'recycle_bin' && recycleBin.length > 0
                          ? ` (${recycleBin.length})`
                          : ''}
                      </span>
                    </span>
                    <span
                      className={`text-[10px] font-normal shrink-0 ${
                        isActive ? 'text-slate-300' : 'text-slate-400'
                      }`}
                    >
                      {item.jp}
                    </span>
                  </button>
                );
              })}
            </nav>

            {/* Clean Unboxed Engineering Master Summary */}
            <div className="mt-2 pt-3 px-2.5 border-t border-slate-100 space-y-2">
              <p className="text-[11px] font-semibold text-slate-400">マスタ概要 · Ringkasan</p>
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between text-slate-600">
                  <span>Assy Tersimpan</span>
                  <span className="font-mono-num font-semibold text-slate-900">
                    {totalAssyCount}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-600">
                  <span>Parameter STD</span>
                  <span className="font-mono-num font-semibold text-slate-900">
                    {stdDb.params.length}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-600">
                  <span>Auto-Cut Terminal</span>
                  <span className="font-mono-num font-semibold text-slate-900">
                    {autoCutList.length}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-600">
                  <span>Feeder Seal</span>
                  <span className="font-mono-num font-semibold text-slate-900">
                    {feederList.length}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-600">
                  <span>Recycle Bin</span>
                  <span className="font-mono-num font-semibold text-slate-900">
                    {recycleBin.length}
                  </span>
                </div>
                {hasPendingMasterChanges && totalAssyCount > 0 && (
                  <div className="pt-1 text-[11px] font-semibold text-amber-700">
                    Parameter berubah · Perlu Refresh UMH
                  </div>
                )}
              </div>
            </div>
          </div>
        </aside>

        {/* Mobile Drawer Navigation */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 lg:hidden flex">
            <div
              className="fixed inset-0 bg-slate-900/30 backdrop-blur-xs"
              onClick={() => setMobileMenuOpen(false)}
            />
            <nav className="relative z-50 w-72 bg-white h-full p-4 shadow-2xl space-y-1.5 border-r border-slate-200">
              <div className="px-3 py-2.5 mb-2 border-b border-slate-200 flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900">Navigasi Studio</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 rounded-xl text-slate-500 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all text-left cursor-pointer ${
                      isActive ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    <span className={`text-[11px] ${isActive ? 'text-slate-300' : 'text-slate-400'}`}>
                      {item.jp}
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>
        )}

        {/* Active View Content */}
        <main className="flex-1 min-w-0">
          {activeTab === 'home' && (
            <HomeView
              records={allActiveRecords}
              totalAssyCount={totalAssyCount}
              onStartWizard={() => {
                setEditingPayload(null);
                setEditingOriginalRecord(null);
                setWizardOpen(true);
              }}
              onNavigate={(tab) => setActiveTab(tab)}
              onOpenDetail={(rec) => void ensureFullAssyRecord(rec).then((full) => setDetailRecord(full))}
            />
          )}

          {activeTab === 'database' && (
            <DatabaseAssyView
              records={visiblePageRecords}
              allSearchableRecords={allActiveRecords}
              pageNumber={pageIndex + 1}
              pageSize={ASSY_PAGE_SIZE}
              totalCount={totalAssyCount}
              hasNextPage={hasNextPage}
              hasPrevPage={hasPrevPage}
              isLoadingPage={isLoadingAssyPage}
              onNextPage={handleNextPage}
              onPrevPage={handlePrevPage}
              onFirstPage={handleFirstPage}
              onFetchAllRecords={handleFetchAllAssyRecords}
              onEnsureFullRecord={ensureFullAssyRecord}
              onEnsureFullRecords={ensureFullAssyRecords}
              difficultyMatrix={stdDb.difficultyMatrix}
              hasPendingMasterChanges={hasPendingMasterChanges}
              refreshHistoryCount={refreshHistory.length}
              manualEditHistoryCount={manualEditHistoryCount}
              recycleBinCount={recycleBin.length}
              isCloudActive={isCloudActive}
              externalNotice={refreshNotice}
              onDismissExternalNotice={() => setRefreshNotice(null)}
              onOpenRefreshModal={() => handleOpenRefreshModal()}
              onOpenHistoryModal={() => {
                setHistoryModalOpen(true);
                void syncHistoryFromCloud(false);
              }}
              onOpenManualEditHistory={() => {
                setMasterHistoryModal({ open: true, category: 'assy_manual_edit' });
                void syncHistoryFromCloud(false);
              }}
              onOpenRecycleBin={() => setActiveTab('recycle_bin')}
              onOpenDetail={(rec) => void ensureFullAssyRecord(rec).then((full) => setDetailRecord(full))}
              onOpenDailySummaryPdf={(recs) =>
                setPdfPreview({
                  records: recs,
                  lang: 'id',
                  layout: 'summary',
                })
              }
              onOpenSinglePdfPreview={(rec) =>
                void ensureFullAssyRecord(rec).then((full) =>
                  setPdfPreview({
                    records: [full],
                    lang: 'id',
                    layout: 'summary',
                  })
                )
              }
              onDeleteRecord={(id) => void handleDeleteRecord(id)}
              onImportJson={(payloads) => void handleImportJson(payloads)}
              onStartWizard={() => {
                setEditingPayload(null);
                setEditingOriginalRecord(null);
                setWizardOpen(true);
              }}
            />
          )}

          {activeTab === 'std_params' && (
            <StdParamsView
              stdDb={stdDb}
              totalAssyCount={totalAssyCount}
              currentUserName={currentUserName || undefined}
              masterHistoryCount={
                masterChangeHistory.filter(
                  (e) => e.category === 'std_params' || e.category === 'std_matrices'
                ).length
              }
              onCommitStdBulkEdit={handleCommitStdBulkEdit}
              onOpenMasterHistory={(cat) => {
                setMasterHistoryModal({ open: true, category: cat });
                void syncHistoryFromCloud(false);
              }}
              onApplyLotAndRefreshAll={() =>
                handleOpenRefreshModal({ applyDefaultLot: true, selectAll: true })
              }
            />
          )}

          {activeTab === 'lists' && (
            <AutoCutFeederView
              autoCutList={autoCutList}
              feederList={feederList}
              currentUserName={currentUserName || undefined}
              autoCutHistoryCount={
                masterChangeHistory.filter((e) => e.category === 'auto_cut').length
              }
              feederHistoryCount={
                masterChangeHistory.filter((e) => e.category === 'feeder').length
              }
              onOpenMasterHistory={(cat) => {
                setMasterHistoryModal({ open: true, category: cat });
                void syncHistoryFromCloud(false);
              }}
              onCommitAutoCutChange={handleCommitAutoCutChange}
              onCommitFeederChange={handleCommitFeederChange}
            />
          )}

          {activeTab === 'recycle_bin' && (
            <RecycleBinView
              items={recycleBin}
              isCloudActive={isCloudActive}
              recycleBinNeedsRulesPublish={recycleBinNeedsRulesPublish}
              onCopyRules={handleCopyFirestoreRules}
              onRetryCloudSync={() => setCloudRetryNonce((n) => n + 1)}
              onRestoreItem={handleRestoreRecycleItem}
              onPermanentDeleteItem={handlePermanentDeleteRecycleItem}
              onEmptyRecycleBin={handleEmptyRecycleBin}
            />
          )}
        </main>
      </div>

      {/* Landscape 3-Section Input Modal */}
      {wizardOpen && (
        <InputWizardModal
          initialPayload={editingPayload}
          autoCutList={autoCutList}
          feederList={feederList}
          cotMatrix={stdDb.cotMatrix}
          voMatrix={stdDb.voMatrix}
          defaultLot={getDefaultLotFromStdDb(stdDb)}
          onCheckDuplicateAssy={handleCheckDuplicateAssy}
          onClose={() => {
            setWizardOpen(false);
            setEditingPayload(null);
            setEditingOriginalRecord(null);
          }}
          onSaveAndCalculate={(payload) => void handleWizardCalculatePreview(payload)}
        />
      )}

      {/* Preview-Before-Save Detail Modal (after InputWizardModal calculation) */}
      {draftPreviewState && (
        <AssyDetailModal
          record={draftPreviewState.record}
          isDraftPreview={true}
          duplicateWarning={draftPreviewState.duplicateWarning}
          stdDb={stdDb}
          autoCutList={autoCutList}
          feederList={feederList}
          refreshHistory={refreshHistory}
          currentUserName={currentUserName || undefined}
          onSaveRecord={(finalRec) =>
            handleCommitAssyRecord(finalRec, draftPreviewState.originalRecord, true)
          }
          onClose={() => setDraftPreviewState(null)}
          onEdit={(rec) => {
            const orig = draftPreviewState.originalRecord;
            setDraftPreviewState(null);
            setEditingPayload(rec);
            setEditingOriginalRecord(orig);
            setWizardOpen(true);
          }}
          onPrintPdf={(rec, mode, lang, layout) =>
            setPdfPreview({ record: rec, mode, lang, layout })
          }
          onPrintRefreshHistoryPdf={(entry) => setPdfHistoryEntry(entry)}
        />
      )}

      {/* Saved Assy Detail Modal */}
      {detailRecord && !draftPreviewState && (
        <AssyDetailModal
          record={detailRecord}
          isDraftPreview={false}
          stdDb={stdDb}
          autoCutList={autoCutList}
          feederList={feederList}
          refreshHistory={refreshHistory}
          currentUserName={currentUserName || undefined}
          onSaveRecord={(finalRec) => handleCommitAssyRecord(finalRec, detailRecord, false)}
          onClose={() => setDetailRecord(null)}
          onEdit={(rec) => {
            setDetailRecord(null);
            setEditingPayload(rec);
            setEditingOriginalRecord(rec);
            setWizardOpen(true);
          }}
          onPrintPdf={(rec, mode, lang, layout) =>
            setPdfPreview({ record: rec, mode, lang, layout })
          }
          onPrintRefreshHistoryPdf={(entry) => setPdfHistoryEntry(entry)}
        />
      )}

      {/* Landscape PDF Print Preview Modal */}
      {pdfPreview && (
        <PdfReportModal
          record={pdfPreview.record}
          records={pdfPreview.records}
          mode={pdfPreview.mode}
          lang={pdfPreview.lang}
          initialLayout={pdfPreview.layout}
          difficultyMatrix={stdDb.difficultyMatrix}
          onClose={() => setPdfPreview(null)}
        />
      )}

      {/* Refresh UMH on Database Assy Modal */}
      {refreshModalOpen && (
        <RefreshUmhModal
          records={refreshModalRecords}
          stdDb={stdDb}
          autoCutList={autoCutList}
          feederList={feederList}
          lockedPicName={currentUserName || undefined}
          initialApplyDefaultLot={refreshModalOptions.applyDefaultLot}
          initialSelectAll={refreshModalOptions.selectAll}
          onEnsureFullRecords={ensureFullAssyRecords}
          onCompleteRefresh={handleCompleteRefresh}
          onPrintPdf={(entry) => setPdfHistoryEntry(entry)}
          onCancelAll={() => {
            setRefreshModalOpen(false);
            setRefreshNotice(
              'Refresh UMH dibatalkan (Cancel All Progress). Database Assy tidak berubah.'
            );
          }}
          onClose={() => setRefreshModalOpen(false)}
        />
      )}

      {/* Refresh UMH Change History Modal */}
      {historyModalOpen && (
        <RefreshHistoryModal
          history={refreshHistory}
          onDeleteEntry={handleDeleteHistoryEntry}
          onClearAll={handleClearHistory}
          onPrintPdf={(entry) => setPdfHistoryEntry(entry)}
          onClose={() => setHistoryModalOpen(false)}
        />
      )}

      {/* Master Data & Manual Assy Edit Change History Modal */}
      {masterHistoryModal.open && (
        <MasterChangeHistoryModal
          history={masterChangeHistory}
          initialCategory={masterHistoryModal.category}
          onDeleteEntry={handleDeleteMasterHistoryEntry}
          onClearAll={handleClearMasterHistory}
          onClose={() => setMasterHistoryModal((prev) => ({ ...prev, open: false }))}
        />
      )}

      {/* Landscape PDF Print Preview Modal for Refresh Change History */}
      {pdfHistoryEntry && (
        <RefreshHistoryPdfModal
          entry={pdfHistoryEntry}
          onClose={() => setPdfHistoryEntry(null)}
        />
      )}

      {/* Global Toast Notification */}
      {globalToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-[90] max-w-md print:hidden"
        >
          <div
            className={`rounded-2xl border shadow-xl px-4 py-3 flex items-center gap-3 text-xs font-semibold ${
              globalToast.tone === 'success'
                ? 'bg-emerald-950 text-white border-emerald-800'
                : globalToast.tone === 'warning'
                ? 'bg-amber-950 text-amber-50 border-amber-800'
                : 'bg-slate-900 text-white border-slate-700'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="leading-snug">{globalToast.message}</span>
            <button
              type="button"
              onClick={() => setGlobalToast(null)}
              className="p-1 rounded-lg text-white/70 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
              aria-label="Tutup notifikasi"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
