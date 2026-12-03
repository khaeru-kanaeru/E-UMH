import { DEFAULT_COT_MATRIX, DEFAULT_DIFFICULTY_MATRIX } from './cotMasterV2';
import { DEFAULT_VO_MATRIX } from './voMaster';
import {
  AutoCutItem,
  FeederItem,
  ProcessId,
  StdDatabase,
} from '../types/umh';

export const CONDITIONAL_AC_TERMS = new Set(['1500-0110', '8100-0461']);
export const SYS_DEFAULT_LOT_PARAM_ID = 'sys_default_lot';
export const DEFAULT_LOT_POLICY_VALUE = 15;

export function getDefaultLotFromStdDb(stdDb?: StdDatabase | null): number {
  const found = stdDb?.params?.find((p) => p.id === SYS_DEFAULT_LOT_PARAM_ID);
  const val = found ? Number(found.val) : NaN;
  return Number.isFinite(val) && val >= 1 ? Math.max(1, Math.round(val)) : DEFAULT_LOT_POLICY_VALUE;
}

export const PROCESS_DIFF_MAP: Record<string, number> = {
  'Assembly': 1.45,
  'Housing': 1.35,
  'Joint': 1.35,
  'Manual-Crimping': 1.30,
  'Manual-Accesary': 1.25,
  'Open Jacket&Shield,Twist the shield': 1.25,
  'Solder、SolderCelup': 1.25,
  'Pre-joint': 1.20,
  'Twist': 1.20,
  'Manual-（Air）cutting': 1.20,
  'Heating': 1.15,
  'Buzzer(shielded)': 1.15,
  'Semi-autocutting': 1.10,
  'Autocutting': 1.05,
  'Visual': 1.05,
  'Checker': 1.00,
  'finishing': 1.00,
};

export const PROCESS_META: {
  id: ProcessId;
  name: string;
  jp: string;
  weight: number;
  sheetName: string;
}[] = [
  { id: 1, name: 'Wire printing', jp: '電線印字', weight: 1.0, sheetName: '01_Wire_printing' },
  { id: 2, name: 'Autocutting', jp: '電線自動切断及び端子自動圧着', weight: 1.05, sheetName: '02_Autocutting' },
  { id: 3, name: 'Semi-autocutting', jp: '電線自動切断', weight: 1.10, sheetName: '03_Semi-autocutting' },
  { id: 4, name: 'Manual-（Air）cutting', jp: '電線手動切断', weight: 1.20, sheetName: '04_Manual_cutting' },
  { id: 5, name: 'Manual-Accesary', jp: 'ワイヤーシール・収縮チューブ・スリーブ等の手動挿入', weight: 1.25, sheetName: '05_Manual_Accesary' },
  { id: 6, name: 'Manual-Crimping', jp: '半自動端子圧着', weight: 1.30, sheetName: '06_Manual_Crimping' },
  { id: 7, name: 'Twist', jp: 'ツイスト', weight: 1.20, sheetName: '07_Twist' },
  { id: 8, name: 'Middle stripping', jp: '中間皮むき', weight: 1.0, sheetName: '08_Middle_stripping' },
  { id: 9, name: 'Pre-joint', jp: 'ジョイント前加工', weight: 1.20, sheetName: '09_Pre-joint' },
  { id: 10, name: 'Joint', jp: 'ジョイント', weight: 1.35, sheetName: '10_Joint' },
  { id: 11, name: 'Solder、SolderCelup', jp: 'ハンダ、ハンダどぶ漬け', weight: 1.25, sheetName: '11_Solder_Celup' },
  { id: 12, name: 'Buzzer(shielded)', jp: 'ブザー', weight: 1.15, sheetName: '12_Buzzer_shielded' },
  { id: 13, name: 'Open Jacket&Shield,Twist the shield', jp: 'シールド線皮むき', weight: 1.25, sheetName: '13_Open_Jacket_Shield' },
  { id: 14, name: 'Heating', jp: 'チューブ収縮', weight: 1.15, sheetName: '14_Heating' },
  { id: 15, name: 'Middle inspection', jp: '中間検査', weight: 1.0, sheetName: '15_Middle_inspection' },
  { id: 16, name: 'Housing', jp: 'ハウジング', weight: 1.35, sheetName: '16_Housing' },
  { id: 17, name: 'Assembly', jp: 'アッセンブリ', weight: 1.45, sheetName: '17_Assembly' },
  { id: 18, name: 'Braiding', jp: 'ウーブンブレード', weight: 1.0, sheetName: '18_Braiding' },
  { id: 19, name: 'Visual', jp: 'ビジュアル検査', weight: 1.05, sheetName: '19_Visual' },
  { id: 20, name: 'Checker', jp: '導通検査', weight: 1.00, sheetName: '20_Checker' },
  { id: 21, name: 'finishing', jp: '後処理', weight: 1.00, sheetName: '21_finishing' },
];

export const DEFAULT_AUTO_CUT_LIST: AutoCutItem[] = [
  { id: 'acl_1', customer: 'CAT', terminal: '1062-16-0122', process: 'auto cut' },
  { id: 'acl_2', customer: 'CAT', terminal: '776491-1', process: 'auto cut' },
  { id: 'acl_3', customer: 'CAT', terminal: '638112-1', process: 'auto cut' },
  { id: 'acl_4', customer: 'All', terminal: '225012-0', process: 'auto cut' },
  { id: 'acl_5', customer: 'All', terminal: '8240-4242', process: 'auto cut' },
  { id: 'acl_6', customer: 'All', terminal: '8240-4422', process: 'auto cut' },
  { id: 'acl_7', customer: 'All', terminal: '16174311-2', process: 'auto cut' },
  { id: 'acl_8', customer: 'All', terminal: '7116-2991-02', process: 'auto cut' },
  { id: 'acl_9', customer: 'All', terminal: '173716-1', process: 'auto cut' },
  { id: 'acl_10', customer: 'All', terminal: '7114-1301', process: 'auto cut' },
  { id: 'acl_11', customer: 'All', terminal: '7116-1301', process: 'auto cut' },
  { id: 'acl_12', customer: 'All', terminal: '32124734070', process: 'auto cut' },
  { id: 'acl_13', customer: 'All', terminal: '175265-1', process: 'auto cut' },
  { id: 'acl_14', customer: 'All', terminal: '5-968221-1', process: 'auto cut' },
  { id: 'acl_15', customer: 'All', terminal: '39-000281', process: 'auto cut' },
  { id: 'acl_16', customer: 'All', terminal: '39-000296', process: 'auto cut' },
  { id: 'acl_17', customer: 'All', terminal: '316836-1', process: 'auto cut' },
  { id: 'acl_18', customer: 'All', terminal: '7114-1470', process: 'auto cut' },
  { id: 'acl_19', customer: 'All', terminal: '1123343-1', process: 'auto cut' },
  { id: 'acl_20', customer: 'All', terminal: '1123343-2', process: 'auto cut' },
  { id: 'acl_21', customer: 'All', terminal: '965906-5', process: 'auto cut' },
  { id: 'acl_22', customer: 'All', terminal: '1670144-1', process: 'auto cut' },
  { id: 'acl_23', customer: 'All', terminal: '8100-3082', process: 'auto cut' },
  { id: 'acl_24', customer: 'All', terminal: '7116-1467-02', process: 'auto cut' },
  { id: 'acl_25', customer: 'All', terminal: '8100-1466', process: 'auto cut' },
  { id: 'acl_26', customer: 'All', terminal: '1500-0110', process: 'auto cut' },
  { id: 'acl_27', customer: 'All', terminal: '8100-0461', process: 'auto cut' },
  { id: 'acl_28', customer: 'All', terminal: 'MT095-63280', process: 'auto cut' },
  { id: 'acl_29', customer: 'All', terminal: 'MT091-63280', process: 'auto cut' },
  { id: 'acl_30', customer: 'All', terminal: '7116-1305', process: 'auto cut' },
  { id: 'acl_31', customer: 'All', terminal: '7114-1305', process: 'auto cut' },
  { id: 'acl_32', customer: 'All', terminal: '7116-1473', process: 'auto cut' },
  { id: 'acl_33', customer: 'All', terminal: '1500-0207', process: 'auto cut' },
  { id: 'acl_34', customer: 'All', terminal: '8100-4422', process: 'auto cut' },
  { id: 'acl_35', customer: 'All', terminal: '16174311-1', process: 'auto cut' },
  { id: 'acl_36', customer: 'All', terminal: '7114-1471', process: 'auto cut' },
  { id: 'acl_37', customer: 'All', terminal: '7114-1471-08', process: 'auto cut' },
  { id: 'acl_38', customer: 'All', terminal: 'MT095-63080', process: 'auto cut' },
  { id: 'acl_39', customer: 'All', terminal: 'MT091-63080', process: 'auto cut' },
  { id: 'acl_40', customer: 'All', terminal: '5-968220-1', process: 'auto cut' },
  { id: 'acl_41', customer: 'All', terminal: '7116-1471', process: 'auto cut' },
  { id: 'acl_42', customer: 'All', terminal: '7116-1471-08', process: 'auto cut' },
  { id: 'acl_43', customer: 'All', terminal: '8100-2566', process: 'auto cut' },
  { id: 'acl_44', customer: 'All', terminal: '8100-2567', process: 'auto cut' },
  { id: 'acl_45', customer: 'All', terminal: '8100-1467', process: 'auto cut' },
  { id: 'acl_46', customer: 'All', terminal: '8100-3083', process: 'auto cut' },
  { id: 'acl_47', customer: 'All', terminal: '170032-2', process: 'auto cut' },
  { id: 'acl_48', customer: 'All', terminal: '225502-0', process: 'auto cut' },
  { id: 'acl_49', customer: 'All', terminal: '900324-4', process: 'auto cut' },
  { id: 'acl_50', customer: 'All', terminal: '171662-1', process: 'auto cut' },
  { id: 'acl_51', customer: 'All', terminal: '173631-6', process: 'auto cut' },
  { id: 'acl_52', customer: 'All', terminal: '1241608-1', process: 'auto cut' },
  { id: 'acl_53', customer: 'All', terminal: '173645-1', process: 'auto cut' },
  { id: 'acl_54', customer: 'All', terminal: '175269-1', process: 'auto cut' },
  { id: 'acl_55', customer: 'All', terminal: '1452503-1', process: 'auto cut' },
];

export const DEFAULT_FEEDER_LIST: FeederItem[] = [
  { id: 'fl_1', seal: '1-900325-9', process: 'auto feeder' },
  { id: 'fl_2', seal: '2822352-1', process: 'auto feeder' },
  { id: 'fl_3', seal: '2822354-1', process: 'auto feeder' },
  { id: 'fl_4', seal: '7157-3790-90', process: 'auto feeder' },
  { id: 'fl_5', seal: '7157-3791-60', process: 'auto feeder' },
  { id: 'fl_6', seal: '7157-3976-60', process: 'auto feeder' },
  { id: 'fl_7', seal: '7157-3977-50', process: 'auto feeder' },
  { id: 'fl_8', seal: '7157-7811-80', process: 'auto feeder' },
  { id: 'fl_9', seal: '7157-7812', process: 'auto feeder' },
  { id: 'fl_10', seal: '7157-7899-90', process: 'auto feeder' },
  { id: 'fl_11', seal: '7160-8234', process: 'auto feeder' },
  { id: 'fl_12', seal: '7165-0076', process: 'auto feeder' },
  { id: 'fl_13', seal: '7165-0118', process: 'auto feeder' },
  { id: 'fl_14', seal: '7165-0547', process: 'auto feeder' },
  { id: 'fl_15', seal: '7165-0548', process: 'auto feeder' },
  { id: 'fl_16', seal: '900324-4', process: 'auto feeder' },
  { id: 'fl_17', seal: '967067-1', process: 'auto feeder' },
  { id: 'fl_18', seal: 'RS220-01600', process: 'auto feeder' },
  { id: 'fl_19', seal: 'RS220-02600', process: 'auto feeder' },
];

export const DEFAULT_STD_DATABASE: StdDatabase = {
  acMatrix: [
    [45, 45, 63, 81, 99, 117, 225],
    [54, 90, 126, 162, 198, 234, 450],
    [81, 135, 189, 243, 297, 351, 675],
    [108, 180, 252, 324, 396, 468, 900],
    [135, 225, 315, 405, 495, 585, 1125],
    [162, 270, 378, 486, 594, 702, 1350],
  ],
  saMatrix: [
    [21.5, 26.875, 32.25, 37.625, 43, 48.375, 80.625],
    [43, 53.75, 64.5, 75.25, 86, 96.75, 161.25],
    [86, 107.5, 129, 150.5, 172, 193.5, 322.5],
    [129, 161.25, 193.5, 225.75, 258, 290.25, 483.75],
    [172, 215, 258, 301, 344, 387, 645],
    [215, 268.75, 322.5, 376.25, 430, 483.75, 806.25],
    [258, 322.5, 387, 451.5, 516, 580.5, 967.5],
  ],
  mcMatrix: [
    [9, 12, 39, 78],
    [15, 20, 65, 130],
    [30, 40, 130, 260],
    [60, 80, 260, 520],
    [90, 120, 390, 780],
    [120, 160, 520, 1040],
    [150, 200, 650, 1300],
    [180, 240, 780, 1560],
  ],
  cotMatrix: structuredClone(DEFAULT_COT_MATRIX),
  voMatrix: structuredClone(DEFAULT_VO_MATRIX),
  difficultyMatrix: structuredClone(DEFAULT_DIFFICULTY_MATRIX),
  params: [
    {
      id: SYS_DEFAULT_LOT_PARAM_ID,
      sheet: 'Kebijakan Umum',
      stage: 'Kebijakan LOT',
      name: 'LOT Default Produksi (pcs/lot)',
      basis: 'pcs/lot',
      val: DEFAULT_LOT_POLICY_VALUE,
    },
    { id: 'ac_rep_app', sheet: 'Autocutting', stage: 'Dandori', name: 'Replace applicator & terminals', basis: 'sec/lot', val: 210 },
    { id: 'ac_trial', sheet: 'Autocutting', stage: 'Dandori', name: 'Check a trial shot', basis: 'sec/lot', val: 30 },
    { id: 'ac_rep_feeder', sheet: 'Autocutting', stage: 'Dandori', name: 'Replace seal feeder & rubber seals', basis: 'sec/lot', val: 280 },
    { id: 'ac_rep_wire', sheet: 'Autocutting', stage: 'Dandori', name: 'Replace the wire', basis: 'sec/lot', val: 60 },
    { id: 'ac_scan', sheet: 'Autocutting', stage: 'Before', name: 'Scan the barcodes', basis: 'sec/lot', val: 40 },
    { id: 'ac_param', sheet: 'Autocutting', stage: 'Before', name: 'Set the parameters', basis: 'sec/lot', val: 25 },
    { id: 'ac_after_15', sheet: 'Autocutting', stage: 'After', name: 'Process after (<= 1.5m)', basis: 'sec/lot', val: 30 },
    { id: 'ac_after_30', sheet: 'Autocutting', stage: 'After', name: 'Process after (<= 3.0m)', basis: 'sec/lot', val: 35 },
    { id: 'ac_after_45', sheet: 'Autocutting', stage: 'After', name: 'Process after (> 3.0m)', basis: 'sec/lot', val: 40 },
    { id: 'sa_wire_set', sheet: 'Semi-autocutting', stage: 'Dandori', name: 'Wire setting', basis: 'sec/lot', val: 21 },
    { id: 'sa_scan', sheet: 'Semi-autocutting', stage: 'Before', name: 'Scan the barcodes', basis: 'sec/lot', val: 13 },
    { id: 'sa_msg', sheet: 'Semi-autocutting', stage: 'Before', name: 'Add message to WOS', basis: 'sec/lot', val: 7 },
    { id: 'sa_param', sheet: 'Semi-autocutting', stage: 'Before', name: 'Set parameters (average)', basis: 'sec/lot', val: 15.25 },
    { id: 'sa_meas_15', sheet: 'Semi-autocutting', stage: 'Measure', name: 'Measuring length <= 1.5m', basis: 'sec/lot', val: 10.5 },
    { id: 'sa_meas_30', sheet: 'Semi-autocutting', stage: 'Measure', name: 'Measuring length <= 3.0m', basis: 'sec/lot', val: 15 },
    { id: 'sa_meas_45', sheet: 'Semi-autocutting', stage: 'Measure', name: 'Measuring length <= 4.5m', basis: 'sec/lot', val: 19.5 },
    { id: 'sa_meas_60', sheet: 'Semi-autocutting', stage: 'Measure', name: 'Measuring length <= 6.0m', basis: 'sec/lot', val: 24 },
    { id: 'sa_after_lt2', sheet: 'Semi-autocutting', stage: 'After', name: 'After semi-auto (< 2sq)', basis: 'sec/lot', val: 13 },
    { id: 'sa_after_ge2', sheet: 'Semi-autocutting', stage: 'After', name: 'After semi-auto (2sq <= size < 20sq)', basis: 'sec/lot', val: 69 },
    { id: 'mc_set_wire', sheet: 'Manual-(Air)cutting', stage: 'Dandori', name: 'Set the wire', basis: 'sec/lot', val: 5 },
    { id: 'mc_chk_wos', sheet: 'Manual-(Air)cutting', stage: 'Dandori', name: 'Check & set the WOS', basis: 'sec/lot', val: 9 },
    { id: 'mc_scan', sheet: 'Manual-(Air)cutting', stage: 'Before', name: 'Scan the barcodes', basis: 'sec/lot', val: 14 },
    { id: 'mc_set_len', sheet: 'Manual-(Air)cutting', stage: 'Before', name: 'Set the length', basis: 'sec/lot', val: 7 },
    { id: 'mc_aft_1000', sheet: 'Manual-(Air)cutting', stage: 'After', name: 'After 0~1000mm', basis: 'sec/lot', val: 28.5 },
    { id: 'mc_aft_2000', sheet: 'Manual-(Air)cutting', stage: 'After', name: 'After 1001~2000mm', basis: 'sec/lot', val: 33 },
    { id: 'mc_aft_3000', sheet: 'Manual-(Air)cutting', stage: 'After', name: 'After 2001~3000mm', basis: 'sec/lot', val: 37.5 },
    { id: 'mc_aft_4000', sheet: 'Manual-(Air)cutting', stage: 'After', name: 'After 3001~4000mm', basis: 'sec/lot', val: 42 },
    { id: 'mc_aft_6000', sheet: 'Manual-(Air)cutting', stage: 'After', name: 'After 4001~6000mm', basis: 'sec/lot', val: 51 },
    { id: 'mc_aft_8000', sheet: 'Manual-(Air)cutting', stage: 'After', name: 'After 6001~8000mm', basis: 'sec/lot', val: 60 },
    { id: 'mc_aft_10000', sheet: 'Manual-(Air)cutting', stage: 'After', name: 'After 8001~10000mm', basis: 'sec/lot', val: 69 },
    { id: 'mc_aft_10001', sheet: 'Manual-(Air)cutting', stage: 'After', name: 'After 10001mm~', basis: 'sec/lot', val: 78 },
    { id: 'ma_seal_b1', sheet: 'Manual-Accesary', stage: 'Before', name: 'Seal: Take wires & check WOS', basis: 'sec/lot', val: 2 },
    { id: 'ma_seal_b2', sheet: 'Manual-Accesary', stage: 'Before', name: 'Seal: Set seal box (per type)', basis: 'sec/lot', val: 5 },
    { id: 'ma_seal_b3', sheet: 'Manual-Accesary', stage: 'Before', name: 'Seal: Register WOS', basis: 'sec/lot', val: 9 },
    { id: 'ma_seal_m1', sheet: 'Manual-Accesary', stage: 'Main', name: 'Seal: Expose wire tips', basis: 'sec/lot', val: 4 },
    { id: 'ma_seal_m2', sheet: 'Manual-Accesary', stage: 'Main', name: 'Seal: Insert seals', basis: 'sec/lot', val: 4 },
    { id: 'ma_seal_a1', sheet: 'Manual-Accesary', stage: 'After', name: 'Seal: Sign WOS', basis: 'sec/lot', val: 4 },
    { id: 'ma_seal_a2', sheet: 'Manual-Accesary', stage: 'After', name: 'Seal: Hang wires', basis: 'sec/lot', val: 2 },
    { id: 'ma_mrk_b1', sheet: 'Manual-Accesary', stage: 'Before', name: 'Marker: Take wires & remove marker (per pcs)', basis: 'sec/lot', val: 14 },
    { id: 'ma_mrk_m1', sheet: 'Manual-Accesary', stage: 'Main', name: 'Marker: Expose wire tips (per pcs)', basis: 'sec/lot', val: 3 },
    { id: 'ma_mrk_m2', sheet: 'Manual-Accesary', stage: 'Main', name: 'Marker: Insert markers (per pcs)', basis: 'sec/lot', val: 3 },
    { id: 'ma_mrk_a1', sheet: 'Manual-Accesary', stage: 'After', name: 'Marker: Bundle wires (per CCT)', basis: 'sec/lot', val: 18 },
    { id: 'ma_mrk_a2', sheet: 'Manual-Accesary', stage: 'After', name: 'Marker: Sign WOS (per CCT)', basis: 'sec/lot', val: 5 },
    { id: 'ma_mrk_a3', sheet: 'Manual-Accesary', stage: 'After', name: 'Marker: Hang wires (per CCT)', basis: 'sec/lot', val: 2 },
    { id: 'ma_mrk_hg_b', sheet: 'Manual-Accesary', stage: 'Heatgun Marker', name: 'Heatgun Marker: Before — Take wires, untie & prepare heatgun (per CCT)', basis: 'sec/lot', val: 17.5 },
    { id: 'ma_mrk_hg', sheet: 'Manual-Accesary', stage: 'Heatgun Marker', name: 'Heatgun Marker: Main — Heating marker tube terpasang (tanpa step pasang)', basis: 'sec/unit(pcs)', val: 5 },
    { id: 'ma_mrk_hg_a', sheet: 'Manual-Accesary', stage: 'Heatgun Marker', name: 'Heatgun Marker: After — Bundle, sign WOS & hang wires (per CCT)', basis: 'sec/lot', val: 25 },
    { id: 'ma_hst_b1', sheet: 'Manual-Accesary', stage: 'Before', name: 'Heat Shrink: Bring wires & check WOS', basis: 'sec/lot', val: 5 },
    { id: 'ma_hst_b2', sheet: 'Manual-Accesary', stage: 'Before', name: 'Heat Shrink: Bring tube box (per type)', basis: 'sec/lot', val: 5 },
    { id: 'ma_hst_m1', sheet: 'Manual-Accesary', stage: 'Main', name: 'Heat Shrink: Expose wire tips', basis: 'sec/lot', val: 4 },
    { id: 'ma_hst_m2', sheet: 'Manual-Accesary', stage: 'Main', name: 'Heat Shrink: Insert tubes', basis: 'sec/lot', val: 4 },
    { id: 'ma_hst_a1', sheet: 'Manual-Accesary', stage: 'After', name: 'Heat Shrink: Bundle wires', basis: 'sec/lot', val: 10 },
    { id: 'ma_hst_a2', sheet: 'Manual-Accesary', stage: 'After', name: 'Heat Shrink: Sign WOS', basis: 'sec/lot', val: 7 },
    { id: 'ma_hst_a3', sheet: 'Manual-Accesary', stage: 'After', name: 'Heat Shrink: Hang wires', basis: 'sec/lot', val: 2 },
    { id: 'ma_slv_b1', sheet: 'Manual-Accesary', stage: 'Before', name: 'Sleeve: Take wires & check WOS', basis: 'sec/lot', val: 2 },
    { id: 'ma_slv_b2', sheet: 'Manual-Accesary', stage: 'Before', name: 'Sleeve: Set sleeve box', basis: 'sec/lot', val: 4 },
    { id: 'ma_slv_b3', sheet: 'Manual-Accesary', stage: 'Before', name: 'Sleeve: PC operation', basis: 'sec/lot', val: 6 },
    { id: 'ma_slv_m1', sheet: 'Manual-Accesary', stage: 'Main', name: 'Sleeve: Expose wire tips', basis: 'sec/lot', val: 3 },
    { id: 'ma_slv_m2', sheet: 'Manual-Accesary', stage: 'Main', name: 'Sleeve: Insert sleeves', basis: 'sec/lot', val: 3 },
    { id: 'ma_slv_a1', sheet: 'Manual-Accesary', stage: 'After', name: 'Sleeve: Bundle wires', basis: 'sec/lot', val: 12 },
    { id: 'ma_slv_a2', sheet: 'Manual-Accesary', stage: 'After', name: 'Sleeve: Sign WOS', basis: 'sec/lot', val: 4 },
    { id: 'ma_slv_a3', sheet: 'Manual-Accesary', stage: 'After', name: 'Sleeve: Hang wires', basis: 'sec/lot', val: 3 },
    { id: 'ma_vo_b1', sheet: 'Manual-Accesary', stage: 'Before', name: 'Vinyl Tube (VOX/VOB): Take wires', basis: 'sec/lot', val: 3 },
    { id: 'ma_vo_m1', sheet: 'Manual-Accesary', stage: 'Main', name: 'Vinyl Tube (VOX/VOB): Expose tips', basis: 'sec/lot', val: 5 },
    { id: 'ma_vo_m2', sheet: 'Manual-Accesary', stage: 'Main', name: 'Vinyl Tube (VOX/VOB): Insert tubes', basis: 'sec/lot', val: 5 },
    { id: 'ma_vo_a1', sheet: 'Manual-Accesary', stage: 'After', name: 'Vinyl Tube (VOX/VOB): Bundle wires', basis: 'sec/lot', val: 22 },
    { id: 'ma_vo_a2', sheet: 'Manual-Accesary', stage: 'After', name: 'Vinyl Tube (VOX/VOB): Sign WOS', basis: 'sec/lot', val: 7 },
    { id: 'ma_vo_a3', sheet: 'Manual-Accesary', stage: 'After', name: 'Vinyl Tube (VOX/VOB): Hang wires', basis: 'sec/lot', val: 2 },
    { id: 'mcr_app', sheet: 'Manual-Crimping', stage: 'Dandori', name: 'Attach the applicator', basis: 'sec/lot', val: 11 },
    { id: 'mcr_term', sheet: 'Manual-Crimping', stage: 'Dandori', name: 'Set the terminals', basis: 'sec/lot', val: 30 },
    { id: 'mcr_b1', sheet: 'Manual-Crimping', stage: 'Before', name: 'Take the wires (per manual end)', basis: 'sec/lot', val: 1.8 },
    { id: 'mcr_b2', sheet: 'Manual-Crimping', stage: 'Before', name: 'Sign the WOS (per manual end)', basis: 'sec/lot', val: 3.3 },
    { id: 'mcr_b3', sheet: 'Manual-Crimping', stage: 'Before', name: 'Scan the barcodes (per manual end)', basis: 'sec/lot', val: 6.2 },
    { id: 'mcr_b4', sheet: 'Manual-Crimping', stage: 'Before', name: 'Remove cap, rubber bands, insulations', basis: 'sec/lot', val: 4.2 },
    { id: 'mcr_main', sheet: 'Manual-Crimping', stage: 'Main', name: 'Crimp (measure one) & check (per end)', basis: 'sec/unit(pcs)', val: 1 },
    { id: 'mcr_a1', sheet: 'Manual-Crimping', stage: 'After', name: 'Measure one & check (per manual end)', basis: 'sec/lot', val: 12 },
    { id: 'mcr_a2', sheet: 'Manual-Crimping', stage: 'After', name: 'Cap and hang the wires (per manual end)', basis: 'sec/lot', val: 6 },
    { id: 'tw_b1', sheet: 'Twist', stage: 'Before', name: 'Check WOS & calc rotations (per bundle)', basis: 'sec/lot', val: 18.6 },
    { id: 'tw_b2', sheet: 'Twist', stage: 'Before', name: 'Set number of rotations (per bundle)', basis: 'sec/lot', val: 8 },
    { id: 'tw_b3', sheet: 'Twist', stage: 'Before', name: 'Remove rubber band whole (per bundle)', basis: 'sec/lot', val: 4.4 },
    { id: 'tw_b4', sheet: 'Twist', stage: 'Before', name: 'Remove rubber band each bundle (per CCT)', basis: 'sec/lot', val: 12.9 },
    { id: 'tw_m1', sheet: 'Twist', stage: 'Main', name: 'Attach wire end to machine (per bundle)', basis: 'sec/unit(pcs)', val: 6.4 },
    { id: 'tw_m2', sheet: 'Twist', stage: 'Main', name: 'Pull other end of wires (per CCT)', basis: 'sec/unit(pcs)', val: 2.25 },
    { id: 'tw_m3', sheet: 'Twist', stage: 'Main', name: 'Run machine (per meter twist)', basis: 'sec/unit(pcs)', val: 2.65 },
    { id: 'tw_m4', sheet: 'Twist', stage: 'Main', name: 'Remove wires from machine (per bundle)', basis: 'sec/unit(pcs)', val: 2.3 },
    { id: 'tw_m5', sheet: 'Twist', stage: 'Main', name: 'Measure the length (per meter twist)', basis: 'sec/unit(pcs)', val: 6.2 },
    { id: 'tw_a1', sheet: 'Twist', stage: 'After', name: 'Bundle, attach WOS, cap & hang (1x)', basis: 'sec/lot', val: 41 },
    { id: 'pj_b1', sheet: 'Pre-joint', stage: 'Before', name: 'Remove wire bundle from hanger', basis: 'sec/lot', val: 2 },
    { id: 'pj_b2', sheet: 'Pre-joint', stage: 'Before', name: 'Check WOS (per jointed CCT)', basis: 'sec/lot', val: 2.08 },
    { id: 'pj_b3', sheet: 'Pre-joint', stage: 'Before', name: 'Untangle & separate into joint bundles', basis: 'sec/lot', val: 5.25 },
    { id: 'pj_b4', sheet: 'Pre-joint', stage: 'Before', name: 'Put on a shelf', basis: 'sec/lot', val: 2.6 },
    { id: 'pj_b5', sheet: 'Pre-joint', stage: 'Before', name: 'Untie & place on half-cylinder (per CCT)', basis: 'sec/lot', val: 25.23 },
    { id: 'pj_long_slope', sheet: 'Pre-joint', stage: 'Main', name: 'Long (>1000mm) slope (5.8 * N_long)', basis: 'sec/unit(pcs)', val: 5.8 },
    { id: 'pj_long_int', sheet: 'Pre-joint', stage: 'Main', name: 'Long (>1000mm) constant (+14.9)', basis: 'sec/unit(pcs)', val: 14.9 },
    { id: 'pj_short_slope', sheet: 'Pre-joint', stage: 'Main', name: 'Short (<=1000mm) slope (3.8 * (N_short+1))', basis: 'sec/unit(pcs)', val: 3.8 },
    { id: 'pj_short_int', sheet: 'Pre-joint', stage: 'Main', name: 'Short (<=1000mm) constant (+8)', basis: 'sec/unit(pcs)', val: 8 },
    { id: 'pj_a1', sheet: 'Pre-joint', stage: 'After', name: 'Attach the WOS', basis: 'sec/lot', val: 19.75 },
    { id: 'pj_a2', sheet: 'Pre-joint', stage: 'After', name: 'Tie the bundle of wires', basis: 'sec/lot', val: 18.75 },
    { id: 'jt_b_take_o', sheet: 'Joint', stage: 'Before', name: 'Take wires (Open Barrel)', basis: 'sec/lot', val: 2.5 },
    { id: 'jt_b_take_c', sheet: 'Joint', stage: 'Before', name: 'Take wires (Close Barrel)', basis: 'sec/lot', val: 3 },
    { id: 'jt_b_wos_o', sheet: 'Joint', stage: 'Before', name: 'Check WOS & drawing (Open Barrel)', basis: 'sec/lot', val: 19 },
    { id: 'jt_b_wos_c', sheet: 'Joint', stage: 'Before', name: 'Check WOS & drawing (Close Barrel)', basis: 'sec/lot', val: 22.3 },
    { id: 'jt_b_unb_o', sheet: 'Joint', stage: 'Before', name: 'Unbundle & separate (Open Barrel)', basis: 'sec/lot', val: 12 },
    { id: 'jt_b_unb_c', sheet: 'Joint', stage: 'Before', name: 'Unbundle & separate (Close Barrel)', basis: 'sec/lot', val: 14 },
    { id: 'jt_b_mat_o', sheet: 'Joint', stage: 'Before', name: 'Match drawing & unbundle (Open CCT)', basis: 'sec/lot', val: 9.3 },
    { id: 'jt_b_mat_c', sheet: 'Joint', stage: 'Before', name: 'Match drawing & unbundle (Close CCT)', basis: 'sec/lot', val: 16.9 },
    { id: 'jt_b_box_c', sheet: 'Joint', stage: 'Before', name: 'Place crimp terminal box (Close)', basis: 'sec/lot', val: 5.7 },
    { id: 'jt_b_tub_o', sheet: 'Joint', stage: 'Before', name: 'Take shrink tubes & check (Open)', basis: 'sec/lot', val: 24 },
    { id: 'jt_b_tub_c', sheet: 'Joint', stage: 'Before', name: 'Take shrink tubes & check (Close)', basis: 'sec/lot', val: 14 },
    { id: 'jt_m_ins_o', sheet: 'Joint', stage: 'Main', name: 'Insert wires into shrink tube (Open)', basis: 'sec/unit(pcs)', val: 6.3 },
    { id: 'jt_m_ins_c', sheet: 'Joint', stage: 'Main', name: 'Insert wires into shrink tube (Close)', basis: 'sec/unit(pcs)', val: 2.9 },
    { id: 'jt_m_gat_o', sheet: 'Joint', stage: 'Main', name: 'Gather wires (Open: 2 * CCT * sec)', basis: 'sec/unit(pcs)', val: 2 },
    { id: 'jt_m_gat_c', sheet: 'Joint', stage: 'Main', name: 'Gather wires (Close: CCT * sec)', basis: 'sec/unit(pcs)', val: 4.8 },
    { id: 'jt_m_jnt_o', sheet: 'Joint', stage: 'Main', name: 'Joint the wires (Open)', basis: 'sec/unit(pcs)', val: 1 },
    { id: 'jt_m_jnt_c', sheet: 'Joint', stage: 'Main', name: 'Joint the wires (Close)', basis: 'sec/unit(pcs)', val: 7.1 },
    { id: 'jt_a_mea_o', sheet: 'Joint', stage: 'After', name: 'Measure & input dimension (Open)', basis: 'sec/lot', val: 40.5 },
    { id: 'jt_a_mea_c', sheet: 'Joint', stage: 'After', name: 'Measure & input dimension (Close)', basis: 'sec/lot', val: 122.7 },
    { id: 'jt_a_scn_o', sheet: 'Joint', stage: 'After', name: 'Visual check & input (Open)', basis: 'sec/lot', val: 37 },
    { id: 'jt_a_scn_c', sheet: 'Joint', stage: 'After', name: 'Measure, scan & register WOS (Close)', basis: 'sec/lot', val: 96.7 },
    { id: 'jt_a_bnd_o', sheet: 'Joint', stage: 'After', name: 'Bundle & hang wires (Open)', basis: 'sec/lot', val: 10.25 },
    { id: 'jt_a_bnd_c', sheet: 'Joint', stage: 'After', name: 'Bundle & hang wires (Close)', basis: 'sec/lot', val: 12 },
    { id: 'sd_b1', sheet: 'Solder', stage: 'Before (Soldering)', name: 'Bring the cable (Soldering)', basis: 'sec/lot', val: 10 },
    { id: 'sd_b2', sheet: 'Solder', stage: 'Before (Soldering)', name: 'Remove caps & untie (Soldering)', basis: 'sec/lot', val: 0 },
    { id: 'sd_b3', sheet: 'Solder', stage: 'Before (Soldering)', name: 'Pull out solder wire (Soldering)', basis: 'sec/lot', val: 1.3 },
    { id: 'sd_m1', sheet: 'Solder', stage: 'Main (Soldering)', name: 'Soldering main process', basis: 'sec/unit(pcs)', val: 8.3 },
    { id: 'sd_a1', sheet: 'Solder', stage: 'After (Soldering)', name: 'Register WOS with PC (Soldering)', basis: 'sec/lot', val: 22.8 },
    { id: 'sd_a2', sheet: 'Solder', stage: 'After (Soldering)', name: 'Hang the cable (Soldering)', basis: 'sec/lot', val: 3.7 },
    { id: 'dp_b1', sheet: 'Solder', stage: 'Before (Dip In / Celup)', name: 'Bring the cable (Dip In / Celup)', basis: 'sec/lot', val: 7.7 },
    { id: 'dp_b2', sheet: 'Solder', stage: 'Before (Dip In / Celup)', name: 'Remove caps & untie (Dip In / Celup)', basis: 'sec/lot', val: 9 },
    { id: 'dp_m1', sheet: 'Solder', stage: 'Main (Dip In / Celup)', name: 'Solder Celup (Dip In) main process', basis: 'sec/unit(pcs)', val: 15.4 },
    { id: 'dp_a1', sheet: 'Solder', stage: 'After (Dip In / Celup)', name: 'Cap & tie with rubber bands (Dip In)', basis: 'sec/lot', val: 22 },
    { id: 'dp_a2', sheet: 'Solder', stage: 'After (Dip In / Celup)', name: 'Register WOS with PC (Dip In)', basis: 'sec/lot', val: 22.8 },
    { id: 'dp_a3', sheet: 'Solder', stage: 'After (Dip In / Celup)', name: 'Hang the cable (Dip In)', basis: 'sec/lot', val: 5 },
    { id: 'bz_b1', sheet: 'Buzzer(shielded)', stage: 'Before', name: 'Check the WOS', basis: 'sec/lot', val: 20.3 },
    { id: 'bz_b2', sheet: 'Buzzer(shielded)', stage: 'Before', name: 'Preparing measuring instruments', basis: 'sec/lot', val: 5 },
    { id: 'bz_b3', sheet: 'Buzzer(shielded)', stage: 'Before', name: 'Remove the caps and ties', basis: 'sec/lot', val: 5 },
    { id: 'bz_b4', sheet: 'Buzzer(shielded)', stage: 'Before', name: 'Preparing & putting away markers', basis: 'sec/lot', val: 9 },
    { id: 'bz_m1', sheet: 'Buzzer(shielded)', stage: 'Main', name: 'Check continuity (per shield core CCT)', basis: 'sec/unit(pcs)', val: 6 },
    { id: 'bz_m2', sheet: 'Buzzer(shielded)', stage: 'Main', name: 'Mark the wire', basis: 'sec/unit(pcs)', val: 2.5 },
    { id: 'bz_m3', sheet: 'Buzzer(shielded)', stage: 'Main', name: 'Put a label on the wire', basis: 'sec/unit(pcs)', val: 9.2 },
    { id: 'bz_m4', sheet: 'Buzzer(shielded)', stage: 'Main', name: 'Write to the wire', basis: 'sec/unit(pcs)', val: 0 },
    { id: 'bz_a1', sheet: 'Buzzer(shielded)', stage: 'After', name: 'Input to PC', basis: 'sec/lot', val: 50 },
    { id: 'bz_a2', sheet: 'Buzzer(shielded)', stage: 'After', name: 'Add a message to the WOS', basis: 'sec/lot', val: 13 },
    { id: 'bz_a3', sheet: 'Buzzer(shielded)', stage: 'After', name: 'Bundle the wire', basis: 'sec/lot', val: 92 },
    { id: 'oj_b1', sheet: 'Open Jacket&Shield', stage: 'Before', name: 'Calling up drawings from WOS', basis: 'sec/lot', val: 88 },
    { id: 'oj_m1', sheet: 'Open Jacket&Shield', stage: 'Main', name: 'Trim unnecessary braids (per side)', basis: 'sec/unit(pcs)', val: 4.56 },
    { id: 'oj_m2', sheet: 'Open Jacket&Shield', stage: 'Main', name: 'Loosen with machine (both ends)', basis: 'sec/unit(pcs)', val: 5.46 },
    { id: 'oj_m3', sheet: 'Open Jacket&Shield', stage: 'Main', name: 'Lightly gather braid (per side)', basis: 'sec/unit(pcs)', val: 2.83 },
    { id: 'oj_m4', sheet: 'Open Jacket&Shield', stage: 'Main', name: 'Twist braid by machine (per side)', basis: 'sec/unit(pcs)', val: 2.83 },
    { id: 'oj_m5', sheet: 'Open Jacket&Shield', stage: 'Main', name: 'Trim twisted braid (per side)', basis: 'sec/unit(pcs)', val: 1.9 },
    { id: 'oj_a1', sheet: 'Open Jacket&Shield', stage: 'After', name: 'Put on a rack', basis: 'sec/lot', val: 3 },
    { id: 'ht_b1', sheet: 'Heating', stage: 'Before', name: 'Take wires from left hanger', basis: 'sec/lot', val: 3.5 },
    { id: 'ht_b2', sheet: 'Heating', stage: 'Before', name: 'Remove cap & untie rubber band', basis: 'sec/lot', val: 14 },
    { id: 'ht_m1', sheet: 'Heating', stage: 'Main', name: 'Align tubes & shrink with heat gun', basis: 'sec/unit(pcs)', val: 33.9 },
    { id: 'ht_m2', sheet: 'Heating', stage: 'Main', name: 'Tuck wire into holder', basis: 'sec/unit(pcs)', val: 5.5 },
    { id: 'ht_a1', sheet: 'Heating', stage: 'After', name: 'Remove previous wires from holder', basis: 'sec/lot', val: 4.1 },
    { id: 'ht_a2', sheet: 'Heating', stage: 'After', name: 'Sign WOS and keep record', basis: 'sec/lot', val: 26.7 },
    { id: 'ht_a3', sheet: 'Heating', stage: 'After', name: 'Attach WOS to wires', basis: 'sec/lot', val: 0 },
    { id: 'ht_a4', sheet: 'Heating', stage: 'After', name: 'Put cap on & tie with rubber band', basis: 'sec/lot', val: 31 },
    { id: 'ht_a5', sheet: 'Heating', stage: 'After', name: 'Hang wires on right hanger', basis: 'sec/lot', val: 2.8 },
    { id: 'ht_a6', sheet: 'Heating', stage: 'After', name: 'Bundle the wires', basis: 'sec/lot', val: 13 },
    { id: 'hs_b1', sheet: 'Housing', stage: 'Before', name: 'Unwind wire & place in tube (non-joint CCT)', basis: 'sec/lot', val: 15.45 },
    { id: 'hs_b1_pq', sheet: 'Housing', stage: 'Before', name: 'Pre-housing Pattern A PQ (default = 1)', basis: 'multiplier', val: 1 },
    { id: 'hs_b2', sheet: 'Housing', stage: 'Before', name: 'Place wire bundle in work area (joint CCT)', basis: 'sec/lot', val: 0.93 },
    { id: 'hs_b2_pq', sheet: 'Housing', stage: 'Before', name: 'Pre-housing Pattern B PQ (default = 1)', basis: 'multiplier', val: 1 },
    { id: 'hs_m1', sheet: 'Housing', stage: 'Main', name: 'Prepare connector (Routing ID 20)', basis: 'sec/unit(pcs)', val: 3.1 },
    { id: 'hs_m2', sheet: 'Housing', stage: 'Main', name: 'Prepare wire', basis: 'sec/unit(pcs)', val: 0.78 },
    { id: 'hs_m3', sheet: 'Housing', stage: 'Main', name: 'Insert terminal into connector (per pair)', basis: 'sec/unit(pcs)', val: 7.32 },
    { id: 'hs_a1', sheet: 'Housing', stage: 'After', name: 'Making wire bundles (per CCT)', basis: 'sec/lot', val: 3.16 },
    { id: 'hs_a2', sheet: 'Housing', stage: 'After', name: 'Organizing wire bundles (per unit PQ)', basis: 'sec/lot', val: 8.14 },
    { id: 'hs_a3', sheet: 'Housing', stage: 'After', name: 'Tidying up wire bundles (per unit PQ)', basis: 'sec/lot', val: 2.43 },
    { id: 'hs_a_pq', sheet: 'Housing', stage: 'After', name: 'Post-housing PQ (default = 1)', basis: 'multiplier', val: 1 },
    { id: 'as_scan_start', sheet: 'Assembly', stage: 'Persiapan', name: 'Scan Barcode Awal', basis: 'sec/unit(pcs)', val: 10 },
    { id: 'as_tr_in', sheet: 'Assembly', stage: 'Persiapan', name: 'Wire Transport (bawa gulungan ke jig)', basis: 'sec/unit(pcs)', val: 30 },
    { id: 'as_untangle', sheet: 'Assembly', stage: 'Persiapan', name: 'Urai Gulungan Wire Panjang (>2500 mm)', basis: 'sec/unit(pcs)', val: 2 },
    { id: 'as_set_mm', sheet: 'Assembly', stage: 'Setting Wire', name: 'Setting Wires on Board (per mm panjang COT berbobot diameter × density PPCS)', basis: 'sec/unit(pcs)', val: 0.18 },
    { id: 'as_cot_pre', sheet: 'Assembly', stage: 'Master_COT_V2', name: 'Taping Pre-COT (Full/Half 25mm/Spot 150mm + 3.5s, per DIA)', basis: 'sec/unit(pcs)', val: 3.5 },
    { id: 'as_cot_ins_b_base', sheet: 'Assembly', stage: 'Pemasangan COT', name: 'Pemasangan Selang COT (COT-B & H-COT / Slit) — Base (per pcs)', basis: 'sec/unit(pcs)', val: 3.0 },
    { id: 'as_cot_ins_b_mm', sheet: 'Assembly', stage: 'Pemasangan COT', name: 'Pemasangan Selang COT (COT-B & H-COT / Slit) — Panjang (per mm)', basis: 'sec/unit(pcs)', val: 0.035 },
    { id: 'as_cot_post', sheet: 'Assembly', stage: 'Master_COT_V2', name: 'Taping Post-COT (Full/Half 25mm/Spot 150mm + 3.5s, per DIA)', basis: 'sec/unit(pcs)', val: 3.5 },
    { id: 'as_mea', sheet: 'Assembly', stage: 'Measuring', name: 'Measuring dimensi panjang branch (+15% non-COT)', basis: 'sec/unit(pcs)', val: 9.24 },
    { id: 'as_mrk', sheet: 'Assembly', stage: 'Accessories', name: 'Attaching Markers (per nm)', basis: 'sec/unit(pcs)', val: 7.28 },
    { id: 'as_spt', sheet: 'Assembly', stage: 'Accessories', name: 'Attaching Spot Tape Tambahan (per ns)', basis: 'sec/unit(pcs)', val: 10.61 },
    { id: 'as_clp', sheet: 'Assembly', stage: 'Accessories', name: 'Attaching Clips (per nx)', basis: 'sec/unit(pcs)', val: 9.9 },
    { id: 'as_clm', sheet: 'Assembly', stage: 'Accessories', name: 'Attaching Clamps (per ny)', basis: 'sec/unit(pcs)', val: 29.11 },
    { id: 'as_nmp', sheet: 'Assembly', stage: 'Accessories', name: 'Attaching Nameplates (per nn)', basis: 'sec/unit(pcs)', val: 20 },
    { id: 'as_bar', sheet: 'Assembly', stage: 'Accessories', name: 'Attaching Barcode Harness', basis: 'sec/unit(pcs)', val: 166 },
    { id: 'as_rem', sheet: 'Assembly', stage: 'Finishing', name: 'Removing Harness from Board (per branch)', basis: 'sec/unit(pcs)', val: 1.23 },
    { id: 'as_scan_end', sheet: 'Assembly', stage: 'Finishing', name: 'Scan Barcode Akhir', basis: 'sec/unit(pcs)', val: 5 },
    { id: 'as_tr_out', sheet: 'Assembly', stage: 'Finishing', name: 'Transport the Harness (1 pcs)', basis: 'sec/unit(pcs)', val: 40 },
    { id: 'in_vis_slope', sheet: 'Inspection', stage: 'Visual', name: 'Visual slope (per CCT * 86400)', basis: 'formula', val: 0.0001 },
    { id: 'in_vis_int', sheet: 'Inspection', stage: 'Visual', name: 'Visual intercept (* 86400)', basis: 'formula', val: 0.0083 },
    { id: 'in_chk_slope', sheet: 'Inspection', stage: 'Checker', name: 'Checker slope (per CCT * 86400)', basis: 'formula', val: 0.00004 },
    { id: 'in_chk_int', sheet: 'Inspection', stage: 'Checker', name: 'Checker intercept (* 86400)', basis: 'formula', val: 0.0014 },
    { id: 'in_fin_slope', sheet: 'Inspection', stage: 'Finishing', name: 'Finishing slope (per CCT * 86400)', basis: 'formula', val: 0.00002 },
    { id: 'in_fin_int', sheet: 'Inspection', stage: 'Finishing', name: 'Finishing intercept (* 86400)', basis: 'formula', val: 0.0025 },
  ],
};

const LEGACY_ASSEMBLY_PARAM_IDS = new Set([
  'as_scan',
  'as_set_board',
  'as_set_u99',
  'as_set_o100',
  'as_set_t1',
  'as_set_t2',
  'as_set_t3',
  'as_set_t4',
  'as_set_t5',
  'as_set_t6',
  'as_set_t7',
  'as_tap_non_cot',
  'as_tap_u99',
  'as_tap_o100',
  'as_cot_ujung',
  'as_cot_ins_h_base',
  'as_cot_ins_h_mm',
  'as_cot_u99',
  'as_cot_o100',
  'as_mea_u99',
  'as_mea_o100',
  'as_spt_u99',
  'as_spt_o100',
  'as_bar_o100',
  'as_rem_u99',
  'as_rem_o100',
]);

const LEGACY_ASSEMBLY_DEFAULT_VALS: Record<string, number> = {
  as_tr_in: 65,
  as_mrk: 7.2820513,
  as_clp: 9.902439,
  as_clm: 29.1129032,
};

const LEGACY_INSPECTION_PARAM_IDS = new Set([
  'in_chk200_slope',
  'in_chk200_int',
]);

/**
 * Migrasi otomatis parameter Assembly lama ke daftar parameter Assembly kronologis
 * (1 baris Setting Wires on Board + COT eksplisit + basis tunggal sec/unit(pcs)),
 * menyelaraskan parameter Checker menjadi linear kontinyu (tanpa cabang LN >=200),
 * dan selalu mengurutkan blok Assembly secara kronologis dari awal sampai akhir.
 */
export function upgradeAssemblyStdParams(params: StdDatabase['params']): StdDatabase['params'] {
  const defaultAssemblyList = DEFAULT_STD_DATABASE.params.filter((p) => p.sheet === 'Assembly');
  const defaultById = new Map(DEFAULT_STD_DATABASE.params.map((p) => [p.id, p]));
  const savedById = new Map(params.map((p) => [p.id, p]));

  // 1. Pertahankan seluruh parameter non-Assembly dalam urutan aslinya,
  //    hapus parameter Checker LN lama (>=200) dan perbarui label in_chk_slope / in_chk_int
  const nonAssemblyParams = params
    .filter(
      (p) =>
        p.sheet !== 'Assembly' &&
        !LEGACY_ASSEMBLY_PARAM_IDS.has(p.id) &&
        !LEGACY_INSPECTION_PARAM_IDS.has(p.id)
    )
    .map((p) => {
      if (p.id === 'in_chk_slope' || p.id === 'in_chk_int') {
        const def = defaultById.get(p.id);
        if (def) {
          return {
            ...p,
            stage: def.stage,
            name: def.name,
          };
        }
      }
      return p;
    });

  // 2. Susun ulang seluruh parameter Assembly secara kronologis sesuai urutan kanonik
  const orderedAssemblyParams = defaultAssemblyList.map((def) => {
    const existing = savedById.get(def.id);
    if (!existing) return structuredClone(def);

    const legacyDefault = LEGACY_ASSEMBLY_DEFAULT_VALS[def.id];
    const nextVal =
      legacyDefault !== undefined && Math.abs(Number(existing.val) - legacyDefault) < 1e-6
        ? def.val
        : Number.isFinite(Number(existing.val))
        ? Number(existing.val)
        : def.val;

    return {
      ...existing,
      sheet: def.sheet,
      stage: def.stage,
      name: def.name,
      basis: def.basis,
      val: nextVal,
    };
  });

  // 3. Sisipkan blok Assembly terurut tepat sebelum grup Inspection
  const firstInspIdx = nonAssemblyParams.findIndex((p) => p.sheet === 'Inspection');
  const merged =
    firstInspIdx >= 0
      ? [
          ...nonAssemblyParams.slice(0, firstInspIdx),
          ...orderedAssemblyParams,
          ...nonAssemblyParams.slice(firstInspIdx),
        ]
      : [...nonAssemblyParams, ...orderedAssemblyParams];

  // 4. Pastikan tidak ada parameter default non-Assembly yang hilang
  const mergedIds = new Set(merged.map((p) => p.id));
  const heatgunAnchorOrder = ['ma_mrk_a3', 'ma_mrk_hg_b', 'ma_mrk_hg'];
  for (const dp of DEFAULT_STD_DATABASE.params) {
    if (dp.sheet !== 'Assembly' && !mergedIds.has(dp.id)) {
      if (dp.id === SYS_DEFAULT_LOT_PARAM_ID) {
        merged.unshift(structuredClone(dp));
      } else if (dp.id === 'ma_mrk_hg_b' || dp.id === 'ma_mrk_hg' || dp.id === 'ma_mrk_hg_a') {
        let insertAfterIdx = -1;
        for (const anchorId of heatgunAnchorOrder) {
          if (anchorId === dp.id) break;
          const idx = merged.findIndex((p) => p.id === anchorId);
          if (idx >= 0) insertAfterIdx = idx;
        }
        if (insertAfterIdx >= 0) {
          merged.splice(insertAfterIdx + 1, 0, structuredClone(dp));
        } else {
          merged.push(structuredClone(dp));
        }
      } else {
        merged.push(structuredClone(dp));
      }
      mergedIds.add(dp.id);
    }
  }

  return merged;
}
