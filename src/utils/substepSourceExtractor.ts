import {
  calculateCotTapingV2Summary,
  CotBranchStat,
  CotRowCalcV2,
} from '../data/cotMasterV2';
import { getDefaultLotFromStdDb } from '../data/defaultStdDb';
import { calculateVoSummary, VoRowCalcResult } from '../data/voMaster';
import { computeLotMetrics, parseWireSize } from '../engine/umhCalculator';
import {
  AssyRecord,
  FeederItem,
  PartListItem,
  PpcsWireItem,
  ProcessId,
  ResultVariant,
  StdDatabase,
  SubStepResult,
} from '../types/umh';
import {
  calculateSpotTapeFromPartList,
  SpotTapeExcludedItem,
  SpotTapeMatchedItem,
} from './spotTapeCalculator';

const JOINT_CODE_SET = new Set([
  '553800', '565200',
  'B-1.25', 'B-2', 'B-5.5', 'B-8', 'B-14', 'B-22', 'B-38', 'B-60',
  'P-1.25', 'P-2', 'P-5.5', 'P-8', 'P-14', 'P-22', 'P-38', 'P-60',
]);

const OPEN_BARREL_SET = new Set(['553800', '565200']);

function isNonCrimpTerm(t: string): boolean {
  const tu = String(t || '').trim().toUpperCase();
  if (!tu) return true;
  if (JOINT_CODE_SET.has(tu)) return true;
  if (tu.startsWith('B-') || tu.startsWith('P-')) return true;
  if (tu.includes('SOLDER')) return true;
  return false;
}

export type SourceKind = 'PPCS' | 'PART_LIST' | 'COT' | 'VO' | 'MARKER' | 'PARAM';

export interface SourceBadge {
  kind: SourceKind;
  label: string;
  count: number;
}

export interface AnnotatedPpcsRow {
  row: PpcsWireItem;
  wireSizeNum: number;
  note: string;
  sharePct?: number;
  highlightCols?: Array<
    'cl' | 'size' | 'colour' | 'termR' | 'termF' | 'seal' | 'accR' | 'accF' | 'noteR' | 'noteF' | 'marker' | 'joint' | 'twist'
  >;
}

export interface AnnotatedPartRow {
  item: PartListItem;
  note: string;
}

export interface KeyValueFact {
  label: string;
  value: string;
  subtext?: string;
  accent?: 'slate' | 'blue' | 'emerald' | 'amber' | 'violet' | 'rose';
}

export type SourceDataSection =
  | {
      id: string;
      kind: 'PPCS';
      title: string;
      description?: string;
      rows: AnnotatedPpcsRow[];
      noteHeader?: string;
      showShareCol?: boolean;
      showMarkerCols?: boolean;
      showJointCol?: boolean;
      showTwistCol?: boolean;
      showSealCols?: boolean;
      sealColsTitle?: [string, string];
      showNoteCols?: boolean;
    }
  | {
      id: string;
      kind: 'PART_LIST';
      title: string;
      description?: string;
      rows: AnnotatedPartRow[];
    }
  | {
      id: string;
      kind: 'COT';
      title: string;
      description?: string;
      rows: CotRowCalcV2[];
      highlightMode?: 'all' | 'pre' | 'insert' | 'point' | 'branch' | 'post';
      branchStats?: CotBranchStat[];
    }
  | {
      id: string;
      kind: 'VO';
      title: string;
      description?: string;
      rows: VoRowCalcResult[];
    }
  | {
      id: string;
      kind: 'SPOT_TAPE';
      title: string;
      description?: string;
      matchedItems: SpotTapeMatchedItem[];
      excludedItems: SpotTapeExcludedItem[];
      totalMeters: number;
      autoSpotCount: number;
      manualSpotOverride?: number;
    }
  | {
      id: string;
      kind: 'KEY_VALUE';
      title: string;
      description?: string;
      facts: KeyValueFact[];
    };

export interface SubStepSourceBundle {
  processId: ProcessId;
  processName: string;
  subStep: SubStepResult | null;
  variant: ResultVariant;
  effectiveLot: number;
  explanation: string;
  badges: SourceBadge[];
  sections: SourceDataSection[];
}

interface CircuitAlloc {
  row: PpcsWireItem;
  sz: number;
  eligibleR: boolean;
  eligibleF: boolean;
  ratioR: number;
  ratioF: number;
  acShare: number;
  remShare: number;
}

function buildCircuitAllocs(
  ppcs: PpcsWireItem[],
  ratios: Record<string, number>,
  isAcLotActive: boolean
): CircuitAlloc[] {
  const getTermRatio = (term: string): number => {
    const k = String(term || '').trim().toUpperCase();
    return k in ratios ? ratios[k] / 100 : 1.0;
  };

  return ppcs.map((r) => {
    const sz = parseWireSize(r.sizeRaw);
    const eligibleR = isAcLotActive && r.rAc && sz < 3;
    const eligibleF = isAcLotActive && r.fAc && sz < 3;
    const ratioR = eligibleR ? getTermRatio(r.termR) : 0;
    const ratioF = eligibleF ? getTermRatio(r.termF) : 0;
    let acShare = 0;
    if (eligibleR && eligibleF) {
      acShare = (ratioR + ratioF) / 2;
    } else if (eligibleR) {
      acShare = ratioR;
    } else if (eligibleF) {
      acShare = ratioF;
    }
    const remShare = Math.max(0, 1 - acShare);
    return { row: r, sz, eligibleR, eligibleF, ratioR, ratioF, acShare, remShare };
  });
}

function matchLengthTierFromText(
  text: string,
  cl: number
): { matched: boolean; label: string } | null {
  const t = text.toLowerCase().replace(/\s+/g, '');

  // 7-tier main cutting ranges (mm)
  if (t.includes('0~1000') || t.includes('0-1000') || t.includes('<=1000') || t.includes('≤1000')) {
    return { matched: cl <= 1000, label: 'CL ≤ 1000 mm' };
  }
  if (t.includes('1001~2000') || t.includes('1001-2000')) {
    return { matched: cl > 1000 && cl <= 2000, label: '1001 – 2000 mm' };
  }
  if (t.includes('2001~3000') || t.includes('2001-3000')) {
    return { matched: cl > 2000 && cl <= 3000, label: '2001 – 3000 mm' };
  }
  if (t.includes('3001~4000') || t.includes('3001-4000')) {
    return { matched: cl > 3000 && cl <= 4000, label: '3001 – 4000 mm' };
  }
  if (t.includes('4001~5000') || t.includes('4001-5000')) {
    return { matched: cl > 4000 && cl <= 5000, label: '4001 – 5000 mm' };
  }
  if (t.includes('5001~7000') || t.includes('5001-7000')) {
    return { matched: cl > 5000 && cl <= 7000, label: '5001 – 7000 mm' };
  }
  if (t.includes('>7000') || t.includes('7001')) {
    return { matched: cl > 7000, label: 'CL > 7000 mm' };
  }

  // Autocut After ranges (<=1.5m, 1.5~3.5m, >3.5m)
  if (t.includes('<=1.5') || t.includes('≤1.5') || t.includes('<=1500') || t.includes('0~1.5')) {
    return { matched: cl <= 1500, label: 'CL ≤ 1500 mm (1.5 m)' };
  }
  if (t.includes('1.5') && t.includes('3.5')) {
    return { matched: cl > 1500 && cl <= 3500, label: '1501 – 3500 mm (1.5 – 3.5 m)' };
  }
  if (t.includes('>3.5') || t.includes('>3500')) {
    return { matched: cl > 3500, label: 'CL > 3500 mm (> 3.5 m)' };
  }

  // Semi-Auto Measuring ranges (<=1m, 1~2m, 2~3m, >3m)
  if (t.includes('<=1m') || t.includes('≤1m') || t.includes('0~1m')) {
    return { matched: cl <= 1000, label: 'CL ≤ 1000 mm (1 m)' };
  }
  if (t.includes('1m~2m') || t.includes('1~2m') || t.includes('1-2m')) {
    return { matched: cl > 1000 && cl <= 2000, label: '1001 – 2000 mm (1 – 2 m)' };
  }
  if (t.includes('2m~3m') || t.includes('2~3m') || t.includes('2-3m')) {
    return { matched: cl > 2000 && cl <= 3000, label: '2001 – 3000 mm (2 – 3 m)' };
  }
  if (t.includes('>3m') || t.includes('>3000')) {
    return { matched: cl > 3000, label: 'CL > 3000 mm (> 3 m)' };
  }

  // >2500mm untangle
  if (t.includes('>2500') || t.includes('2500')) {
    return { matched: cl > 2500, label: 'CL > 2500 mm' };
  }

  // Pre-joint >1000 vs <=1000
  if (t.includes('>1000') || t.includes('long')) {
    return { matched: cl > 1000, label: 'CL > 1000 mm (Long)' };
  }
  if (t.includes('short')) {
    return { matched: cl <= 1000, label: 'CL ≤ 1000 mm (Short)' };
  }

  return null;
}

function buildTwistBundlesMap(ppcs: PpcsWireItem[]): {
  twRows: PpcsWireItem[];
  rowBundleMap: Map<string, { bundleNo: number; members: number; avgLenMm: number }>;
  totalBundles: number;
  totalLenM: number;
} {
  const twRows = ppcs.filter((r) => r.twist !== '');
  const parent: Record<string, string> = {};
  const find = (x: string): string => {
    if (!(x in parent)) parent[x] = x;
    if (parent[x] !== x) parent[x] = find(parent[x]);
    return parent[x];
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  twRows.forEach((r) => {
    find(r.cctNo);
    r.twist.split(',').forEach((p) => {
      const pt = p.trim();
      if (pt) union(r.cctNo, pt);
    });
  });

  const groups: Record<string, PpcsWireItem[]> = {};
  twRows.forEach((r) => {
    const root = find(r.cctNo);
    if (!groups[root]) groups[root] = [];
    groups[root].push(r);
  });

  const rowBundleMap = new Map<
    string,
    { bundleNo: number; members: number; avgLenMm: number }
  >();
  let totalLenMm = 0;
  Object.values(groups).forEach((members, idx) => {
    const avgLenMm =
      members.reduce((sum, m) => sum + (Number(m.cl) || 0), 0) /
      Math.max(1, members.length);
    totalLenMm += avgLenMm;
    members.forEach((m) => {
      rowBundleMap.set(m.cctNo, {
        bundleNo: idx + 1,
        members: members.length,
        avgLenMm,
      });
    });
  });

  return {
    twRows,
    rowBundleMap,
    totalBundles: Object.keys(groups).length,
    totalLenM: totalLenMm / 1000,
  };
}

function buildBadges(sections: SourceDataSection[]): SourceBadge[] {
  const badges: SourceBadge[] = [];
  for (const sec of sections) {
    if (sec.kind === 'PPCS') {
      badges.push({
        kind: sec.showMarkerCols ? 'MARKER' : 'PPCS',
        label: sec.showMarkerCols ? 'PPCS (Marker)' : 'PPCS',
        count: sec.rows.length,
      });
    } else if (sec.kind === 'PART_LIST') {
      badges.push({
        kind: 'PART_LIST',
        label: 'Part List',
        count: sec.rows.length,
      });
    } else if (sec.kind === 'COT') {
      badges.push({
        kind: 'COT',
        label: 'COT',
        count: sec.rows.length,
      });
    } else if (sec.kind === 'VO') {
      badges.push({
        kind: 'VO',
        label: 'VO (Vinyl Tube)',
        count: sec.rows.length,
      });
    } else if (sec.kind === 'SPOT_TAPE') {
      badges.push({
        kind: 'PART_LIST',
        label: 'Spot Tape',
        count: sec.matchedItems.length,
      });
    } else if (sec.kind === 'KEY_VALUE') {
      badges.push({
        kind: 'PARAM',
        label: 'Parameter',
        count: sec.facts.length,
      });
    }
  }
  return badges;
}

export function extractSubStepSourceData(args: {
  record: AssyRecord;
  processId: ProcessId;
  processName: string;
  subStep: SubStepResult | null;
  variant: ResultVariant;
  stdDb: StdDatabase;
  feederList: FeederItem[];
}): SubStepSourceBundle {
  const { record, processId, processName, subStep, variant, stdDb, feederList } = args;
  const ppcs = record.ppcsList || [];
  const pl = record.partList || [];
  const dwg = record.assemblyCotList || [];
  const ratios = record.terminalRatios || {};
  const comps = record.assemblyComponents;
  const params = record.params;

  const excludeAutoCut = variant === 'smv';
  const policyDefaultLot = getDefaultLotFromStdDb(stdDb);
  const lotMetrics = computeLotMetrics(params.lot, excludeAutoCut, policyDefaultLot);
  const effectiveLot = lotMetrics.effectiveLot;
  const isAcLotActive = lotMetrics.isAutoCutActive;
  const allocs = buildCircuitAllocs(ppcs, ratios, isAcLotActive);

  const rawHousingPct = params.housingInsertRatioPct;
  const housingInsertRatioPct =
    typeof rawHousingPct === 'number' && Number.isFinite(rawHousingPct)
      ? Math.max(0, Math.min(100, rawHousingPct))
      : 100;

  const feederSet = new Set(
    (feederList || []).map((f) => String(f.seal || '').trim().toUpperCase())
  );

  const cotSummary = calculateCotTapingV2Summary(dwg, pl, stdDb.cotMatrix);
  const voSummary = calculateVoSummary(dwg, pl, stdDb.voMatrix);

  const subName = subStep?.name || '';
  const subStage = subStep?.stage || '';
  const subBasis = subStep?.basis || '';
  const subText = `${subStage} ${subName} ${subBasis}`.toLowerCase();

  const sections: SourceDataSection[] = [];
  let explanation = '';

  // Helper for PPCS part list classifications matching umhCalculator.ts
  const isSealPart = (p: PartListItem) => {
    const nm = `${p.partName} ${p.partNumber}`.toUpperCase();
    return nm.includes('SEAL') || nm.includes('PLUG') || p.routingId === 30;
  };
  const isSleevePart = (p: PartListItem) => {
    const nm = `${p.partName} ${p.partNumber}`.toUpperCase();
    return nm.includes('SLEEVE') || nm.includes('SLV');
  };
  const isHeatShrinkPart = (p: PartListItem) => {
    const nm = `${p.partName} ${p.partNumber}`.toUpperCase();
    return (
      nm.includes('SHRINK') ||
      nm.includes('SUMITUBE') ||
      nm.includes('HST') ||
      nm.includes('HEAT')
    );
  };
  const isRingTerminalPart = (p: PartListItem) => {
    const nm = p.partName.toUpperCase();
    const pn = p.partNumber.toUpperCase();
    return (
      nm.includes('RING') ||
      nm.includes('ROUND') ||
      pn.startsWith('R') && (nm.includes('TERM') || nm.includes('LA'))
    );
  };
  const isJointPart = (p: PartListItem) => {
    const pn = p.partNumber.trim().toUpperCase();
    const nm = p.partName.toUpperCase();
    return (
      JOINT_CODE_SET.has(pn) ||
      pn.startsWith('B-') ||
      pn.startsWith('P-') ||
      nm.includes('JOINT') ||
      nm.includes('SPLICE')
    );
  };
  const isConnectorPart = (p: PartListItem) => {
    const nm = p.partName.toUpperCase();
    return p.routingId === 20 || nm.includes('CONN') || nm.includes('HOUSING') || nm.includes('HSG');
  };

  switch (processId) {
    // -----------------------------------------------------------------
    // #2 AUTOCUTTING
    // -----------------------------------------------------------------
    case 2: {
      if (excludeAutoCut) {
        explanation =
          'Mode SMV aktif: proses Autocutting dinonaktifkan (0 detik), seluruh wire yang sebelumnya masuk Autocutting dialihkan ke Semi-Autocutting & Manual Crimping.';
        sections.push({
          id: 'ac-smv-info',
          kind: 'KEY_VALUE',
          title: 'Status Mode SMV',
          facts: [
            { label: 'Mode Aktif', value: 'SMV (Tanpa Autocutting)', accent: 'amber' },
            { label: 'Total Wire PPCS', value: `${ppcs.length} CCT`, accent: 'slate' },
            { label: 'Lot Efektif', value: `${effectiveLot} pcs/lot`, accent: 'blue' },
          ],
        });
        break;
      }

      const acAllocs = allocs.filter((a) => a.acShare > 0);
      const totalAcCct = acAllocs.reduce((s, a) => s + a.acShare, 0);

      // Unique active applicators / terminals
      const activeAppMap = new Map<string, { ends: number; ratioPct: number }>();
      acAllocs.forEach((a) => {
        if (a.eligibleR && a.ratioR > 0 && a.row.termR) {
          const k = a.row.termR.trim().toUpperCase();
          const cur = activeAppMap.get(k) || { ends: 0, ratioPct: Math.round(a.ratioR * 100) };
          cur.ends += 1;
          activeAppMap.set(k, cur);
        }
        if (a.eligibleF && a.ratioF > 0 && a.row.termF) {
          const k = a.row.termF.trim().toUpperCase();
          const cur = activeAppMap.get(k) || { ends: 0, ratioPct: Math.round(a.ratioF * 100) };
          cur.ends += 1;
          activeAppMap.set(k, cur);
        }
      });

      // Unique active seal feeders
      const activeFeederMap = new Map<string, number>();
      acAllocs.forEach((a) => {
        const rSeals = [a.row.accR1, a.row.accR2]
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean);
        const fSeals = [a.row.accF1, a.row.accF2]
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean);
        if (a.eligibleR && a.ratioR > 0 && a.row.rAf) {
          rSeals.forEach((s) => {
            if (feederSet.has(s) || a.row.rAf) {
              activeFeederMap.set(s, (activeFeederMap.get(s) || 0) + 1);
            }
          });
        }
        if (a.eligibleF && a.ratioF > 0 && a.row.fAf) {
          fSeals.forEach((s) => {
            if (feederSet.has(s) || a.row.fAf) {
              activeFeederMap.set(s, (activeFeederMap.get(s) || 0) + 1);
            }
          });
        }
      });

      // Check substep filter
      const lenMatch = subStep ? matchLengthTierFromText(subName, 0) : null;

      if (subStep && subText.includes('applicator')) {
        explanation = `Menghitung jumlah aplikator terminal Autocut aktif (${activeAppMap.size} jenis terminal unik dengan rasio AC > 0%), dibagi LOT efektif (${effectiveLot} pcs/lot).`;
        sections.push({
          id: 'ac-apps-kv',
          kind: 'KEY_VALUE',
          title: 'Daftar Aplikator Terminal Autocut Aktif',
          description: 'Terminal yang lolos syarat Autocut (wire < 3sq, masuk Master AutoCut, rasio > 0%).',
          facts: [
            { label: 'Total Aplikator Unik', value: `${activeAppMap.size} jenis`, accent: 'blue' },
            { label: 'Lot Efektif', value: `${effectiveLot} pcs/lot`, accent: 'slate' },
            ...Array.from(activeAppMap.entries()).map(([term, info]) => ({
              label: `Terminal ${term}`,
              value: `${info.ends} ujung`,
              subtext: `Rasio AC: ${info.ratioPct}%`,
              accent: 'emerald' as const,
            })),
          ],
        });
        sections.push({
          id: 'ac-apps-ppcs',
          kind: 'PPCS',
          title: 'Data PPCS Menggunakan Aplikator Autocut',
          rows: acAllocs.map((a) => ({
            row: a.row,
            wireSizeNum: a.sz,
            sharePct: Math.round(a.acShare * 100),
            note: [
              a.eligibleR && a.ratioR > 0 ? `R: ${a.row.termR} (${Math.round(a.ratioR * 100)}%)` : '',
              a.eligibleF && a.ratioF > 0 ? `F: ${a.row.termF} (${Math.round(a.ratioF * 100)}%)` : '',
            ]
              .filter(Boolean)
              .join(' | '),
            highlightCols: ['termR', 'termF', 'size'],
          })),
          noteHeader: 'Aplikator Aktif (R / F)',
          showShareCol: true,
        });
      } else if (subStep && subText.includes('feeder')) {
        const feederAllocs = acAllocs.filter((a) => {
          return (
            (a.eligibleR && a.ratioR > 0 && a.row.rAf) ||
            (a.eligibleF && a.ratioF > 0 && a.row.fAf)
          );
        });
        explanation = `Menghitung jenis Seal yang terdaftar di Master Auto-Feeder (${activeFeederMap.size} jenis unik pada wire Autocut aktif), dibagi LOT efektif (${effectiveLot} pcs/lot).`;
        sections.push({
          id: 'ac-feeder-kv',
          kind: 'KEY_VALUE',
          title: 'Daftar Auto-Feeder Seal Aktif',
          facts: [
            { label: 'Jenis Seal Feeder Aktif', value: `${activeFeederMap.size} jenis`, accent: 'blue' },
            { label: 'Lot Efektif', value: `${effectiveLot} pcs/lot`, accent: 'slate' },
            ...Array.from(activeFeederMap.entries()).map(([seal, cnt]) => ({
              label: `Seal ${seal}`,
              value: `${cnt} ujung`,
              subtext: 'Terdaftar di Master Feeder',
              accent: 'emerald' as const,
            })),
          ],
        });
        sections.push({
          id: 'ac-feeder-ppcs',
          kind: 'PPCS',
          title: 'Data PPCS dengan Seal Auto-Feeder',
          rows: feederAllocs.map((a) => ({
            row: a.row,
            wireSizeNum: a.sz,
            sharePct: Math.round(a.acShare * 100),
            note: [
              a.row.rAf
                ? `Acc R: ${[a.row.accR1, a.row.accR2].filter(Boolean).join('/') || 'Auto-Feeder'}`
                : '',
              a.row.fAf
                ? `Acc F: ${[a.row.accF1, a.row.accF2].filter(Boolean).join('/') || 'Auto-Feeder'}`
                : '',
            ]
              .filter(Boolean)
              .join(' | '),
            highlightCols: ['seal'],
          })),
          noteHeader: 'Seal Auto-Feeder',
          showShareCol: true,
          showSealCols: true,
        });
      } else if (subStep && lenMatch) {
        const filtered = acAllocs.filter((a) => {
          const m = matchLengthTierFromText(subName, a.row.cl);
          return m ? m.matched : false;
        });
        const tierQty = filtered.reduce((s, a) => s + a.acShare, 0);
        explanation = `Wire PPCS yang lolos Autocut (size < 3sq, terminal AutoCut aktif, share AC > 0%) dan masuk rentang panjang ${lenMatch.label}. Total efektif = ${tierQty.toFixed(2)} CCT dari ${filtered.length} baris PPCS.`;
        sections.push({
          id: 'ac-len-ppcs',
          kind: 'PPCS',
          title: `Data PPCS Autocut — Rentang ${lenMatch.label}`,
          description: `Menampilkan ${filtered.length} dari ${acAllocs.length} wire Autocut yang panjang potongnya (CL) berada pada rentang ini.`,
          rows: filtered.map((a) => ({
            row: a.row,
            wireSizeNum: a.sz,
            sharePct: Math.round(a.acShare * 100),
            note: `CL ${a.row.cl} mm • AC ${(a.acShare * 100).toFixed(0)}%`,
            highlightCols: ['cl', 'size', 'termR', 'termF'],
          })),
          noteHeader: 'Panjang & Alokasi AC',
          showShareCol: true,
        });
      } else {
        const uniqueWires = new Set(
          acAllocs.map((a) => `${a.row.kind}|${a.row.sizeRaw}|${a.row.colour}`)
        );
        explanation = `Wire PPCS yang masuk proses Autocutting (wire size < 3sq dengan minimal 1 ujung terminal AutoCut aktif). Total ${acAllocs.length} baris PPCS (efektif ${totalAcCct.toFixed(2)} CCT, ${uniqueWires.size} spek kabel unik, LOT ${effectiveLot}).`;
        sections.push({
          id: 'ac-summary-kv',
          kind: 'KEY_VALUE',
          title: 'Ringkasan Parameter Autocutting',
          facts: [
            { label: 'Baris PPCS Autocut', value: `${acAllocs.length} baris`, accent: 'blue' },
            { label: 'CCT Efektif Autocut', value: `${totalAcCct.toFixed(2)} CCT`, accent: 'emerald' },
            { label: 'Spek Kabel Unik', value: `${uniqueWires.size} jenis`, accent: 'violet' },
            { label: 'Aplikator / Seal Feeder', value: `${activeAppMap.size} app / ${activeFeederMap.size} feeder`, accent: 'slate' },
            { label: 'Lot Efektif', value: `${effectiveLot} pcs/lot`, accent: 'amber' },
          ],
        });
        sections.push({
          id: 'ac-all-ppcs',
          kind: 'PPCS',
          title: 'Data PPCS yang Masuk Autocutting',
          description: 'Hanya menampilkan baris PPCS dengan alokasi Autocut (AC Share) > 0%.',
          rows: acAllocs.map((a) => ({
            row: a.row,
            wireSizeNum: a.sz,
            sharePct: Math.round(a.acShare * 100),
            note: [
              a.eligibleR ? `R:AC(${Math.round(a.ratioR * 100)}%)` : 'R:Man',
              a.eligibleF ? `F:AC(${Math.round(a.ratioF * 100)}%)` : 'F:Man',
            ].join(' • '),
            highlightCols: ['cl', 'size', 'termR', 'termF'],
          })),
          noteHeader: 'Status Ujung (R / F)',
          showShareCol: true,
        });
      }
      break;
    }

    // -----------------------------------------------------------------
    // #3 SEMI-AUTOCUTTING
    // -----------------------------------------------------------------
    case 3: {
      const semiAllocs = allocs.filter(
        (a) =>
          a.row.kind !== '' &&
          a.row.colour !== '' &&
          a.row.colour[1] !== 'C' &&
          a.sz < 20 &&
          a.remShare > 0
      );
      const totalSemiCct = semiAllocs.reduce((s, a) => s + a.remShare, 0);

      const lenMatch = subStep ? matchLengthTierFromText(subName, 0) : null;
      const isLt2 =
        subStep && (subText.includes('< 2') || subText.includes('<2'));
      const is2to20 =
        subStep &&
        (subText.includes('2sq <=') ||
          subText.includes('2~20') ||
          subText.includes('2 <=') ||
          subText.includes('>= 2'));

      if (subStep && lenMatch) {
        const filtered = semiAllocs.filter((a) => {
          const m = matchLengthTierFromText(subName, a.row.cl);
          return m ? m.matched : false;
        });
        const tierQty = filtered.reduce((s, a) => s + a.remShare, 0);
        explanation = `Wire single-core PPCS (bukan shield, colour tidak kosong, size < 20sq, sisa non-Autocut > 0%) dengan panjang ${lenMatch.label}. Total efektif = ${tierQty.toFixed(2)} CCT dari ${filtered.length} baris PPCS.`;
        sections.push({
          id: 'semi-len-ppcs',
          kind: 'PPCS',
          title: `Data PPCS Semi-Autocutting — ${lenMatch.label}`,
          rows: filtered.map((a) => ({
            row: a.row,
            wireSizeNum: a.sz,
            sharePct: Math.round(a.remShare * 100),
            note: `CL ${a.row.cl} mm • Sisa Non-AC ${(a.remShare * 100).toFixed(0)}%`,
            highlightCols: ['cl', 'size', 'colour'],
          })),
          noteHeader: 'Panjang & Sisa Non-AC',
          showShareCol: true,
        });
      } else if (subStep && (isLt2 || is2to20)) {
        const filtered = semiAllocs.filter((a) =>
          isLt2 ? a.sz < 2 : a.sz >= 2 && a.sz < 20
        );
        const label = isLt2 ? 'Size < 2 sq' : '2 sq ≤ Size < 20 sq';
        const qtySum = filtered.reduce((s, a) => s + a.remShare, 0);
        explanation = `Wire Semi-Autocutting pada kelompok ukuran ${label}. Total efektif = ${qtySum.toFixed(2)} CCT dari ${filtered.length} baris PPCS.`;
        sections.push({
          id: 'semi-sz-ppcs',
          kind: 'PPCS',
          title: `Data PPCS Semi-Autocutting — ${label}`,
          rows: filtered.map((a) => ({
            row: a.row,
            wireSizeNum: a.sz,
            sharePct: Math.round(a.remShare * 100),
            note: `Size ${a.row.sizeRaw} (${a.sz} sq) • Sisa ${(a.remShare * 100).toFixed(0)}%`,
            highlightCols: ['size', 'cl'],
          })),
          noteHeader: 'Ukuran Wire & Sisa Non-AC',
          showShareCol: true,
        });
      } else {
        const uniqueWires = new Set(
          semiAllocs.map((a) => `${a.row.kind}|${a.row.sizeRaw}|${a.row.colour}`)
        );
        explanation = `Wire single-core PPCS (size < 20sq, bukan shield/blank colour) yang tidak dikerjakan Autocutting (Rem Share > 0%). ${
          excludeAutoCut ? 'Karena mode SMV aktif, seluruh wire eligible Autocut juga masuk ke sini. ' : ''
        }Total ${semiAllocs.length} baris PPCS (efektif ${totalSemiCct.toFixed(2)} CCT, ${uniqueWires.size} spek kabel unik).`;
        sections.push({
          id: 'semi-kv',
          kind: 'KEY_VALUE',
          title: 'Ringkasan Semi-Autocutting',
          facts: [
            { label: 'Baris PPCS Semi-Auto', value: `${semiAllocs.length} baris`, accent: 'blue' },
            { label: 'CCT Efektif', value: `${totalSemiCct.toFixed(2)} CCT`, accent: 'emerald' },
            { label: 'Spek Kabel Unik', value: `${uniqueWires.size} jenis`, accent: 'violet' },
            { label: 'Lot Efektif', value: `${effectiveLot} pcs/lot`, accent: 'amber' },
          ],
        });
        sections.push({
          id: 'semi-all-ppcs',
          kind: 'PPCS',
          title: 'Data PPCS yang Masuk Semi-Autocutting',
          rows: semiAllocs.map((a) => ({
            row: a.row,
            wireSizeNum: a.sz,
            sharePct: Math.round(a.remShare * 100),
            note:
              a.acShare > 0
                ? `Split AC ${(a.acShare * 100).toFixed(0)}% / Semi ${(a.remShare * 100).toFixed(0)}%`
                : '100% Semi-Autocut',
            highlightCols: ['size', 'colour', 'cl'],
          })),
          noteHeader: 'Alokasi Semi-Autocut',
          showShareCol: true,
        });
      }
      break;
    }

    // -----------------------------------------------------------------
    // #4 MANUAL-(AIR)CUTTING
    // -----------------------------------------------------------------
    case 4: {
      const manualCutRows = allocs.filter((a) => {
        if (a.row.kind === '') return false;
        const isShield = a.row.colour[1] === 'C';
        const isBlankColour = a.row.colour === '';
        const isBig = a.sz >= 20;
        return isShield || isBlankColour || isBig;
      });
      const shieldCnt = manualCutRows.filter((a) => a.row.colour[1] === 'C').length;
      const blankCnt = manualCutRows.filter((a) => a.row.colour === '').length;
      const bigCnt = manualCutRows.filter((a) => a.sz >= 20).length;

      explanation = `Wire PPCS khusus yang dipotong manual (Air-cutting): kabel Shield (huruf ke-2 warna = 'C'), warna kosong (multi-core/khusus), atau ukuran besar (≥ 20 sq). Total ${manualCutRows.length} baris PPCS.`;
      sections.push({
        id: 'mcut-kv',
        kind: 'KEY_VALUE',
        title: 'Klasifikasi Wire Manual-Cutting',
        facts: [
          { label: 'Total Wire Manual-Cut', value: `${manualCutRows.length} CCT`, accent: 'blue' },
          { label: 'Kabel Shield (C)', value: `${shieldCnt} CCT`, accent: 'violet' },
          { label: 'Kabel Besar (≥20sq)', value: `${bigCnt} CCT`, accent: 'amber' },
          { label: 'Warna Kosong / Khusus', value: `${blankCnt} CCT`, accent: 'slate' },
        ],
      });
      sections.push({
        id: 'mcut-ppcs',
        kind: 'PPCS',
        title: 'Data PPCS Manual-(Air)cutting',
        rows: manualCutRows.map((a) => {
          const tags: string[] = [];
          if (a.row.colour[1] === 'C') tags.push('Shield (C)');
          if (a.row.colour === '') tags.push('Blank Colour');
          if (a.sz >= 20) tags.push(`Big Wire (${a.sz} sq)`);
          return {
            row: a.row,
            wireSizeNum: a.sz,
            note: tags.join(' + '),
            highlightCols: ['colour', 'size', 'cl'],
          };
        }),
        noteHeader: 'Alasan Masuk Manual-Cut',
      });
      break;
    }

    // -----------------------------------------------------------------
    // #5 MANUAL-ACCESARY
    // -----------------------------------------------------------------
    case 5: {
      const markerPpcs = allocs.filter(
        (a) => a.row.markerR.trim() !== '' || a.row.markerF.trim() !== ''
      );
      const totalMarkerPcs = markerPpcs.reduce(
        (s, a) =>
          s + (a.row.markerR.trim() !== '' ? 1 : 0) + (a.row.markerF.trim() !== '' ? 1 : 0),
        0
      );
      const sealParts = pl.filter(isSealPart);
      const sealPpcs = allocs.filter(
        (a) =>
          a.row.accR1.trim() !== '' ||
          a.row.accR2.trim() !== '' ||
          a.row.accF1.trim() !== '' ||
          a.row.accF2.trim() !== '' ||
          a.row.rAf ||
          a.row.fAf
      );
      const sleeveParts = pl.filter(isSleevePart);
      const shrinkParts = pl.filter(isHeatShrinkPart);
      const ringParts = pl.filter(isRingTerminalPart);
      const shieldPpcs = allocs.filter((a) => a.row.colour[1] === 'C');
      const legacyVoParts = pl.filter((p) => {
        const s = `${p.partNumber} ${p.partName}`.toUpperCase();
        return s.includes('VOX') || s.includes('VOB') || s.includes('VINYL TUBE');
      });

      const isHeatgunMarker = subStep && (subText.includes('heatgun') || subText.includes('heat gun'));
      const isMarker = subStep && subText.includes('marker') && !isHeatgunMarker;
      const isSeal = subStep && subText.includes('seal');
      const isShrink = subStep && (subText.includes('shrink') || subText.includes('hst'));
      const isSleeve = subStep && subText.includes('sleeve');
      const isVo = subStep && (subText.includes('vinyl') || subText.includes('vo'));

      if (isHeatgunMarker) {
        explanation = `Proses Heatgun Marker memanaskan seluruh marker tube yang telah dipasang pada tahap Marker (${totalMarkerPcs} pcs dari ${markerPpcs.length} baris PPCS yang memiliki kolom Marker R dan/atau Marker F).`;
        sections.push({
          id: 'ma-hg-kv',
          kind: 'KEY_VALUE',
          title: 'Ringkasan Sumber Heatgun Marker',
          facts: [
            { label: 'Baris PPCS Bermarker', value: `${markerPpcs.length} baris`, accent: 'blue' },
            { label: 'Total Marker Dipanaskan', value: `${totalMarkerPcs} pcs`, accent: 'emerald' },
            { label: 'Tahap Substep', value: subStage || 'Main', accent: 'violet' },
          ],
        });
        sections.push({
          id: 'ma-hg-ppcs',
          kind: 'PPCS',
          title: 'Data PPCS — Daftar Marker Tube (R / F)',
          rows: markerPpcs.map((a) => {
            const cnt =
              (a.row.markerR.trim() !== '' ? 1 : 0) + (a.row.markerF.trim() !== '' ? 1 : 0);
            return {
              row: a.row,
              wireSizeNum: a.sz,
              note: `${cnt} marker (${[
                a.row.markerR ? `R: ${a.row.markerR}` : '',
                a.row.markerF ? `F: ${a.row.markerF}` : '',
              ]
                .filter(Boolean)
                .join(', ')})`,
              highlightCols: ['marker'],
            };
          }),
          noteHeader: 'Marker R / F',
          showMarkerCols: true,
        });
      } else if (isMarker) {
        explanation = `Menghitung pemasangan Marker Tube dari baris PPCS yang terisi kolom Marker R dan/atau Marker F. Total ${totalMarkerPcs} marker dari ${markerPpcs.length} wire PPCS.`;
        sections.push({
          id: 'ma-mrk-ppcs',
          kind: 'PPCS',
          title: 'Data PPCS — Wire dengan Marker Tube',
          rows: markerPpcs.map((a) => {
            const cnt =
              (a.row.markerR.trim() !== '' ? 1 : 0) + (a.row.markerF.trim() !== '' ? 1 : 0);
            return {
              row: a.row,
              wireSizeNum: a.sz,
              note: `${cnt} marker (${[
                a.row.markerR ? `R: ${a.row.markerR}` : '',
                a.row.markerF ? `F: ${a.row.markerF}` : '',
              ]
                .filter(Boolean)
                .join(', ')})`,
              highlightCols: ['marker'],
            };
          }),
          noteHeader: 'Detail Marker',
          showMarkerCols: true,
        });
      } else if (isSeal) {
        explanation = `Pemasangan Wire Seal manual: mengambil Qty Seal dari Part List dikurangi porsi seal yang sudah terpasang otomatis oleh Auto-Feeder di mesin Autocutting.`;
        sections.push({
          id: 'ma-seal-pl',
          kind: 'PART_LIST',
          title: 'Data Part List — Item Wire Seal',
          rows: sealParts.map((item) => ({
            item,
            note: feederSet.has(item.partNumber.trim().toUpperCase())
              ? 'Terdaftar di Master Feeder (dipotong porsi AC)'
              : 'Manual Wire Seal',
          })),
        });
        sections.push({
          id: 'ma-seal-ppcs',
          kind: 'PPCS',
          title: 'Data PPCS — Referensi Acc / Seal R & F per Wire',
          rows: sealPpcs.map((a) => {
            const accR = [a.row.accR1, a.row.accR2].filter(Boolean).join('/');
            const accF = [a.row.accF1, a.row.accF2].filter(Boolean).join('/');
            return {
              row: a.row,
              wireSizeNum: a.sz,
              note: [
                accR || a.row.rAf
                  ? `R: ${accR || 'Seal'}${a.eligibleR && a.ratioR > 0 && a.row.rAf ? ' (Auto-Feeder)' : ' (Manual)'}`
                  : '',
                accF || a.row.fAf
                  ? `F: ${accF || 'Seal'}${a.eligibleF && a.ratioF > 0 && a.row.fAf ? ' (Auto-Feeder)' : ' (Manual)'}`
                  : '',
              ]
                .filter(Boolean)
                .join(' | '),
              highlightCols: ['seal'],
            };
          }),
          noteHeader: 'Status Seal (Auto vs Manual)',
          showSealCols: true,
        });
      } else if (isShrink) {
        explanation = `Pemasangan Heat Shrink Tube dihitung dari kombinasi Ring Terminal di Part List, jumlah kabel Shield di PPCS, dan item Heat Shrink di Part List.`;
        sections.push({
          id: 'ma-hs-pl',
          kind: 'PART_LIST',
          title: 'Data Part List — Heat Shrink & Ring Terminal',
          rows: [
            ...shrinkParts.map((item) => ({ item, note: 'Heat Shrink Tube' })),
            ...ringParts.map((item) => ({ item, note: 'Ring Terminal (butuh Heat Shrink)' })),
          ],
        });
        sections.push({
          id: 'ma-hs-ppcs',
          kind: 'PPCS',
          title: 'Data PPCS — Kabel Shield (C)',
          rows: shieldPpcs.map((a) => ({
            row: a.row,
            wireSizeNum: a.sz,
            note: `Shield (${a.row.colour})`,
            highlightCols: ['colour'],
          })),
          noteHeader: 'Tipe Shield',
        });
      } else if (isSleeve) {
        explanation = `Pemasangan Sleeve bersumber langsung dari item Sleeve pada Part List (${sleeveParts.length} item).`;
        sections.push({
          id: 'ma-slv-pl',
          kind: 'PART_LIST',
          title: 'Data Part List — Item Sleeve',
          rows: sleeveParts.map((item) => ({ item, note: 'Sleeve' })),
        });
      } else if (isVo) {
        if (voSummary.pp.rows.length > 0) {
          explanation = `Pemasangan VO (Vinyl Tube VOB/VOX) dengan kolom Supply = "PP" pada sheet COT dihitung menggunakan Matriks VO berjenjang (${voSummary.pp.totalPieces} pcs, total ${voSummary.pp.totalSec.toFixed(2)} dtk).`;
          sections.push({
            id: 'ma-vo-table',
            kind: 'VO',
            title: 'Data Sheet COT — Vinyl Tube (VO) Supply: PP',
            description: 'Hanya baris VOB/VOX yang diarahkan ke proses Manual-Accesary (Supply = PP).',
            rows: voSummary.pp.rows,
          });
        } else {
          explanation = `Tidak ada baris VO (Supply = PP) di sheet COT; menggunakan fallback item VOX/VOB dari Part List (${legacyVoParts.length} item).`;
          sections.push({
            id: 'ma-vo-pl',
            kind: 'PART_LIST',
            title: 'Data Part List — Vinyl Tube (Legacy)',
            rows: legacyVoParts.map((item) => ({ item, note: 'Vinyl Tube (Part List)' })),
          });
        }
      } else {
        // Whole Process #5
        explanation = `Ringkasan seluruh data sumber proses Manual-Accesary: Marker & Heatgun Marker (${totalMarkerPcs} pcs), Wire Seal (${sealParts.length} part), Sleeve (${sleeveParts.length} part), Heat Shrink/Ring (${shrinkParts.length + ringParts.length} part), dan VO Supply PP (${voSummary.pp.rows.length} baris).`;
        if (markerPpcs.length > 0) {
          sections.push({
            id: 'ma-all-mrk',
            kind: 'PPCS',
            title: 'Data PPCS — Marker & Heatgun Marker',
            rows: markerPpcs.map((a) => ({
              row: a.row,
              wireSizeNum: a.sz,
              note: [
                a.row.markerR ? `R: ${a.row.markerR}` : '',
                a.row.markerF ? `F: ${a.row.markerF}` : '',
              ]
                .filter(Boolean)
                .join(' | '),
              highlightCols: ['marker'],
            })),
            noteHeader: 'Marker R / F',
            showMarkerCols: true,
          });
        }
        if (voSummary.pp.rows.length > 0) {
          sections.push({
            id: 'ma-all-vo',
            kind: 'VO',
            title: 'Data Sheet COT — Vinyl Tube (VO) Supply: PP',
            rows: voSummary.pp.rows,
          });
        }
        const accParts: AnnotatedPartRow[] = [
          ...sealParts.map((item) => ({ item, note: 'Wire Seal' })),
          ...sleeveParts.map((item) => ({ item, note: 'Sleeve' })),
          ...shrinkParts.map((item) => ({ item, note: 'Heat Shrink' })),
          ...ringParts.map((item) => ({ item, note: 'Ring Terminal' })),
        ];
        if (accParts.length > 0) {
          sections.push({
            id: 'ma-all-pl',
            kind: 'PART_LIST',
            title: 'Data Part List — Aksesoris Manual',
            rows: accParts,
          });
        }
      }
      break;
    }

    // -----------------------------------------------------------------
    // #6 MANUAL-CRIMPING
    // -----------------------------------------------------------------
    case 6: {
      const manualCrimpAllocs = allocs.filter((a) => {
        const manR = !isNonCrimpTerm(a.row.termR) && (!a.eligibleR || a.ratioR < 1);
        const manF = !isNonCrimpTerm(a.row.termF) && (!a.eligibleF || a.ratioF < 1);
        return manR || manF;
      });
      const manualTermParts = pl.filter((p) => {
        const nm = p.partName.toUpperCase();
        return (
          (nm.includes('TERM') || nm.includes('PIN') || nm.includes('RING') || nm.includes('CONT')) &&
          !isJointPart(p) &&
          !isConnectorPart(p) &&
          !isSealPart(p)
        );
      });

      const totalManualEnds = manualCrimpAllocs.reduce((sum, a) => {
        const rPart = !isNonCrimpTerm(a.row.termR)
          ? a.eligibleR
            ? 1 - a.ratioR
            : 1
          : 0;
        const fPart = !isNonCrimpTerm(a.row.termF)
          ? a.eligibleF
            ? 1 - a.ratioF
            : 1
          : 0;
        return sum + rPart + fPart;
      }, 0);

      explanation = `Crimping terminal manual mencakup ujung wire PPCS dengan terminal crimpable (bukan Joint/Solder) yang tidak dikerjakan oleh mesin Autocutting${
        excludeAutoCut ? ' (termasuk seluruh ujung Autocut karena mode SMV aktif)' : ''
      }. Total ${totalManualEnds.toFixed(2)} ujung manual pada ${manualCrimpAllocs.length} baris PPCS.`;

      sections.push({
        id: 'mc-kv',
        kind: 'KEY_VALUE',
        title: 'Ringkasan Manual Crimping',
        facts: [
          { label: 'Baris PPCS Manual Crimp', value: `${manualCrimpAllocs.length} baris`, accent: 'blue' },
          { label: 'Total Ujung Crimp Manual', value: `${totalManualEnds.toFixed(2)} ujung`, accent: 'emerald' },
          { label: 'Item Terminal Part List', value: `${manualTermParts.length} item`, accent: 'violet' },
          { label: 'Mode Aktif', value: variant.toUpperCase(), accent: 'amber' },
        ],
      });
      sections.push({
        id: 'mc-ppcs',
        kind: 'PPCS',
        title: 'Data PPCS — Ujung Terminal Manual Crimping',
        rows: manualCrimpAllocs.map((a) => {
          const rShare = !isNonCrimpTerm(a.row.termR)
            ? a.eligibleR
              ? 1 - a.ratioR
              : 1
            : 0;
          const fShare = !isNonCrimpTerm(a.row.termF)
            ? a.eligibleF
              ? 1 - a.ratioF
              : 1
            : 0;
          const notes: string[] = [];
          if (rShare > 0) notes.push(`R: ${a.row.termR} (${Math.round(rShare * 100)}%)`);
          if (fShare > 0) notes.push(`F: ${a.row.termF} (${Math.round(fShare * 100)}%)`);
          return {
            row: a.row,
            wireSizeNum: a.sz,
            note: notes.join(' | '),
            highlightCols: ['termR', 'termF', 'size'],
          };
        }),
        noteHeader: 'Ujung Crimp Manual',
      });
      if (manualTermParts.length > 0) {
        sections.push({
          id: 'mc-pl',
          kind: 'PART_LIST',
          title: 'Data Part List — Daftar Terminal',
          rows: manualTermParts.map((item) => ({
            item,
            note: item.desc ? `Desc: ${item.desc}` : 'Terminal Part List',
          })),
        });
      }
      break;
    }

    // -----------------------------------------------------------------
    // #7 TWIST
    // -----------------------------------------------------------------
    case 7: {
      const { twRows, rowBundleMap, totalBundles, totalLenM } = buildTwistBundlesMap(ppcs);
      explanation = `Baris PPCS yang memiliki isi pada kolom Twist dikelompokkan menggunakan union-find berdasarkan pasangan CCT menjadi ${totalBundles} bundle twist (${twRows.length} CCT, total panjang rata-rata ${totalLenM.toFixed(2)} m).`;
      sections.push({
        id: 'tw-kv',
        kind: 'KEY_VALUE',
        title: 'Ringkasan Bundle Twist',
        facts: [
          { label: 'Jumlah Bundle Twist', value: `${totalBundles} bundle`, accent: 'blue' },
          { label: 'Total Wire Twisted', value: `${twRows.length} CCT`, accent: 'emerald' },
          { label: 'Total Panjang Bundle', value: `${totalLenM.toFixed(3)} m`, accent: 'violet' },
        ],
      });
      sections.push({
        id: 'tw-ppcs',
        kind: 'PPCS',
        title: 'Data PPCS — Wire yang Di-Twist',
        rows: twRows.map((r) => {
          const b = rowBundleMap.get(r.cctNo);
          return {
            row: r,
            wireSizeNum: parseWireSize(r.sizeRaw),
            note: b
              ? `Bundle #${b.bundleNo} (${b.members} wire, avg ${b.avgLenMm.toFixed(0)} mm)`
              : `Twist: ${r.twist}`,
            highlightCols: ['twist', 'cl'],
          };
        }),
        noteHeader: 'Grup Bundle Twist',
        showTwistCol: true,
      });
      break;
    }

    // -----------------------------------------------------------------
    // #9 PRE-JOINT
    // -----------------------------------------------------------------
    case 9: {
      const jointParts = pl.filter(isJointPart);
      const jointPpcs = allocs.filter((a) => a.row.jointNo.trim() !== '');
      const lenMatch = subStep ? matchLengthTierFromText(subName, 0) : null;
      const filteredPpcs = lenMatch
        ? jointPpcs.filter((a) => {
            const m = matchLengthTierFromText(subName, a.row.cl);
            return m ? m.matched : false;
          })
        : jointPpcs;

      explanation = lenMatch
        ? `Persiapan wire Joint (Pre-Joint) untuk baris PPCS yang memiliki Joint No dengan rentang panjang ${lenMatch.label} (${filteredPpcs.length} dari ${jointPpcs.length} wire Joint).`
        : `Persiapan Pre-Joint bersumber dari seluruh baris PPCS yang memiliki Joint No (${jointPpcs.length} wire) dan daftar komponen Joint pada Part List (${jointParts.length} item).`;

      sections.push({
        id: 'pj-ppcs',
        kind: 'PPCS',
        title: lenMatch
          ? `Data PPCS Pre-Joint — ${lenMatch.label}`
          : 'Data PPCS — Wire dengan Joint No',
        rows: filteredPpcs.map((a) => ({
          row: a.row,
          wireSizeNum: a.sz,
          note: `Joint ${a.row.jointNo} • CL ${a.row.cl} mm (${a.row.cl > 1000 ? 'Long' : 'Short'})`,
          highlightCols: ['joint', 'cl'],
        })),
        noteHeader: 'Joint No & Klasifikasi Panjang',
        showJointCol: true,
      });
      if (jointParts.length > 0) {
        sections.push({
          id: 'pj-pl',
          kind: 'PART_LIST',
          title: 'Data Part List — Komponen Joint',
          rows: jointParts.map((item) => ({
            item,
            note: OPEN_BARREL_SET.has(item.partNumber.trim().toUpperCase())
              ? 'Open Barrel Joint'
              : 'Close Barrel / Joint',
          })),
        });
      }
      break;
    }

    // -----------------------------------------------------------------
    // #10 JOINT
    // -----------------------------------------------------------------
    case 10: {
      const isOpenOnly = subStep && subText.includes('open');
      const isCloseOnly = subStep && subText.includes('close');

      const openParts = pl.filter((p) =>
        OPEN_BARREL_SET.has(p.partNumber.trim().toUpperCase())
      );
      const closeParts = pl.filter((p) => {
        const pn = p.partNumber.trim().toUpperCase();
        return (
          (JOINT_CODE_SET.has(pn) && !OPEN_BARREL_SET.has(pn)) ||
          pn.startsWith('B-') ||
          pn.startsWith('P-')
        );
      });

      const shownParts = isOpenOnly
        ? openParts
        : isCloseOnly
        ? closeParts
        : [...openParts, ...closeParts];

      const jointPpcs = allocs.filter((a) => {
        const tR = a.row.termR.trim().toUpperCase();
        const tF = a.row.termF.trim().toUpperCase();
        if (isOpenOnly) {
          return OPEN_BARREL_SET.has(tR) || OPEN_BARREL_SET.has(tF);
        }
        if (isCloseOnly) {
          return (
            tR.startsWith('B-') ||
            tR.startsWith('P-') ||
            tF.startsWith('B-') ||
            tF.startsWith('P-')
          );
        }
        return (
          a.row.jointNo.trim() !== '' ||
          JOINT_CODE_SET.has(tR) ||
          JOINT_CODE_SET.has(tF)
        );
      });

      explanation = isOpenOnly
        ? `Joint Open Barrel menggunakan part 553800 / 565200 dari Part List (${openParts.length} item) dan wire PPCS terkait (${jointPpcs.length} baris).`
        : isCloseOnly
        ? `Joint Close Barrel menggunakan sleeve kode B-* / P-* dari Part List (${closeParts.length} item) dan wire PPCS terkait (${jointPpcs.length} baris).`
        : `Proses Joint menggabungkan Open Barrel (${openParts.length} item Part List) dan Close Barrel (${closeParts.length} item Part List) beserta wire Joint pada PPCS (${jointPpcs.length} baris).`;

      sections.push({
        id: 'jt-pl',
        kind: 'PART_LIST',
        title: isOpenOnly
          ? 'Data Part List — Joint Open Barrel (553800 / 565200)'
          : isCloseOnly
          ? 'Data Part List — Joint Close Barrel (B-* / P-*)'
          : 'Data Part List — Semua Komponen Joint',
        rows: shownParts.map((item) => ({
          item,
          note: OPEN_BARREL_SET.has(item.partNumber.trim().toUpperCase())
            ? 'Open Barrel'
            : 'Close Barrel',
        })),
      });
      sections.push({
        id: 'jt-ppcs',
        kind: 'PPCS',
        title: 'Data PPCS — Wire yang Masuk Proses Joint',
        rows: jointPpcs.map((a) => ({
          row: a.row,
          wireSizeNum: a.sz,
          note: [
            a.row.jointNo ? `Joint: ${a.row.jointNo}` : '',
            a.row.termR ? `R: ${a.row.termR}` : '',
            a.row.termF ? `F: ${a.row.termF}` : '',
          ]
            .filter(Boolean)
            .join(' • '),
          highlightCols: ['joint', 'termR', 'termF'],
        })),
        noteHeader: 'Kode Joint / Terminal',
        showJointCol: true,
      });
      break;
    }

    // -----------------------------------------------------------------
    // #11 SOLDER / DIP SOLDERING
    // -----------------------------------------------------------------
    case 11: {
      const isCelupOnly = subStep && (subText.includes('dip') || subText.includes('celup'));
      const isManualSolderOnly =
        subStep && !isCelupOnly && (subText.includes('solder') || subText.includes('hand'));

      const getSolderFields = (r: PpcsWireItem) => [
        r.termR,
        r.accR1,
        r.accR2,
        r.noteR || '',
        r.termF,
        r.accF1,
        r.accF2,
        r.noteF || '',
      ];
      const hasDip = (r: PpcsWireItem) =>
        r.kind !== '' && getSolderFields(r).some((x) => x.toLowerCase().includes('celup'));
      const hasManualSolder = (r: PpcsWireItem) =>
        r.kind !== '' &&
        getSolderFields(r).some(
          (x) => x.toLowerCase().includes('solder') && !x.toLowerCase().includes('celup')
        );

      const solderPpcs = allocs.filter((a) => {
        if (isCelupOnly) return hasDip(a.row);
        if (isManualSolderOnly) return hasManualSolder(a.row);
        return hasDip(a.row) || hasManualSolder(a.row);
      });

      explanation = isCelupOnly
        ? `Dip Soldering (Celup) diambil dari baris PPCS yang memiliki kata CELUP pada kolom Term R/F, ACC R/F, atau Note R/F (${solderPpcs.length} baris).`
        : isManualSolderOnly
        ? `Manual Soldering diambil dari baris PPCS yang memiliki kata SOLDER (non-celup) pada kolom Term R/F, ACC R/F, atau Note R/F (${solderPpcs.length} baris).`
        : `Seluruh baris PPCS yang memiliki kata SOLDER atau CELUP pada kolom Term R/F, ACC R/F, atau Note R/F (${solderPpcs.length} baris).`;

      sections.push({
        id: 'sld-ppcs',
        kind: 'PPCS',
        title: 'Data PPCS — Solder / Dip Soldering',
        rows: solderPpcs.map((a) => {
          const r = a.row;
          const matchFn = (val: string) => {
            const lower = val.toLowerCase();
            if (isCelupOnly) return lower.includes('celup');
            if (isManualSolderOnly) return lower.includes('solder') && !lower.includes('celup');
            return lower.includes('solder') || lower.includes('celup');
          };

          const highlightCols: NonNullable<AnnotatedPpcsRow['highlightCols']> = [];
          const sources: string[] = [];
          if (matchFn(r.termR)) {
            highlightCols.push('termR');
            sources.push('Term R');
          }
          if (matchFn(r.termF)) {
            highlightCols.push('termF');
            sources.push('Term F');
          }
          if (matchFn(r.accR1) || matchFn(r.accR2)) {
            highlightCols.push('accR');
            sources.push('ACC R');
          }
          if (matchFn(r.accF1) || matchFn(r.accF2)) {
            highlightCols.push('accF');
            sources.push('ACC F');
          }
          if (matchFn(r.noteR || '')) {
            highlightCols.push('noteR');
            sources.push('Note R');
          }
          if (matchFn(r.noteF || '')) {
            highlightCols.push('noteF');
            sources.push('Note F');
          }

          const dip = hasDip(r);
          const manual = hasManualSolder(r);
          const kindLabel = isCelupOnly
            ? 'Dip / Celup'
            : isManualSolderOnly
            ? 'Manual Solder'
            : dip && manual
            ? 'Manual Solder + Dip / Celup'
            : dip
            ? 'Dip / Celup'
            : 'Manual Solder';

          return {
            row: r,
            wireSizeNum: a.sz,
            note: sources.length > 0 ? `${kindLabel} (${sources.join(', ')})` : kindLabel,
            highlightCols,
          };
        }),
        noteHeader: 'Jenis & Sumber Deteksi',
        showSealCols: true,
        sealColsTitle: ['ACC R', 'ACC F'],
        showNoteCols: true,
      });
      break;
    }

    // -----------------------------------------------------------------
    // #12 BUZZER & #13 OPEN JACKET
    // -----------------------------------------------------------------
    case 12:
    case 13: {
      const shieldPpcs = allocs.filter((a) => a.row.colour[1] === 'C');
      explanation =
        processId === 12
          ? `Proses Buzzer memeriksa kontinuitas kabel Shield (huruf ke-2 kolom Colour = 'C') dari data PPCS (${shieldPpcs.length} wire shield).`
          : `Proses Open Jacket mengupas selubung luar kabel Shield (huruf ke-2 kolom Colour = 'C') dari data PPCS (${shieldPpcs.length} wire shield).`;
      sections.push({
        id: `sh-${processId}-kv`,
        kind: 'KEY_VALUE',
        title: processId === 12 ? 'Ringkasan Buzzer (Shield)' : 'Ringkasan Open Jacket (Shield)',
        facts: [
          { label: 'Total Wire Shield (C)', value: `${shieldPpcs.length} CCT`, accent: 'violet' },
          { label: 'Total PPCS Assy', value: `${ppcs.length} CCT`, accent: 'slate' },
        ],
      });
      sections.push({
        id: `sh-${processId}-ppcs`,
        kind: 'PPCS',
        title: 'Data PPCS — Kabel Shield (Colour[1] = "C")',
        rows: shieldPpcs.map((a) => ({
          row: a.row,
          wireSizeNum: a.sz,
          note: `Shield Colour: ${a.row.colour} • Size ${a.row.sizeRaw}`,
          highlightCols: ['colour', 'size'],
        })),
        noteHeader: 'Identifikasi Shield',
      });
      break;
    }

    // -----------------------------------------------------------------
    // #14 HEATING
    // -----------------------------------------------------------------
    case 14: {
      const ringParts = pl.filter(isRingTerminalPart);
      const jointParts = pl.filter(isJointPart);
      const shieldPpcs = allocs.filter((a) => a.row.colour[1] === 'C');
      const j0Ppcs = allocs.filter(
        (a) =>
          a.row.jointNo.trim().toUpperCase().startsWith('J0') ||
          `${a.row.termR} ${a.row.termF}`.toUpperCase().includes('SOLDER')
      );

      explanation = `Proses Heating (Heat Shrink) menghitung total titik pemanasan dari: Ring Terminal (${ringParts.length} item Part List), Joint (${jointParts.length} item Part List), Solder/J0 (${j0Ppcs.length} baris PPCS), dan 2× ujung kabel Shield (${shieldPpcs.length} wire = ${shieldPpcs.length * 2} ujung).`;

      sections.push({
        id: 'ht-kv',
        kind: 'KEY_VALUE',
        title: 'Komposisi Titik Heating',
        facts: [
          { label: 'Ring Terminal (Part List)', value: `${ringParts.reduce((s, p) => s + p.qty, 0)} pcs`, accent: 'blue' },
          { label: 'Joint (Part List)', value: `${jointParts.reduce((s, p) => s + p.qty, 0)} pcs`, accent: 'emerald' },
          { label: 'Shield Wire (2× ujung)', value: `${shieldPpcs.length * 2} ujung (${shieldPpcs.length} wire)`, accent: 'violet' },
          { label: 'J0 / Solder PPCS', value: `${j0Ppcs.length} baris`, accent: 'amber' },
        ],
      });
      if (ringParts.length + jointParts.length > 0) {
        sections.push({
          id: 'ht-pl',
          kind: 'PART_LIST',
          title: 'Data Part List — Ring Terminal & Joint',
          rows: [
            ...ringParts.map((item) => ({ item, note: 'Ring Terminal' })),
            ...jointParts.map((item) => ({ item, note: 'Joint' })),
          ],
        });
      }
      if (shieldPpcs.length + j0Ppcs.length > 0) {
        const combinedMap = new Map<string, AnnotatedPpcsRow>();
        shieldPpcs.forEach((a) =>
          combinedMap.set(a.row.cctNo, {
            row: a.row,
            wireSizeNum: a.sz,
            note: 'Shield Wire (2× titik heating)',
            highlightCols: ['colour'],
          })
        );
        j0Ppcs.forEach((a) => {
          const prev = combinedMap.get(a.row.cctNo);
          combinedMap.set(a.row.cctNo, {
            row: a.row,
            wireSizeNum: a.sz,
            note: prev ? `${prev.note} + J0/Solder` : `J0 / Solder (${a.row.jointNo || a.row.termR || a.row.termF})`,
            highlightCols: ['joint', 'termR', 'termF'],
          });
        });
        sections.push({
          id: 'ht-ppcs',
          kind: 'PPCS',
          title: 'Data PPCS — Shield & J0/Solder',
          rows: Array.from(combinedMap.values()),
          noteHeader: 'Sumber Titik Heating',
          showJointCol: true,
        });
      }
      break;
    }

    // -----------------------------------------------------------------
    // #16 HOUSING
    // -----------------------------------------------------------------
    case 16: {
      const connParts = pl.filter(isConnectorPart);
      const housingTermParts = pl.filter(
        (p) =>
          !isConnectorPart(p) &&
          !isRingTerminalPart(p) &&
          !isJointPart(p) &&
          !isSleevePart(p) &&
          !isSealPart(p) &&
          (p.partName.toUpperCase().includes('TERM') ||
            p.partName.toUpperCase().includes('PIN') ||
            p.partName.toUpperCase().includes('CONT'))
      );
      const nonJointPpcs = allocs.filter((a) => a.row.jointNo.trim() === '');
      const jointPpcs = allocs.filter((a) => a.row.jointNo.trim() !== '');

      const isVoSub = subStep && (subText.includes('vinyl') || subText.includes('vo'));
      const isConnSub = subStep && (subText.includes('connector') || subText.includes('housing') || subText.includes('conn'));
      const isInsertSub = subStep && (subText.includes('insert') || subText.includes('terminal'));
      const isNonJointSub = subStep && subText.includes('non-joint');
      const isJointSub = subStep && !isNonJointSub && subText.includes('joint');

      if (isVoSub) {
        explanation = `Pemasangan VO (Vinyl Tube VOB/VOX) dengan kolom Supply = "H" pada sheet COT masuk ke proses Housing (${voSummary.h.totalPieces} pcs, total ${voSummary.h.totalSec.toFixed(2)} dtk).`;
        sections.push({
          id: 'hsg-vo',
          kind: 'VO',
          title: 'Data Sheet COT — Vinyl Tube (VO) Supply: H',
          description: 'Hanya baris VOB/VOX dengan Supply = H (Housing).',
          rows: voSummary.h.rows,
        });
      } else if (isConnSub) {
        explanation = `Connector Housing diambil dari Part List dengan Routing ID = 20 atau nama item Connector/Housing (${connParts.length} item, total ${connParts.reduce((s, p) => s + p.qty, 0)} pcs).`;
        sections.push({
          id: 'hsg-conn-pl',
          kind: 'PART_LIST',
          title: 'Data Part List — Connector / Housing',
          rows: connParts.map((item) => ({
            item,
            note: `Routing ID: ${item.routingId || '-'} • Qty ${item.qty}`,
          })),
        });
      } else if (isInsertSub) {
        const totalTermQty = housingTermParts.reduce((s, p) => s + p.qty, 0);
        explanation = `Insert Terminal di Housing mengalokasikan ${housingInsertRatioPct}% dari total housing terminal di Part List (${totalTermQty} pcs → ${(
          (totalTermQty * housingInsertRatioPct) /
          100
        ).toFixed(2)} pcs di Housing; sisa ${100 - housingInsertRatioPct}% di Assembly).`;
        sections.push({
          id: 'hsg-ins-kv',
          kind: 'KEY_VALUE',
          title: 'Pembagian Insert Terminal Housing vs Assembly',
          facts: [
            { label: 'Total Terminal Housing (Part List)', value: `${totalTermQty} pcs`, accent: 'blue' },
            { label: 'Rasio Insert di Housing', value: `${housingInsertRatioPct}%`, accent: 'emerald' },
            { label: 'Qty Efektif di Housing', value: `${((totalTermQty * housingInsertRatioPct) / 100).toFixed(2)} pcs`, accent: 'violet' },
            { label: 'Sisa ke Assembly', value: `${100 - housingInsertRatioPct}%`, accent: 'amber' },
          ],
        });
        sections.push({
          id: 'hsg-ins-pl',
          kind: 'PART_LIST',
          title: 'Data Part List — Terminal Housing',
          rows: housingTermParts.map((item) => ({
            item,
            note: `Porsi Housing (${housingInsertRatioPct}%): ${((item.qty * housingInsertRatioPct) / 100).toFixed(2)} pcs`,
          })),
        });
      } else if (isNonJointSub || isJointSub) {
        const targetRows = isNonJointSub ? nonJointPpcs : jointPpcs;
        explanation = isNonJointSub
          ? `Wire Non-Joint pada proses Housing berasal dari baris PPCS dengan kolom Joint No kosong (${nonJointPpcs.length} CCT).`
          : `Wire Joint pada proses Housing berasal dari baris PPCS dengan kolom Joint No terisi (${jointPpcs.length} CCT).`;
        sections.push({
          id: 'hsg-wire-ppcs',
          kind: 'PPCS',
          title: isNonJointSub ? 'Data PPCS — Wire Non-Joint' : 'Data PPCS — Wire Joint',
          rows: targetRows.map((a) => ({
            row: a.row,
            wireSizeNum: a.sz,
            note: a.row.jointNo ? `Joint: ${a.row.jointNo}` : 'Non-Joint',
            highlightCols: ['joint'],
          })),
          noteHeader: 'Status Joint',
          showJointCol: true,
        });
      } else {
        explanation = `Proses Housing menggunakan Connector (${connParts.length} item), Terminal Housing (${housingTermParts.length} item × ${housingInsertRatioPct}%), Wire PPCS (${ppcs.length} CCT: ${nonJointPpcs.length} non-joint, ${jointPpcs.length} joint), dan VO Supply H (${voSummary.h.rows.length} baris).`;
        if (connParts.length > 0) {
          sections.push({
            id: 'hsg-all-conn',
            kind: 'PART_LIST',
            title: 'Data Part List — Connector & Terminal Housing',
            rows: [
              ...connParts.map((item) => ({ item, note: 'Connector (Routing 20)' })),
              ...housingTermParts.map((item) => ({
                item,
                note: `Terminal (${housingInsertRatioPct}% Housing)`,
              })),
            ],
          });
        }
        if (voSummary.h.rows.length > 0) {
          sections.push({
            id: 'hsg-all-vo',
            kind: 'VO',
            title: 'Data Sheet COT — Vinyl Tube (VO) Supply: H',
            rows: voSummary.h.rows,
          });
        }
        sections.push({
          id: 'hsg-all-ppcs',
          kind: 'PPCS',
          title: 'Data PPCS — Seluruh Wire Housing',
          rows: allocs.map((a) => ({
            row: a.row,
            wireSizeNum: a.sz,
            note: a.row.jointNo ? `Joint (${a.row.jointNo})` : 'Non-Joint',
            highlightCols: ['joint'],
          })),
          noteHeader: 'Klasifikasi Wire',
          showJointCol: true,
        });
      }
      break;
    }

    // -----------------------------------------------------------------
    // #17 ASSEMBLY
    // -----------------------------------------------------------------
    case 17: {
      const longWirePpcs = allocs.filter((a) => a.row.cl > 2500);
      const spotRes = calculateSpotTapeFromPartList(pl);
      const housingTermParts = pl.filter(
        (p) =>
          !isConnectorPart(p) &&
          !isRingTerminalPart(p) &&
          !isJointPart(p) &&
          !isSleevePart(p) &&
          !isSealPart(p) &&
          (p.partName.toUpperCase().includes('TERM') ||
            p.partName.toUpperCase().includes('PIN') ||
            p.partName.toUpperCase().includes('CONT'))
      );

      const isLongUntangle = subStep && (subText.includes('2500') || subText.includes('urai') || subText.includes('gulung'));
      const isVoSub = subStep && (subText.includes('vinyl') || subText.includes('vo'));
      const isSpotSub = subStep && subText.includes('spot tape');
      const isPointSub = subStep && (subText.includes('point') || subText.includes('ujung'));
      const isBranchSub = subStep && (subText.includes('branch') || subText.includes('cabang'));
      const isPreCotSub = subStep && subText.includes('pre-cot');
      const isPostCotSub = subStep && subText.includes('post-cot');
      const isInsertCotSub =
        subStep &&
        (subText.includes('pemasangan cot') ||
          subText.includes('insert cot') ||
          subText.includes('cot-b') ||
          subText.includes('h-cot'));
      const isInsertTermSub = subStep && subText.includes('insert terminal');
      const isMeasuringSub = subStep && subText.includes('measur');
      const isAccSub =
        subStep &&
        (subText.includes('marker') ||
          subText.includes('clip') ||
          subText.includes('clamp') ||
          subText.includes('nameplate'));
      const isFixedSub =
        subStep &&
        (subText.includes('barcode') ||
          subText.includes('transport') ||
          subText.includes('jig') ||
          subText.includes('scan'));

      if (isLongUntangle) {
        explanation = `Urai gulungan wire panjang hanya menghitung baris PPCS dengan Cut Length (CL) > 2500 mm (${longWirePpcs.length} dari ${ppcs.length} wire PPCS).`;
        sections.push({
          id: 'asm-long-ppcs',
          kind: 'PPCS',
          title: 'Data PPCS — Wire Panjang (CL > 2500 mm)',
          rows: longWirePpcs.map((a) => ({
            row: a.row,
            wireSizeNum: a.sz,
            note: `CL ${a.row.cl} mm (> 2500 mm)`,
            highlightCols: ['cl'],
          })),
          noteHeader: 'Cut Length',
        });
      } else if (isVoSub) {
        explanation = `Pemasangan VO (Vinyl Tube VOB/VOX) dengan kolom Supply = "A" (atau default Assembly) pada sheet COT (${voSummary.a.totalPieces} pcs, total ${voSummary.a.totalSec.toFixed(2)} dtk).`;
        sections.push({
          id: 'asm-vo',
          kind: 'VO',
          title: 'Data Sheet COT — Vinyl Tube (VO) Supply: A',
          description: 'Hanya baris VOB/VOX yang diarahkan ke proses Assembly (Supply = A).',
          rows: voSummary.a.rows,
        });
      } else if (isSpotSub) {
        const manualQty = comps?.spotTapeQty;
        explanation =
          manualQty !== undefined && manualQty > 0
            ? `Spot Tape menggunakan nilai manual (${manualQty} titik). Di bawah ini tetap ditampilkan hasil deteksi otomatis dari Part List (${spotRes.spotCount} titik dari ${spotRes.totalMeters.toFixed(2)} m tape non-Black) sebagai referensi.`
            : `Spot Tape dihitung otomatis dari item Tape berwarna (non-Black) di Part List: total ${spotRes.totalMeters.toFixed(2)} m ÷ 0.2 m/titik (dibulatkan ke atas) = ${spotRes.spotCount} titik.`;
        sections.push({
          id: 'asm-spot',
          kind: 'SPOT_TAPE',
          title: 'Analisis Sumber Spot Tape dari Part List',
          matchedItems: spotRes.matchedItems,
          excludedItems: spotRes.excludedTapeItems,
          totalMeters: spotRes.totalMeters,
          autoSpotCount: spotRes.spotCount,
          manualSpotOverride: manualQty && manualQty > 0 ? manualQty : undefined,
        });
      } else if (isPointSub) {
        const ptRows = cotSummary.rows.filter((r) => r.pointCount > 0);
        explanation = `Taping Point / Ujung COT dihitung dari node angka pada kolom Tube No di sheet COT (${cotSummary.totalPointCount} titik ujung pada ${ptRows.length} baris COT, total ${cotSummary.totalPointSec.toFixed(2)} dtk).`;
        sections.push({
          id: 'asm-cot-pt',
          kind: 'COT',
          title: 'Data Sheet COT — Baris dengan Node Point (Ujung)',
          rows: ptRows,
          highlightMode: 'point',
        });
      } else if (isBranchSub) {
        const brRows = cotSummary.rows.filter((r) => r.branchCount > 0);
        explanation = `Taping Branch / Cabang COT dihitung dari node huruf pada kolom Tube No di sheet COT (${cotSummary.totalBranchCount} pertemuan cabang pada ${brRows.length} baris COT, ${cotSummary.multiBranchCount} multi-branch, total ${cotSummary.totalBranchSec.toFixed(2)} dtk).`;
        sections.push({
          id: 'asm-cot-br',
          kind: 'COT',
          title: 'Data Sheet COT — Baris dengan Node Branch (Cabang)',
          rows: brRows,
          highlightMode: 'branch',
          branchStats: cotSummary.branchStats,
        });
      } else if (isPreCotSub || isPostCotSub || isInsertCotSub) {
        const isCotB = subText.includes('cot-b');
        const isHCot = subText.includes('h-cot');
        const filteredCot = isCotB
          ? cotSummary.rows.filter((r) => r.cotKind === 'COT-B')
          : isHCot
          ? cotSummary.rows.filter((r) => r.cotKind === 'H-COT')
          : cotSummary.rows;
        const mode = isPreCotSub ? 'pre' : isPostCotSub ? 'post' : 'insert';
        explanation = `Perhitungan ${subName} menggunakan data sheet COT non-VO (${filteredCot.length} baris COT, total panjang ${filteredCot.reduce((s, r) => s + r.lengthMm * r.qty, 0).toFixed(0)} mm) dikalikan matriks Master COT V2.`;
        sections.push({
          id: 'asm-cot-stage',
          kind: 'COT',
          title: `Data Sheet COT — ${subName}`,
          rows: filteredCot,
          highlightMode: mode,
        });
      } else if (isInsertTermSub) {
        const remPct = 100 - housingInsertRatioPct;
        const totalTermQty = housingTermParts.reduce((s, p) => s + p.qty, 0);
        explanation = `Insert Terminal di Assembly mengambil porsi sisa (${remPct}%) dari total housing terminal di Part List (${totalTermQty} pcs → ${((totalTermQty * remPct) / 100).toFixed(2)} pcs), karena ${housingInsertRatioPct}% sudah dihitung di proses Housing.`;
        sections.push({
          id: 'asm-insterm-kv',
          kind: 'KEY_VALUE',
          title: 'Alokasi Insert Terminal di Assembly',
          facts: [
            { label: 'Total Terminal (Part List)', value: `${totalTermQty} pcs`, accent: 'blue' },
            { label: 'Porsi Housing', value: `${housingInsertRatioPct}%`, accent: 'slate' },
            { label: 'Porsi Sisa Assembly', value: `${remPct}%`, accent: 'emerald' },
            { label: 'Qty Efektif Assembly', value: `${((totalTermQty * remPct) / 100).toFixed(2)} pcs`, accent: 'violet' },
          ],
        });
        sections.push({
          id: 'asm-insterm-pl',
          kind: 'PART_LIST',
          title: 'Data Part List — Terminal Insert Assembly',
          rows: housingTermParts.map((item) => ({
            item,
            note: `Porsi Assembly (${remPct}%): ${((item.qty * remPct) / 100).toFixed(2)} pcs`,
          })),
        });
      } else if (isMeasuringSub) {
        explanation = `Measuring menghitung total tarikan COT (${cotSummary.totalTarikanCot.toFixed(2)} tarikan dari ${cotSummary.rows.length} baris COT) ditambah +15% toleransi jalur non-COT.`;
        sections.push({
          id: 'asm-meas-kv',
          kind: 'KEY_VALUE',
          title: 'Parameter Measuring Assembly',
          facts: [
            { label: 'Baris COT Aktif', value: `${cotSummary.rows.length} baris`, accent: 'blue' },
            { label: 'Total Tarikan COT', value: `${cotSummary.totalTarikanCot.toFixed(2)}`, accent: 'emerald' },
            { label: 'Faktor Non-COT', value: '+15%', accent: 'amber' },
          ],
        });
        sections.push({
          id: 'asm-meas-cot',
          kind: 'COT',
          title: 'Data Sheet COT — Sumber Tarikan Measuring',
          rows: cotSummary.rows,
          highlightMode: 'all',
        });
      } else if (isAccSub) {
        const keyword = subText.includes('clip')
          ? 'CLIP'
          : subText.includes('clamp')
          ? 'CLAMP'
          : subText.includes('nameplate')
          ? 'NAME'
          : 'MARKER';
        const matchedParts = pl.filter((p) =>
          `${p.partName} ${p.partNumber}`.toUpperCase().includes(keyword)
        );
        explanation = `Pemasangan aksesoris Assembly (${subName}) bersumber dari jumlah komponen Assembly (input manual / auto-ekstrak Part List) dan item terkait di Part List.`;
        sections.push({
          id: 'asm-acc-kv',
          kind: 'KEY_VALUE',
          title: 'Nilai Komponen Aksesoris Assembly',
          facts: [
            { label: 'Markers (nm)', value: `${comps?.markerQty ?? 0} pcs`, accent: 'blue' },
            { label: 'Clips (nx)', value: `${comps?.clipQty ?? 0} pcs`, accent: 'emerald' },
            { label: 'Clamps (ny)', value: `${comps?.clampQty ?? 0} pcs`, accent: 'violet' },
            { label: 'Nameplates (nn)', value: `${comps?.namePlateQty ?? 0} pcs`, accent: 'amber' },
          ],
        });
        if (matchedParts.length > 0) {
          sections.push({
            id: 'asm-acc-pl',
            kind: 'PART_LIST',
            title: `Data Part List — Item Terkait (${keyword})`,
            rows: matchedParts.map((item) => ({ item, note: `Aksesoris ${keyword}` })),
          });
        }
      } else if (isFixedSub) {
        explanation = `Substep "${subName}" adalah waktu tetap standar (fixed operation) yang dihitung 1× per unit harness pada proses Assembly.`;
        sections.push({
          id: 'asm-fixed-kv',
          kind: 'KEY_VALUE',
          title: 'Parameter Operasi Tetap Assembly',
          facts: [
            { label: 'Basis Perhitungan', value: subBasis || '1× per unit harness', accent: 'blue' },
            { label: 'Qty', value: `${subStep?.qty.toFixed(2) ?? '1.00'}`, accent: 'emerald' },
            { label: 'Rate Standar', value: `${subStep?.rate.toFixed(2) ?? '0.00'} dtk`, accent: 'slate' },
          ],
        });
      } else {
        // Setting Wire / Removing Harness / Whole Process #17
        explanation = subStep
          ? `Substep "${subName}" pada proses Assembly dihitung dari data COT (${cotSummary.rows.length} baris, total ${cotSummary.totalLengthMm.toFixed(0)} mm, ${cotSummary.totalPieces} pcs) dan struktur harness (${ppcs.length} CCT).`
          : `Ringkasan seluruh data sumber proses Assembly: COT V2 (${cotSummary.rows.length} baris), VO Supply A (${voSummary.a.rows.length} baris), Wire Panjang >2500mm (${longWirePpcs.length} baris PPCS), Spot Tape (${spotRes.spotCount} titik), dan Aksesoris Assembly.`;

        if (cotSummary.rows.length > 0) {
          sections.push({
            id: 'asm-all-cot',
            kind: 'COT',
            title: 'Data Sheet COT (Non-VO) — Taping & Pemasangan COT',
            rows: cotSummary.rows,
            highlightMode: 'all',
            branchStats: cotSummary.branchStats,
          });
        }
        if (voSummary.a.rows.length > 0) {
          sections.push({
            id: 'asm-all-vo',
            kind: 'VO',
            title: 'Data Sheet COT — Vinyl Tube (VO) Supply: A',
            rows: voSummary.a.rows,
          });
        }
        if (longWirePpcs.length > 0) {
          sections.push({
            id: 'asm-all-long',
            kind: 'PPCS',
            title: 'Data PPCS — Wire Panjang (CL > 2500 mm)',
            rows: longWirePpcs.map((a) => ({
              row: a.row,
              wireSizeNum: a.sz,
              note: `CL ${a.row.cl} mm`,
              highlightCols: ['cl'],
            })),
            noteHeader: 'Cut Length',
          });
        }
        sections.push({
          id: 'asm-all-spot',
          kind: 'SPOT_TAPE',
          title: 'Sumber Spot Tape (Part List)',
          matchedItems: spotRes.matchedItems,
          excludedItems: spotRes.excludedTapeItems,
          totalMeters: spotRes.totalMeters,
          autoSpotCount: spotRes.spotCount,
          manualSpotOverride:
            comps?.spotTapeQty && comps.spotTapeQty > 0 ? comps.spotTapeQty : undefined,
        });
      }
      break;
    }

    // -----------------------------------------------------------------
    // #19 VISUAL, #20 CHECKER, #21 FINISHING
    // -----------------------------------------------------------------
    case 19:
    case 20:
    case 21: {
      const connParts = pl.filter(isConnectorPart);
      const masterCct = params.masterCct || 0;
      const ppcsCount = ppcs.filter((r) => r.assyNo !== '').length;
      const effectiveCct = masterCct > 0 ? masterCct : ppcsCount;

      explanation = `Proses #${processId} (${processName}) dihitung berdasarkan jumlah sirkuit (Master CCT = ${masterCct || '-'}, PPCS = ${ppcsCount} CCT → efektif ${effectiveCct} CCT)${
        processId === 20 ? ` dan jumlah Connector (${connParts.length} item Part List)` : ''
      }.`;

      sections.push({
        id: `fin-${processId}-kv`,
        kind: 'KEY_VALUE',
        title: `Parameter Perhitungan ${processName}`,
        facts: [
          { label: 'Master CCT (Input)', value: `${masterCct} CCT`, accent: 'blue' },
          { label: 'Jumlah Baris PPCS', value: `${ppcsCount} CCT`, accent: 'emerald' },
          { label: 'Connector (Part List)', value: `${connParts.reduce((s, p) => s + p.qty, 0)} pcs (${connParts.length} jenis)`, accent: 'violet' },
          { label: 'Total Item Part List', value: `${pl.length} baris`, accent: 'slate' },
        ],
      });
      if (connParts.length > 0 && (processId === 20 || processId === 19)) {
        sections.push({
          id: `fin-${processId}-conn`,
          kind: 'PART_LIST',
          title: 'Data Part List — Connector',
          rows: connParts.map((item) => ({ item, note: 'Connector' })),
        });
      }
      if (ppcs.length > 0) {
        sections.push({
          id: `fin-${processId}-ppcs`,
          kind: 'PPCS',
          title: 'Data PPCS — Daftar Sirkuit Harness',
          rows: allocs.map((a) => ({
            row: a.row,
            wireSizeNum: a.sz,
            note: `${a.row.kind} ${a.row.sizeRaw} ${a.row.colour} • CL ${a.row.cl} mm`,
          })),
          noteHeader: 'Spesifikasi Sirkuit',
        });
      }
      break;
    }

    // -----------------------------------------------------------------
    // INACTIVE PROCESSES (#1, #8, #15, #18)
    // -----------------------------------------------------------------
    default: {
      explanation = `Proses #${processId} (${processName}) tidak aktif pada standar perhitungan UMH saat ini (0 detik).`;
      sections.push({
        id: `inactive-${processId}`,
        kind: 'KEY_VALUE',
        title: 'Status Proses',
        facts: [
          { label: 'Status', value: 'Tidak Aktif (0.00 dtk)', accent: 'slate' },
        ],
      });
      break;
    }
  }

  return {
    processId,
    processName,
    subStep,
    variant,
    effectiveLot,
    explanation,
    badges: buildBadges(sections),
    sections,
  };
}
