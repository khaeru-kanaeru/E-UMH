import { AssemblyCotItem, PartListItem } from '../types/umh';

export type VoTubeType = 'VOB' | 'VOX';
export type VoSupplyTarget = 'PP' | 'H' | 'A';

export type VoDiaCode =
  | 'D4*5'
  | 'D5*6'
  | 'D6*7'
  | 'D7*8'
  | 'D8*9'
  | 'D9*10'
  | 'D10*11'
  | 'D11*12'
  | 'D12*13'
  | 'D13*14+';

export interface VoDiaRowDef {
  dia: VoDiaCode;
  idMm: number;
  /** Waktu dasar pemasangan VOX non-slit (dtk/pcs) per 8 jenjang panjang */
  voxSecByLen: [number, number, number, number, number, number, number, number];
  /** Pengali kesulitan VOB terhadap VOX (VOB lebih sulit daripada VOX) */
  vobMultiplier: number;
}

/**
 * Jenjang panjang VO (mm): terpendek 80mm hingga 4500mm++
 * Kolom 0..7 = batas atas panjang (mm), Kolom 8 = Faktor VOB (×)
 */
export const VO_LENGTH_THRESHOLDS_MM = [150, 300, 600, 1000, 2000, 3500, 4500] as const;

export const STD_VO_COL_LABELS: string[] = [
  '≤150',
  '151~300',
  '301~600',
  '601~1000',
  '1001~2000',
  '2001~3500',
  '3501~4500',
  '>4500',
  'Faktor VOB (×)',
];

/**
 * Matriks berjenjang Pemasangan VO (Vinyl Tube — VOB / VOX non-slit):
 * - Kecil pendek = mudah; Besar pendek = sangat mudah (lubang lebar cepat dimasukkan).
 * - Kecil panjang = sangat susah (gesekan & tekukan insert non-slit pada diameter sempit).
 * - Besar panjang = tetap susah (lama karena panjang & bobot bundle), namun lebih ringan
 *   daripada diameter kecil pada panjang ekstrem.
 * - VOB lebih sulit daripada VOX (dikali Faktor VOB 1.20×–1.30×).
 */
export const MASTER_VO_LIST: VoDiaRowDef[] = [
  { dia: 'D4*5',    idMm: 4,  voxSecByLen: [4.5, 8.0, 15.0, 26.0, 48.0, 84.0, 126.0, 162.0], vobMultiplier: 1.30 },
  { dia: 'D5*6',    idMm: 5,  voxSecByLen: [4.3, 7.5, 13.8, 23.5, 43.0, 75.0, 112.0, 145.0], vobMultiplier: 1.28 },
  { dia: 'D6*7',    idMm: 6,  voxSecByLen: [4.0, 7.0, 12.6, 21.5, 39.0, 68.0, 102.0, 132.0], vobMultiplier: 1.25 },
  { dia: 'D7*8',    idMm: 7,  voxSecByLen: [3.8, 6.5, 11.6, 19.8, 36.0, 62.0,  93.0, 120.0], vobMultiplier: 1.25 },
  { dia: 'D8*9',    idMm: 8,  voxSecByLen: [3.6, 6.1, 10.8, 18.5, 33.5, 58.0,  87.0, 112.0], vobMultiplier: 1.25 },
  { dia: 'D9*10',   idMm: 9,  voxSecByLen: [3.5, 5.8, 10.2, 17.5, 31.8, 55.0,  82.0, 106.0], vobMultiplier: 1.22 },
  { dia: 'D10*11',  idMm: 10, voxSecByLen: [3.3, 5.5,  9.8, 16.8, 30.8, 53.5,  80.0, 104.0], vobMultiplier: 1.22 },
  { dia: 'D11*12',  idMm: 11, voxSecByLen: [3.2, 5.3,  9.6, 16.5, 30.5, 53.0,  79.5, 103.5], vobMultiplier: 1.20 },
  { dia: 'D12*13',  idMm: 12, voxSecByLen: [3.1, 5.2,  9.8, 17.0, 31.5, 55.0,  82.5, 107.0], vobMultiplier: 1.20 },
  { dia: 'D13*14+', idMm: 13, voxSecByLen: [3.0, 5.1, 10.2, 17.8, 33.0, 58.0,  87.0, 113.0], vobMultiplier: 1.20 },
];

export const STD_VO_ROW_LABELS: VoDiaCode[] = MASTER_VO_LIST.map((r) => r.dia);

export const DEFAULT_VO_MATRIX: number[][] = MASTER_VO_LIST.map((r) => [
  ...r.voxSecByLen,
  r.vobMultiplier,
]);

export function upgradeVoMatrix(saved?: number[][]): number[][] {
  if (!Array.isArray(saved) || saved.length !== MASTER_VO_LIST.length) {
    return structuredClone(DEFAULT_VO_MATRIX);
  }
  return MASTER_VO_LIST.map((def, rIdx) => {
    const row = Array.isArray(saved[rIdx]) ? saved[rIdx] : undefined;
    const defaultRow = DEFAULT_VO_MATRIX[rIdx];
    return defaultRow.map((fallback, cIdx) => {
      const v = Number(row?.[cIdx]);
      if (cIdx === defaultRow.length - 1) {
        return Number.isFinite(v) && v >= 1 ? v : fallback;
      }
      return Number.isFinite(v) && v >= 0 ? v : fallback;
    });
  });
}

function normalizeText(s?: string): string {
  return String(s ?? '').trim().toUpperCase();
}

const VOB_REGEX = /(?:^|[^A-Z0-9])VO[\s_-]*B(?=$|[^A-Z0-9]|[0-9])/i;
const VOX_REGEX = /(?:^|[^A-Z0-9])VO[\s_-]*X(?=$|[^A-Z0-9]|[0-9])/i;
const VINYL_TUBE_REGEX = /\bVINYL\s*TUBE\b/i;

/**
 * Deteksi apakah sebuah baris pada sheet COT adalah VO (Vinyl Tube: VOB / VO-B / VOX / VOX-Gy).
 * Tidak mencocokkan COT / H-COT.
 */
export function isVoTubeText(text?: string): boolean {
  const norm = normalizeText(text);
  if (!norm) return false;
  if (VOB_REGEX.test(norm) || VOX_REGEX.test(norm) || VINYL_TUBE_REGEX.test(norm)) {
    return true;
  }
  // Tangkap pola seperti VOX-Gy, VOXGY, VOB-B, VOBGY
  if (/(?:^|[^A-Z0-9])(?:VOB|VOX)[A-Z0-9_-]*/i.test(norm)) {
    return true;
  }
  return false;
}

export function isVoTubeItem(item: AssemblyCotItem, partList?: PartListItem[]): boolean {
  if (isVoTubeText(item.tubeName) || isVoTubeText(item.partName) || isVoTubeText(item.tubeNo)) {
    return true;
  }
  if (partList && partList.length > 0 && item.tubeName) {
    const tn = normalizeText(item.tubeName);
    const matched = partList.find(
      (p) => normalizeText(p.partNumber) === tn || normalizeText(p.partName) === tn
    );
    if (matched && (isVoTubeText(matched.partNumber) || isVoTubeText(matched.partName))) {
      return true;
    }
  }
  return false;
}

/**
 * Klasifikasi jenis VO: VOB / VO-B lebih sulit daripada VOX / VOX-Gy.
 */
export function classifyVoType(
  tubeName?: string,
  partName?: string,
  tubeNo?: string
): VoTubeType {
  const combined = `${normalizeText(tubeName)} ${normalizeText(partName)} ${normalizeText(tubeNo)}`;
  if (
    VOB_REGEX.test(combined) ||
    /(?:^|[^A-Z0-9])VOB(?=[A-Z0-9_-]|$)/i.test(combined)
  ) {
    return 'VOB';
  }
  return 'VOX';
}

/**
 * Ekstrak diameter VO (D4*5, D5*6, ..., D12*13, dst) dan petakan ke indeks baris matriks (0..9).
 */
export function resolveVoDiaIndex(
  tubeName?: string,
  partName?: string,
  diaCode?: string
): { rowIdx: number; diaLabel: VoDiaCode; parsedIdMm: number } {
  const candidates = [tubeName, partName, diaCode];
  let parsedIdMm: number | null = null;

  for (const cand of candidates) {
    const text = normalizeText(cand);
    if (!text) continue;

    // Pola 1: D4*5, D10*11, 4*5, 6x7, D8×9, 12/13
    const pairMatch = text.match(/D?(\d{1,2}(?:\.\d+)?)\s*[*xX×/]\s*(\d{1,2}(?:\.\d+)?)/);
    if (pairMatch) {
      const idVal = Number(pairMatch[1]);
      if (Number.isFinite(idVal) && idVal > 0) {
        parsedIdMm = idVal;
        break;
      }
    }

    // Pola 2: D4, D10, D12
    const singleDiaMatch = text.match(/(?:^|[^A-Z0-9])D(\d{1,2})(?=$|[^0-9])/);
    if (singleDiaMatch) {
      const idVal = Number(singleDiaMatch[1]);
      if (Number.isFinite(idVal) && idVal > 0) {
        parsedIdMm = idVal;
        break;
      }
    }
  }

  // Fallback default: D7*8 (indeks 3)
  const effectiveId = parsedIdMm ?? 7;
  let rowIdx = 3;
  if (effectiveId <= 4.5) rowIdx = 0; // D4*5
  else if (effectiveId <= 5.5) rowIdx = 1; // D5*6
  else if (effectiveId <= 6.5) rowIdx = 2; // D6*7
  else if (effectiveId <= 7.5) rowIdx = 3; // D7*8
  else if (effectiveId <= 8.5) rowIdx = 4; // D8*9
  else if (effectiveId <= 9.5) rowIdx = 5; // D9*10
  else if (effectiveId <= 10.5) rowIdx = 6; // D10*11
  else if (effectiveId <= 11.5) rowIdx = 7; // D11*12
  else if (effectiveId <= 12.5) rowIdx = 8; // D12*13
  else rowIdx = 9; // D13*14+

  return {
    rowIdx,
    diaLabel: MASTER_VO_LIST[rowIdx].dia,
    parsedIdMm: effectiveId,
  };
}

export function resolveVoLengthColIndex(lengthMm: number): {
  colIdx: number;
  lenTierLabel: string;
} {
  const len = Math.max(0, Number(lengthMm) || 0);
  for (let i = 0; i < VO_LENGTH_THRESHOLDS_MM.length; i++) {
    if (len <= VO_LENGTH_THRESHOLDS_MM[i]) {
      return { colIdx: i, lenTierLabel: STD_VO_COL_LABELS[i] };
    }
  }
  return { colIdx: VO_LENGTH_THRESHOLDS_MM.length, lenTierLabel: STD_VO_COL_LABELS[7] };
}

/**
 * Routing kolom Supply pada sheet COT:
 * - PP -> Manual-Accesary (#5)
 * - H  -> Housing (#16)
 * - A  -> Assembly (#17)
 */
export function resolveVoSupplyTarget(supply?: string, proses?: string): VoSupplyTarget {
  const rawSupply = normalizeText(supply);
  const rawProses = normalizeText(proses);

  const checkToken = (val: string): VoSupplyTarget | null => {
    if (!val) return null;
    if (
      val === 'PP' ||
      val.startsWith('PP ') ||
      val.startsWith('PP-') ||
      val.startsWith('PP/') ||
      val.includes('PRE-PROCESS') ||
      val.includes('PREPROCESS') ||
      val.includes('MANUAL') ||
      val === 'MA'
    ) {
      return 'PP';
    }
    if (
      val === 'H' ||
      val.startsWith('H ') ||
      val.startsWith('H-') ||
      val.startsWith('H/') ||
      val.includes('HOUSING') ||
      val === 'HS' ||
      val === 'HSG'
    ) {
      return 'H';
    }
    if (
      val === 'A' ||
      val.startsWith('A ') ||
      val.startsWith('A-') ||
      val.startsWith('A/') ||
      val.includes('ASSY') ||
      val.includes('ASSEMBL') ||
      val === 'ASM'
    ) {
      return 'A';
    }
    return null;
  };

  return checkToken(rawSupply) ?? checkToken(rawProses) ?? 'A';
}

export interface VoRowCalcResult {
  row: AssemblyCotItem;
  voType: VoTubeType;
  supplyTarget: VoSupplyTarget;
  diaLabel: VoDiaCode;
  lenTierLabel: string;
  lengthMm: number;
  qty: number;
  voxBaseUnitSec: number;
  vobMultiplier: number;
  unitSec: number;
  totalSec: number;
}

export interface VoBucketSummary {
  target: VoSupplyTarget;
  rows: VoRowCalcResult[];
  totalPieces: number;
  vobPieces: number;
  voxPieces: number;
  totalLengthMm: number;
  totalSec: number;
  avgRateSec: number;
}

export interface VoCalculationSummary {
  hasVoRows: boolean;
  rows: VoRowCalcResult[];
  totalPieces: number;
  vobPieces: number;
  voxPieces: number;
  totalLengthMm: number;
  totalSec: number;
  pp: VoBucketSummary;
  h: VoBucketSummary;
  a: VoBucketSummary;
}

export function calculateVoRow(
  item: AssemblyCotItem,
  partList?: PartListItem[],
  voMatrix?: number[][]
): VoRowCalcResult {
  const mat = upgradeVoMatrix(voMatrix);

  let matchedPl: PartListItem | undefined;
  if (partList && partList.length > 0 && item.tubeName) {
    const tn = normalizeText(item.tubeName);
    matchedPl = partList.find(
      (p) => normalizeText(p.partNumber) === tn || normalizeText(p.partName) === tn
    );
  }

  const voType = classifyVoType(
    item.tubeName || matchedPl?.partNumber,
    item.partName || matchedPl?.partName,
    item.tubeNo
  );
  const { rowIdx, diaLabel } = resolveVoDiaIndex(
    item.tubeName || matchedPl?.partNumber,
    item.partName || matchedPl?.partName,
    item.diaCode
  );
  const lengthMm = Math.max(0, Number(item.tl) || 0);
  const qty = item.qty !== undefined && Number(item.qty) > 0 ? Number(item.qty) : 1;
  const { colIdx, lenTierLabel } = resolveVoLengthColIndex(lengthMm);
  const supplyTarget = resolveVoSupplyTarget(item.supply, item.proses);

  const rowValues = mat[rowIdx] ?? DEFAULT_VO_MATRIX[rowIdx];
  const voxBaseUnitSec = Number(rowValues[colIdx]) || 0;
  const vobMultiplier = Number(rowValues[8]) || 1.25;
  const unitSec = voType === 'VOB' ? voxBaseUnitSec * vobMultiplier : voxBaseUnitSec;
  const totalSec = unitSec * qty;

  return {
    row: item,
    voType,
    supplyTarget,
    diaLabel,
    lenTierLabel,
    lengthMm,
    qty,
    voxBaseUnitSec,
    vobMultiplier,
    unitSec,
    totalSec,
  };
}

function buildBucket(target: VoSupplyTarget, rows: VoRowCalcResult[]): VoBucketSummary {
  let totalPieces = 0;
  let vobPieces = 0;
  let voxPieces = 0;
  let totalLengthMm = 0;
  let totalSec = 0;

  for (const r of rows) {
    totalPieces += r.qty;
    if (r.voType === 'VOB') vobPieces += r.qty;
    else voxPieces += r.qty;
    totalLengthMm += r.lengthMm * r.qty;
    totalSec += r.totalSec;
  }

  return {
    target,
    rows,
    totalPieces,
    vobPieces,
    voxPieces,
    totalLengthMm,
    totalSec,
    avgRateSec: totalPieces > 0 ? totalSec / totalPieces : 0,
  };
}

export function calculateVoSummary(
  assemblyCotList: AssemblyCotItem[],
  partList?: PartListItem[],
  voMatrix?: number[][]
): VoCalculationSummary {
  const voItems = assemblyCotList.filter((item) => isVoTubeItem(item, partList));
  const rows = voItems.map((item) => calculateVoRow(item, partList, voMatrix));

  const ppRows = rows.filter((r) => r.supplyTarget === 'PP');
  const hRows = rows.filter((r) => r.supplyTarget === 'H');
  const aRows = rows.filter((r) => r.supplyTarget === 'A');

  const pp = buildBucket('PP', ppRows);
  const h = buildBucket('H', hRows);
  const a = buildBucket('A', aRows);

  return {
    hasVoRows: rows.length > 0,
    rows,
    totalPieces: pp.totalPieces + h.totalPieces + a.totalPieces,
    vobPieces: pp.vobPieces + h.vobPieces + a.vobPieces,
    voxPieces: pp.voxPieces + h.voxPieces + a.voxPieces,
    totalLengthMm: pp.totalLengthMm + h.totalLengthMm + a.totalLengthMm,
    totalSec: pp.totalSec + h.totalSec + a.totalSec,
    pp,
    h,
    a,
  };
}
