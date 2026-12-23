import { useEffect, useMemo, useState } from 'react';
import {
  Database,
  FileSpreadsheet,
  Info,
  Layers,
  Search,
  SlidersHorizontal,
  Table2,
  Tag,
  X,
} from 'lucide-react';
import { UiLang } from '../types/umh';
import {
  SourceDataSection,
  SourceKind,
  SubStepSourceBundle,
} from '../utils/substepSourceExtractor';
import {
  translateBasis,
  translateProcessName,
  translateStage,
  translateSubStepName,
} from '../utils/umhTranslator';

interface SubStepSourceModalProps {
  bundle: SubStepSourceBundle;
  uiLang: UiLang;
  onClose: () => void;
}

const BADGE_STYLE: Record<SourceKind, string> = {
  PPCS: 'bg-blue-50 text-blue-700 border-blue-200',
  PART_LIST: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  COT: 'bg-violet-50 text-violet-700 border-violet-200',
  VO: 'bg-amber-50 text-amber-800 border-amber-200',
  MARKER: 'bg-sky-50 text-sky-700 border-sky-200',
  PARAM: 'bg-slate-100 text-slate-700 border-slate-200',
};

const FACT_ACCENT: Record<
  NonNullable<'slate' | 'blue' | 'emerald' | 'amber' | 'violet' | 'rose'>,
  string
> = {
  slate: 'bg-slate-50 border-slate-200 text-slate-900',
  blue: 'bg-blue-50/70 border-blue-200 text-blue-900',
  emerald: 'bg-emerald-50/70 border-emerald-200 text-emerald-900',
  amber: 'bg-amber-50/70 border-amber-200 text-amber-900',
  violet: 'bg-violet-50/70 border-violet-200 text-violet-900',
  rose: 'bg-rose-50/70 border-rose-200 text-rose-900',
};

function getSectionCount(sec: SourceDataSection): number {
  switch (sec.kind) {
    case 'PPCS':
    case 'PART_LIST':
    case 'COT':
    case 'VO':
      return sec.rows.length;
    case 'SPOT_TAPE':
      return sec.matchedItems.length;
    case 'KEY_VALUE':
      return sec.facts.length;
  }
}

function getSectionShortLabel(sec: SourceDataSection): string {
  switch (sec.kind) {
    case 'PPCS':
      return sec.showMarkerCols ? 'PPCS (Marker)' : 'Data PPCS';
    case 'PART_LIST':
      return 'Part List';
    case 'COT':
      return 'Data COT';
    case 'VO':
      return 'Data VO';
    case 'SPOT_TAPE':
      return 'Spot Tape';
    case 'KEY_VALUE':
      return 'Ringkasan';
  }
}

export function SubStepSourceModal({
  bundle,
  uiLang,
  onClose,
}: SubStepSourceModalProps) {
  const [activeTabIdx, setActiveTabIdx] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Prefer the first tabular section (PPCS / Part List / COT / VO / Spot Tape) by default if present
  useEffect(() => {
    const firstTableIdx = bundle.sections.findIndex((s) => s.kind !== 'KEY_VALUE');
    setActiveTabIdx(firstTableIdx >= 0 ? firstTableIdx : 0);
    setSearchQuery('');
  }, [bundle]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const activeSection = bundle.sections[activeTabIdx] ?? bundle.sections[0] ?? null;
  const q = searchQuery.trim().toLowerCase();

  const filteredSection = useMemo<SourceDataSection | null>(() => {
    if (!activeSection || !q) return activeSection;
    if (activeSection.kind === 'PPCS') {
      return {
        ...activeSection,
        rows: activeSection.rows.filter((r) => {
          const hay = [
            r.row.cctNo,
            r.row.kind,
            r.row.sizeRaw,
            r.row.colour,
            String(r.row.cl),
            r.row.termR,
            r.row.termF,
            r.row.accR1,
            r.row.accR2,
            r.row.accF1,
            r.row.accF2,
            r.row.noteR || '',
            r.row.noteF || '',
            r.row.markerR,
            r.row.markerF,
            r.row.jointNo,
            r.row.twist,
            r.note,
          ]
            .join(' ')
            .toLowerCase();
          return hay.includes(q);
        }),
      };
    }
    if (activeSection.kind === 'PART_LIST') {
      return {
        ...activeSection,
        rows: activeSection.rows.filter((r) =>
          [
            r.item.partNumber,
            r.item.partName,
            r.item.unit,
            String(r.item.routingId),
            r.item.desc,
            r.note,
          ]
            .join(' ')
            .toLowerCase()
            .includes(q)
        ),
      };
    }
    if (activeSection.kind === 'COT') {
      return {
        ...activeSection,
        rows: activeSection.rows.filter((r) =>
          [
            r.row.tubeNo,
            r.row.tubeName,
            r.row.partName,
            r.resolvedDia,
            r.cotKind,
            String(r.lengthMm),
            ...r.pointNodes,
            ...r.branchNodes,
          ]
            .join(' ')
            .toLowerCase()
            .includes(q)
        ),
      };
    }
    if (activeSection.kind === 'VO') {
      return {
        ...activeSection,
        rows: activeSection.rows.filter((r) =>
          [
            r.row.tubeNo,
            r.row.tubeName,
            r.row.partName,
            r.voType,
            r.diaLabel,
            r.supplyTarget,
            r.lenTierLabel,
            String(r.lengthMm),
          ]
            .join(' ')
            .toLowerCase()
            .includes(q)
        ),
      };
    }
    return activeSection;
  }, [activeSection, q]);

  const procDisplayName = translateProcessName(
    bundle.processId,
    bundle.processName,
    bundle.processName,
    uiLang
  );

  const showSearch =
    activeSection !== null &&
    activeSection.kind !== 'KEY_VALUE' &&
    activeSection.kind !== 'SPOT_TAPE' &&
    getSectionCount(activeSection) > 5;

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-6xl max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 bg-slate-900 text-white shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-500/20 text-blue-200 border border-blue-400/30">
                <Database className="w-3 h-3" />
                Data Sumber Perhitungan
              </span>
              <span className="px-2 py-0.5 rounded-md bg-white/10 text-slate-200">
                Proses #{bundle.processId} · {procDisplayName}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-200 border border-emerald-400/30 font-mono-num">
                Mode: {bundle.variant.toUpperCase()} · LOT {bundle.effectiveLot}
              </span>
            </div>

            <h3 className="text-base sm:text-lg font-bold tracking-tight mt-1.5 truncate">
              {bundle.subStep ? (
                <>
                  <span className="text-blue-300 font-semibold mr-2">
                    [{translateStage(bundle.subStep.stage, uiLang)}]
                  </span>
                  {translateSubStepName(bundle.subStep.name, uiLang)}
                </>
              ) : (
                `Seluruh Data Sumber — ${procDisplayName}`
              )}
            </h3>

            {bundle.subStep && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-xs text-slate-300 font-mono-num">
                <span>
                  Basis:{' '}
                  <strong className="text-white font-sans">
                    {translateBasis(bundle.subStep.basis, uiLang)}
                  </strong>
                </span>
                <span>
                  Qty: <strong className="text-emerald-300">{bundle.subStep.qty.toFixed(2)}</strong>
                </span>
                <span>
                  Rate: <strong className="text-white">{bundle.subStep.rate.toFixed(2)}</strong> dtk
                </span>
                <span>
                  Base Sec:{' '}
                  <strong className="text-amber-300">{bundle.subStep.baseSec.toFixed(3)} dtk</strong>
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            title="Tutup"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Explanation Banner */}
        <div className="px-5 py-3 bg-blue-50/70 border-b border-blue-100 flex items-start gap-2.5 shrink-0">
          <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-xs text-slate-700 leading-relaxed">{bundle.explanation}</p>
            {bundle.badges.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                {bundle.badges.map((b, idx) => (
                  <span
                    key={`${b.kind}-${idx}`}
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${BADGE_STYLE[b.kind]}`}
                  >
                    <span>{b.label}</span>
                    <span className="font-mono-num opacity-80">({b.count})</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Section Tabs + Search Bar */}
        {bundle.sections.length > 0 && (
          <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-1.5">
              {bundle.sections.map((sec, idx) => {
                const isActive = idx === activeTabIdx;
                const cnt = getSectionCount(sec);
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => {
                      setActiveTabIdx(idx);
                      setSearchQuery('');
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer border ${
                      isActive
                        ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    {sec.kind === 'KEY_VALUE' ? (
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                    ) : sec.kind === 'PART_LIST' ? (
                      <Layers className="w-3.5 h-3.5" />
                    ) : sec.kind === 'COT' || sec.kind === 'VO' ? (
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                    ) : sec.kind === 'SPOT_TAPE' ? (
                      <Tag className="w-3.5 h-3.5" />
                    ) : (
                      <Table2 className="w-3.5 h-3.5" />
                    )}
                    <span>{getSectionShortLabel(sec)}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded text-[10px] font-mono-num ${
                        isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {cnt}
                    </span>
                  </button>
                );
              })}
            </div>

            {showSearch && (
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari CCT, part no, tube, warna..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>
            )}
          </div>
        )}

        {/* Active Section Body */}
        <div className="flex-1 overflow-auto p-5 bg-white">
          {!filteredSection ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Tidak ada data sumber untuk ditampilkan.
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <h4 className="text-sm font-bold text-slate-900">{filteredSection.title}</h4>
                {filteredSection.description && (
                  <p className="text-xs text-slate-500 mt-0.5">{filteredSection.description}</p>
                )}
              </div>

              {/* KEY_VALUE SECTION */}
              {filteredSection.kind === 'KEY_VALUE' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {filteredSection.facts.map((fact, idx) => (
                    <div
                      key={`${fact.label}-${idx}`}
                      className={`rounded-xl border px-3.5 py-3 ${
                        FACT_ACCENT[fact.accent || 'slate']
                      }`}
                    >
                      <div className="text-[11px] font-semibold opacity-75">{fact.label}</div>
                      <div className="text-base font-bold font-mono-num mt-1">{fact.value}</div>
                      {fact.subtext && (
                        <div className="text-[11px] opacity-70 mt-0.5">{fact.subtext}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* PPCS TABLE */}
              {filteredSection.kind === 'PPCS' && (
                filteredSection.rows.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 py-10 text-center text-xs text-slate-500">
                    {q
                      ? `Tidak ada baris PPCS yang cocok dengan pencarian "${searchQuery}".`
                      : 'Tidak ada baris PPCS yang masuk ke substep ini (Qty = 0).'}
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-200 overflow-hidden">
                    <div className="overflow-x-auto max-h-[52vh]">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="sticky top-0 z-10">
                          <tr className="bg-slate-900 text-white text-[11px] font-semibold">
                            <th className="py-2.5 px-2.5 text-center w-10">#</th>
                            <th className="py-2.5 px-2.5">CCT No</th>
                            <th className="py-2.5 px-2.5">Kind</th>
                            <th className="py-2.5 px-2.5">Size</th>
                            <th className="py-2.5 px-2.5">Colour</th>
                            <th className="py-2.5 px-2.5 text-right">CL (mm)</th>
                            <th className="py-2.5 px-2.5">Term R</th>
                            <th className="py-2.5 px-2.5">Term F</th>
                            {filteredSection.showSealCols && (
                              <>
                                <th className="py-2.5 px-2.5">
                                  {filteredSection.sealColsTitle?.[0] || 'Seal R'}
                                </th>
                                <th className="py-2.5 px-2.5">
                                  {filteredSection.sealColsTitle?.[1] || 'Seal F'}
                                </th>
                              </>
                            )}
                            {filteredSection.showNoteCols && (
                              <>
                                <th className="py-2.5 px-2.5 bg-amber-900">Note R</th>
                                <th className="py-2.5 px-2.5 bg-amber-900">Note F</th>
                              </>
                            )}
                            {filteredSection.showMarkerCols && (
                              <>
                                <th className="py-2.5 px-2.5 bg-sky-900">Marker R</th>
                                <th className="py-2.5 px-2.5 bg-sky-900">Marker F</th>
                              </>
                            )}
                            {filteredSection.showJointCol && (
                              <th className="py-2.5 px-2.5 bg-indigo-900">Joint No</th>
                            )}
                            {filteredSection.showTwistCol && (
                              <th className="py-2.5 px-2.5 bg-violet-900">Twist</th>
                            )}
                            {filteredSection.showShareCol && (
                              <th className="py-2.5 px-2.5 text-right bg-emerald-900">Share %</th>
                            )}
                            <th className="py-2.5 px-2.5 bg-slate-800">
                              {filteredSection.noteHeader || 'Keterangan Filter'}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/70">
                          {filteredSection.rows.map((entry, idx) => {
                            const r = entry.row;
                            const hl = new Set(entry.highlightCols || []);
                            return (
                              <tr
                                key={`${r.cctNo}-${idx}`}
                                className="hover:bg-blue-50/40 transition-colors"
                              >
                                <td className="py-2 px-2.5 text-center font-mono-num text-slate-400">
                                  {idx + 1}
                                </td>
                                <td className="py-2 px-2.5 font-mono-num font-bold text-slate-900 whitespace-nowrap">
                                  {r.cctNo || '-'}
                                </td>
                                <td className="py-2 px-2.5 text-slate-700 whitespace-nowrap">
                                  {r.kind || '-'}
                                </td>
                                <td
                                  className={`py-2 px-2.5 font-mono-num whitespace-nowrap ${
                                    hl.has('size')
                                      ? 'font-bold text-blue-700 bg-blue-50/50'
                                      : 'text-slate-700'
                                  }`}
                                >
                                  {r.sizeRaw || '-'}
                                </td>
                                <td
                                  className={`py-2 px-2.5 font-mono-num whitespace-nowrap ${
                                    hl.has('colour')
                                      ? 'font-bold text-violet-700 bg-violet-50/50'
                                      : 'text-slate-700'
                                  }`}
                                >
                                  {r.colour || <span className="text-slate-400 italic">(kosong)</span>}
                                </td>
                                <td
                                  className={`py-2 px-2.5 text-right font-mono-num whitespace-nowrap ${
                                    hl.has('cl')
                                      ? 'font-bold text-emerald-700 bg-emerald-50/50'
                                      : 'text-slate-800'
                                  }`}
                                >
                                  {r.cl}
                                </td>
                                <td
                                  className={`py-2 px-2.5 font-mono-num whitespace-nowrap ${
                                    hl.has('termR')
                                      ? 'font-semibold text-blue-800 bg-blue-50/40'
                                      : 'text-slate-600'
                                  }`}
                                >
                                  {r.termR || '-'}
                                  {r.rAc && (
                                    <span className="ml-1 px-1 py-0.2 rounded bg-blue-100 text-blue-700 text-[9px] font-bold">
                                      AC
                                    </span>
                                  )}
                                </td>
                                <td
                                  className={`py-2 px-2.5 font-mono-num whitespace-nowrap ${
                                    hl.has('termF')
                                      ? 'font-semibold text-blue-800 bg-blue-50/40'
                                      : 'text-slate-600'
                                  }`}
                                >
                                  {r.termF || '-'}
                                  {r.fAc && (
                                    <span className="ml-1 px-1 py-0.2 rounded bg-blue-100 text-blue-700 text-[9px] font-bold">
                                      AC
                                    </span>
                                  )}
                                </td>
                                {filteredSection.showSealCols && (
                                  <>
                                    <td
                                      className={`py-2 px-2.5 font-mono-num whitespace-nowrap ${
                                        hl.has('accR')
                                          ? 'font-semibold text-blue-800 bg-blue-50/40'
                                          : 'text-slate-700'
                                      }`}
                                    >
                                      {[r.accR1, r.accR2].filter(Boolean).join(' / ') || '-'}
                                      {r.rAf && (
                                        <span className="ml-1 px-1 py-0.2 rounded bg-emerald-100 text-emerald-700 text-[9px] font-bold">
                                          AF
                                        </span>
                                      )}
                                    </td>
                                    <td
                                      className={`py-2 px-2.5 font-mono-num whitespace-nowrap ${
                                        hl.has('accF')
                                          ? 'font-semibold text-blue-800 bg-blue-50/40'
                                          : 'text-slate-700'
                                      }`}
                                    >
                                      {[r.accF1, r.accF2].filter(Boolean).join(' / ') || '-'}
                                      {r.fAf && (
                                        <span className="ml-1 px-1 py-0.2 rounded bg-emerald-100 text-emerald-700 text-[9px] font-bold">
                                          AF
                                        </span>
                                      )}
                                    </td>
                                  </>
                                )}
                                {filteredSection.showNoteCols && (
                                  <>
                                    <td
                                      className={`py-2 px-2.5 font-mono-num whitespace-nowrap ${
                                        hl.has('noteR')
                                          ? 'font-semibold text-amber-800 bg-amber-50/60'
                                          : 'text-slate-600'
                                      }`}
                                    >
                                      {r.noteR || '-'}
                                    </td>
                                    <td
                                      className={`py-2 px-2.5 font-mono-num whitespace-nowrap ${
                                        hl.has('noteF')
                                          ? 'font-semibold text-amber-800 bg-amber-50/60'
                                          : 'text-slate-600'
                                      }`}
                                    >
                                      {r.noteF || '-'}
                                    </td>
                                  </>
                                )}
                                {filteredSection.showMarkerCols && (
                                  <>
                                    <td className="py-2 px-2.5 font-mono-num font-semibold text-sky-800 bg-sky-50/40 whitespace-nowrap">
                                      {r.markerR || '-'}
                                    </td>
                                    <td className="py-2 px-2.5 font-mono-num font-semibold text-sky-800 bg-sky-50/40 whitespace-nowrap">
                                      {r.markerF || '-'}
                                    </td>
                                  </>
                                )}
                                {filteredSection.showJointCol && (
                                  <td className="py-2 px-2.5 font-mono-num font-semibold text-indigo-700 bg-indigo-50/40 whitespace-nowrap">
                                    {r.jointNo || '-'}
                                  </td>
                                )}
                                {filteredSection.showTwistCol && (
                                  <td className="py-2 px-2.5 font-mono-num font-semibold text-violet-700 bg-violet-50/40 whitespace-nowrap">
                                    {r.twist || '-'}
                                  </td>
                                )}
                                {filteredSection.showShareCol && (
                                  <td className="py-2 px-2.5 text-right font-mono-num font-bold text-emerald-700 bg-emerald-50/40 whitespace-nowrap">
                                    {entry.sharePct !== undefined ? `${entry.sharePct}%` : '-'}
                                  </td>
                                )}
                                <td className="py-2 px-2.5 text-slate-600 bg-slate-50/50 whitespace-nowrap">
                                  {entry.note}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )
              )}

              {/* PART LIST TABLE */}
              {filteredSection.kind === 'PART_LIST' && (
                filteredSection.rows.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 py-10 text-center text-xs text-slate-500">
                    Tidak ada item Part List yang cocok untuk substep ini.
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-200 overflow-hidden">
                    <div className="overflow-x-auto max-h-[52vh]">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="sticky top-0 z-10">
                          <tr className="bg-slate-900 text-white text-[11px] font-semibold">
                            <th className="py-2.5 px-3 text-center w-10">#</th>
                            <th className="py-2.5 px-3">Part Number</th>
                            <th className="py-2.5 px-3">Part Name</th>
                            <th className="py-2.5 px-3 text-right">Qty</th>
                            <th className="py-2.5 px-3">Unit</th>
                            <th className="py-2.5 px-3 text-center">Routing ID</th>
                            <th className="py-2.5 px-3">Desc</th>
                            <th className="py-2.5 px-3 bg-emerald-900">Keterangan</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/70">
                          {filteredSection.rows.map((entry, idx) => (
                            <tr
                              key={`${entry.item.partNumber}-${idx}`}
                              className="hover:bg-emerald-50/30 transition-colors"
                            >
                              <td className="py-2 px-3 text-center font-mono-num text-slate-400">
                                {idx + 1}
                              </td>
                              <td className="py-2 px-3 font-mono-num font-bold text-slate-900 whitespace-nowrap">
                                {entry.item.partNumber || '-'}
                              </td>
                              <td className="py-2 px-3 text-slate-800">{entry.item.partName || '-'}</td>
                              <td className="py-2 px-3 text-right font-mono-num font-bold text-slate-900">
                                {entry.item.qty}
                              </td>
                              <td className="py-2 px-3 text-slate-600">{entry.item.unit || '-'}</td>
                              <td className="py-2 px-3 text-center font-mono-num text-slate-600">
                                {entry.item.routingId || '-'}
                              </td>
                              <td className="py-2 px-3 text-slate-500">{entry.item.desc || '-'}</td>
                              <td className="py-2 px-3 font-medium text-emerald-800 bg-emerald-50/40 whitespace-nowrap">
                                {entry.note}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="bg-slate-100 border-t border-slate-300 font-bold text-xs">
                            <td colSpan={3} className="py-2.5 px-3 text-slate-800">
                              TOTAL ({filteredSection.rows.length} item)
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono-num text-slate-900">
                              {filteredSection.rows
                                .reduce((s, r) => s + (Number(r.item.qty) || 0), 0)
                                .toFixed(2)}
                            </td>
                            <td colSpan={4} />
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                )
              )}

              {/* COT V2 TABLE */}
              {filteredSection.kind === 'COT' && (
                filteredSection.rows.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 py-10 text-center text-xs text-slate-500">
                    Tidak ada baris COT (non-VO) yang cocok untuk substep ini.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredSection.branchStats && filteredSection.branchStats.length > 0 && (
                      <div className="rounded-xl border border-violet-200 bg-violet-50/50 p-3">
                        <div className="text-[11px] font-bold text-violet-900 mb-1.5">
                          Distribusi Titik Cabang (Branch Nodes)
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {filteredSection.branchStats.map((bs) => (
                            <span
                              key={bs.label}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-violet-200 text-[11px] font-mono-num text-violet-900"
                            >
                              <strong>{bs.label}</strong>
                              <span className="text-slate-500">
                                ({bs.appearances}× · {bs.uniquePartners} arah)
                              </span>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    <div className="rounded-xl border border-slate-200 overflow-hidden">
                      <div className="overflow-x-auto max-h-[52vh]">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="sticky top-0 z-10">
                            <tr className="bg-slate-900 text-white text-[11px] font-semibold">
                              <th className="py-2.5 px-2.5 text-center w-10">#</th>
                              <th className="py-2.5 px-2.5">Tube No</th>
                              <th className="py-2.5 px-2.5">Tube Name</th>
                              <th className="py-2.5 px-2.5">Tipe</th>
                              <th className="py-2.5 px-2.5">DIA</th>
                              <th className="py-2.5 px-2.5 text-right">TL (mm)</th>
                              <th className="py-2.5 px-2.5 text-right">Qty</th>
                              <th className="py-2.5 px-2.5">Point / Branch</th>
                              <th className="py-2.5 px-2.5 text-right">Pre (s)</th>
                              <th className="py-2.5 px-2.5 text-right">Insert (s)</th>
                              <th className="py-2.5 px-2.5 text-right">Pt/Br (s)</th>
                              <th className="py-2.5 px-2.5 text-right">Post (s)</th>
                              <th className="py-2.5 px-2.5 text-right bg-violet-900">Total (s)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200/70">
                            {filteredSection.rows.map((r, idx) => {
                              const hm = filteredSection.highlightMode || 'all';
                              return (
                                <tr
                                  key={`${r.row.tubeNo}-${idx}`}
                                  className="hover:bg-violet-50/30 transition-colors"
                                >
                                  <td className="py-2 px-2.5 text-center font-mono-num text-slate-400">
                                    {idx + 1}
                                  </td>
                                  <td className="py-2 px-2.5 font-mono-num font-bold text-slate-900 whitespace-nowrap">
                                    {r.row.tubeNo || '-'}
                                  </td>
                                  <td className="py-2 px-2.5 text-slate-700 whitespace-nowrap">
                                    {r.row.tubeName || r.row.partName || '-'}
                                  </td>
                                  <td className="py-2 px-2.5 whitespace-nowrap">
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                        r.cotKind === 'H-COT'
                                          ? 'bg-amber-100 text-amber-800'
                                          : 'bg-blue-100 text-blue-800'
                                      }`}
                                    >
                                      {r.cotKind}
                                    </span>
                                  </td>
                                  <td className="py-2 px-2.5 font-mono-num font-semibold text-slate-800">
                                    {r.resolvedDia}
                                  </td>
                                  <td className="py-2 px-2.5 text-right font-mono-num text-slate-800">
                                    {r.lengthMm}
                                  </td>
                                  <td className="py-2 px-2.5 text-right font-mono-num text-slate-800">
                                    {r.qty}
                                  </td>
                                  <td className="py-2 px-2.5 whitespace-nowrap">
                                    <div className="flex flex-wrap gap-1">
                                      {r.pointNodes.map((n, ni) => (
                                        <span
                                          key={`p-${ni}`}
                                          className="px-1.5 py-0.2 rounded bg-sky-100 text-sky-800 text-[10px] font-mono-num font-bold"
                                        >
                                          Pt:{n}
                                        </span>
                                      ))}
                                      {r.branchNodes.map((n, ni) => (
                                        <span
                                          key={`b-${ni}`}
                                          className="px-1.5 py-0.2 rounded bg-violet-100 text-violet-800 text-[10px] font-mono-num font-bold"
                                        >
                                          Br:{n}
                                        </span>
                                      ))}
                                      {r.pointNodes.length === 0 && r.branchNodes.length === 0 && (
                                        <span className="text-slate-400">-</span>
                                      )}
                                    </div>
                                  </td>
                                  <td
                                    className={`py-2 px-2.5 text-right font-mono-num ${
                                      hm === 'pre'
                                        ? 'font-bold text-blue-700 bg-blue-50/60'
                                        : 'text-slate-600'
                                    }`}
                                  >
                                    {r.totalPreSec.toFixed(2)}
                                  </td>
                                  <td
                                    className={`py-2 px-2.5 text-right font-mono-num ${
                                      hm === 'insert'
                                        ? 'font-bold text-blue-700 bg-blue-50/60'
                                        : 'text-slate-600'
                                    }`}
                                  >
                                    {r.totalInsertSec.toFixed(2)}
                                  </td>
                                  <td
                                    className={`py-2 px-2.5 text-right font-mono-num ${
                                      hm === 'point' || hm === 'branch'
                                        ? 'font-bold text-violet-700 bg-violet-50/60'
                                        : 'text-slate-600'
                                    }`}
                                  >
                                    {hm === 'point'
                                      ? r.totalPointSec.toFixed(2)
                                      : hm === 'branch'
                                      ? r.totalBranchSec.toFixed(2)
                                      : r.totalUjungSec.toFixed(2)}
                                  </td>
                                  <td
                                    className={`py-2 px-2.5 text-right font-mono-num ${
                                      hm === 'post'
                                        ? 'font-bold text-blue-700 bg-blue-50/60'
                                        : 'text-slate-600'
                                    }`}
                                  >
                                    {r.totalPostSec.toFixed(2)}
                                  </td>
                                  <td className="py-2 px-2.5 text-right font-mono-num font-bold text-violet-800 bg-violet-50/40">
                                    {(r.totalSec + r.totalInsertSec).toFixed(2)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                          <tfoot>
                            <tr className="bg-slate-100 border-t border-slate-300 font-bold text-xs font-mono-num">
                              <td colSpan={5} className="py-2.5 px-2.5 font-sans text-slate-800">
                                TOTAL ({filteredSection.rows.length} baris COT)
                              </td>
                              <td className="py-2.5 px-2.5 text-right">
                                {filteredSection.rows
                                  .reduce((s, r) => s + r.lengthMm * r.qty, 0)
                                  .toFixed(0)}
                              </td>
                              <td className="py-2.5 px-2.5 text-right">
                                {filteredSection.rows.reduce((s, r) => s + r.qty, 0)}
                              </td>
                              <td />
                              <td className="py-2.5 px-2.5 text-right">
                                {filteredSection.rows
                                  .reduce((s, r) => s + r.totalPreSec, 0)
                                  .toFixed(2)}
                              </td>
                              <td className="py-2.5 px-2.5 text-right">
                                {filteredSection.rows
                                  .reduce((s, r) => s + r.totalInsertSec, 0)
                                  .toFixed(2)}
                              </td>
                              <td className="py-2.5 px-2.5 text-right">
                                {filteredSection.rows
                                  .reduce(
                                    (s, r) =>
                                      s +
                                      (filteredSection.highlightMode === 'point'
                                        ? r.totalPointSec
                                        : filteredSection.highlightMode === 'branch'
                                        ? r.totalBranchSec
                                        : r.totalUjungSec),
                                    0
                                  )
                                  .toFixed(2)}
                              </td>
                              <td className="py-2.5 px-2.5 text-right">
                                {filteredSection.rows
                                  .reduce((s, r) => s + r.totalPostSec, 0)
                                  .toFixed(2)}
                              </td>
                              <td className="py-2.5 px-2.5 text-right text-violet-900 bg-violet-100/70">
                                {filteredSection.rows
                                  .reduce((s, r) => s + r.totalSec + r.totalInsertSec, 0)
                                  .toFixed(2)}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    </div>
                  </div>
                )
              )}

              {/* VO (VINYL TUBE) TABLE */}
              {filteredSection.kind === 'VO' && (
                filteredSection.rows.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 py-10 text-center text-xs text-slate-500">
                    Tidak ada baris VO (Vinyl Tube) untuk target Supply proses ini.
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-200 overflow-hidden">
                    <div className="overflow-x-auto max-h-[52vh]">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="sticky top-0 z-10">
                          <tr className="bg-slate-900 text-white text-[11px] font-semibold">
                            <th className="py-2.5 px-3 text-center w-10">#</th>
                            <th className="py-2.5 px-3">Tube No</th>
                            <th className="py-2.5 px-3">Tube Name / Part</th>
                            <th className="py-2.5 px-3">Tipe VO</th>
                            <th className="py-2.5 px-3">Supply</th>
                            <th className="py-2.5 px-3">DIA Matrix</th>
                            <th className="py-2.5 px-3 text-right">Panjang (mm)</th>
                            <th className="py-2.5 px-3">Jenjang</th>
                            <th className="py-2.5 px-3 text-right">Qty</th>
                            <th className="py-2.5 px-3 text-right">Unit (dtk)</th>
                            <th className="py-2.5 px-3 text-right bg-amber-900">Total (dtk)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/70">
                          {filteredSection.rows.map((r, idx) => (
                            <tr
                              key={`${r.row.tubeNo}-${idx}`}
                              className="hover:bg-amber-50/40 transition-colors"
                            >
                              <td className="py-2 px-3 text-center font-mono-num text-slate-400">
                                {idx + 1}
                              </td>
                              <td className="py-2 px-3 font-mono-num font-bold text-slate-900 whitespace-nowrap">
                                {r.row.tubeNo || '-'}
                              </td>
                              <td className="py-2 px-3 text-slate-700 whitespace-nowrap">
                                {r.row.tubeName || r.row.partName || '-'}
                              </td>
                              <td className="py-2 px-3">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                    r.voType === 'VOB'
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-sky-100 text-sky-800'
                                  }`}
                                >
                                  {r.voType}
                                  {r.voType === 'VOB' ? ` (×${r.vobMultiplier.toFixed(2)})` : ''}
                                </span>
                              </td>
                              <td className="py-2 px-3 font-mono-num font-bold text-slate-700">
                                {r.supplyTarget}
                              </td>
                              <td className="py-2 px-3 font-mono-num font-semibold text-slate-800">
                                {r.diaLabel}
                              </td>
                              <td className="py-2 px-3 text-right font-mono-num text-slate-800">
                                {r.lengthMm}
                              </td>
                              <td className="py-2 px-3 font-mono-num text-slate-600 whitespace-nowrap">
                                {r.lenTierLabel}
                              </td>
                              <td className="py-2 px-3 text-right font-mono-num text-slate-800">
                                {r.qty}
                              </td>
                              <td className="py-2 px-3 text-right font-mono-num text-slate-700">
                                {r.unitSec.toFixed(2)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono-num font-bold text-amber-800 bg-amber-50/50">
                                {r.totalSec.toFixed(2)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="bg-slate-100 border-t border-slate-300 font-bold text-xs font-mono-num">
                            <td colSpan={6} className="py-2.5 px-3 font-sans text-slate-800">
                              TOTAL ({filteredSection.rows.length} baris VO)
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              {filteredSection.rows
                                .reduce((s, r) => s + r.lengthMm * r.qty, 0)
                                .toFixed(0)}
                            </td>
                            <td />
                            <td className="py-2.5 px-3 text-right">
                              {filteredSection.rows.reduce((s, r) => s + r.qty, 0)}
                            </td>
                            <td />
                            <td className="py-2.5 px-3 text-right text-amber-900 bg-amber-100/70">
                              {filteredSection.rows
                                .reduce((s, r) => s + r.totalSec, 0)
                                .toFixed(2)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                )
              )}

              {/* SPOT TAPE ANALYSIS SECTION */}
              {filteredSection.kind === 'SPOT_TAPE' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-3">
                      <div className="text-[11px] font-semibold text-emerald-800">
                        Total Tape Non-Black
                      </div>
                      <div className="text-base font-bold font-mono-num text-emerald-900 mt-0.5">
                        {filteredSection.totalMeters.toFixed(3)} m
                      </div>
                    </div>
                    <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-3">
                      <div className="text-[11px] font-semibold text-blue-800">
                        Estimasi Otomatis (÷ 0.2 m)
                      </div>
                      <div className="text-base font-bold font-mono-num text-blue-900 mt-0.5">
                        {filteredSection.autoSpotCount} titik
                      </div>
                    </div>
                    <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-3">
                      <div className="text-[11px] font-semibold text-amber-800">
                        Override Manual
                      </div>
                      <div className="text-base font-bold font-mono-num text-amber-900 mt-0.5">
                        {filteredSection.manualSpotOverride !== undefined
                          ? `${filteredSection.manualSpotOverride} titik (Aktif)`
                          : 'Tidak ada (Pakai Otomatis)'}
                      </div>
                    </div>
                  </div>

                  <div>
                    <h5 className="text-xs font-bold text-emerald-800 mb-1.5">
                      Item Tape yang Dihitung ({filteredSection.matchedItems.length})
                    </h5>
                    {filteredSection.matchedItems.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 py-6 text-center text-xs text-slate-500">
                        Tidak ada item Tape berwarna non-Black di Part List.
                      </div>
                    ) : (
                      <div className="rounded-xl border border-slate-200 overflow-hidden">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-900 text-white text-[11px]">
                              <th className="py-2 px-3">Part Number</th>
                              <th className="py-2 px-3">Part Name</th>
                              <th className="py-2 px-3">Kode Warna</th>
                              <th className="py-2 px-3 text-right">Qty</th>
                              <th className="py-2 px-3 text-right">Meter</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200/70">
                            {filteredSection.matchedItems.map((m, idx) => (
                              <tr key={`${m.partNumber}-${idx}`}>
                                <td className="py-2 px-3 font-mono-num font-bold text-slate-900">
                                  {m.partNumber}
                                </td>
                                <td className="py-2 px-3 text-slate-700">{m.partName}</td>
                                <td className="py-2 px-3">
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-mono-num font-bold text-[10px]">
                                    {m.colorCode}
                                  </span>
                                </td>
                                <td className="py-2 px-3 text-right font-mono-num">
                                  {m.qty} {m.unit}
                                </td>
                                <td className="py-2 px-3 text-right font-mono-num font-bold text-emerald-700">
                                  {m.meters.toFixed(3)} m
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {filteredSection.excludedItems.length > 0 && (
                    <div>
                      <h5 className="text-xs font-bold text-slate-600 mb-1.5">
                        Item Tape yang Dikecualikan ({filteredSection.excludedItems.length})
                      </h5>
                      <div className="rounded-xl border border-slate-200 overflow-hidden">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-200 text-slate-700 text-[11px]">
                              <th className="py-2 px-3">Part Number</th>
                              <th className="py-2 px-3">Part Name</th>
                              <th className="py-2 px-3 text-right">Qty</th>
                              <th className="py-2 px-3">Alasan Dikecualikan</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200/70">
                            {filteredSection.excludedItems.map((ex, idx) => (
                              <tr key={`${ex.partNumber}-${idx}`} className="text-slate-500">
                                <td className="py-2 px-3 font-mono-num">{ex.partNumber}</td>
                                <td className="py-2 px-3">{ex.partName}</td>
                                <td className="py-2 px-3 text-right font-mono-num">
                                  {ex.qty} {ex.unit}
                                </td>
                                <td className="py-2 px-3">{ex.reason}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-slate-500">
            Data yang ditampilkan sudah difilter sesuai aturan perhitungan aktif ({bundle.variant.toUpperCase()}).
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer transition-colors"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
