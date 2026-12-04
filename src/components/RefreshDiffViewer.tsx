import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Layers,
  Search,
} from 'lucide-react';
import { getAllowanceModeLabel } from '../engine/umhCalculator';
import { AssyRefreshDiff, ProcessDiff, ProcessId } from '../types/umh';

interface RefreshDiffViewerProps {
  diffs: AssyRefreshDiff[];
  processedCount: number;
  /** Optional legacy props kept optional for backward compatibility */
  expandedAssyIds?: Set<string>;
  onToggleAssy?: (assyId: string) => void;
}

export function formatDeltaSec(val: number, digits = 3): string {
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(digits)} s`;
}

export function formatDeltaHour(valSec: number, digits = 4): string {
  const hrs = valSec / 3600;
  const sign = hrs > 0 ? '+' : '';
  return `${sign}${hrs.toFixed(digits)} j`;
}

export function ProcessDiffTableCard({ proc }: { proc: ProcessDiff }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
      <div className="px-4 py-3 bg-slate-50/90 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-bold text-slate-900">
          <span className="font-mono-num text-[#1E3A8A] mr-1.5">#{proc.processId}</span>
          {proc.processName}
          {proc.jpName && (
            <span className="ml-1.5 font-normal text-slate-500">({proc.jpName})</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono-num">
          <span>
            <span className="text-slate-500">Base: </span>
            <span className="text-slate-500">{proc.beforeBaseSec.toFixed(3)}s</span>
            <span className="mx-1 text-slate-400">→</span>
            <strong className="text-slate-900">{proc.afterBaseSec.toFixed(3)}s</strong>{' '}
            <span
              className={`font-bold ${
                proc.deltaBaseSec >= 0 ? 'text-[#047857]' : 'text-red-600'
              }`}
            >
              ({formatDeltaSec(proc.deltaBaseSec)})
            </span>
          </span>
          <span>
            <span className="text-slate-500">Allow: </span>
            <span className="text-slate-500">{proc.beforeAllowSec.toFixed(3)}s</span>
            <span className="mx-1 text-slate-400">→</span>
            <strong className="text-slate-900">{proc.afterAllowSec.toFixed(3)}s</strong>{' '}
            <span
              className={`font-bold ${
                proc.deltaAllowSec >= 0 ? 'text-[#047857]' : 'text-red-600'
              }`}
            >
              ({formatDeltaSec(proc.deltaAllowSec)})
            </span>
          </span>
        </div>
      </div>

      {proc.subStepDiffs.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[11px] min-w-[680px]">
            <thead>
              <tr className="bg-slate-900 text-white font-semibold">
                <th className="py-2.5 px-3">Tahapan</th>
                <th className="py-2.5 px-3">Sub-Step Terdampak</th>
                <th className="py-2.5 px-3 text-right">Base Before</th>
                <th className="py-2.5 px-3 text-right">Base After</th>
                <th className="py-2.5 px-3 text-right">Selisih Base</th>
                <th className="py-2.5 px-3 text-right bg-[#064E3B]">Allow Before</th>
                <th className="py-2.5 px-3 text-right bg-[#064E3B]">Allow After</th>
                <th className="py-2.5 px-3 text-right bg-[#064E3B]">Selisih Allow</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {proc.subStepDiffs.map((sub) => (
                <tr key={sub.key} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-2.5 px-3 font-semibold text-[#1E3A8A] whitespace-nowrap">
                    {sub.stage}
                  </td>
                  <td className="py-2.5 px-3 text-slate-800">{sub.name}</td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-500">
                    {sub.beforeBaseSec.toFixed(3)}s
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-slate-900">
                    {sub.afterBaseSec.toFixed(3)}s
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-mono-num font-bold ${
                      sub.deltaBaseSec >= 0 ? 'text-[#047857]' : 'text-red-600'
                    }`}
                  >
                    {formatDeltaSec(sub.deltaBaseSec)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-500 bg-emerald-50/30">
                    {sub.beforeAllowSec.toFixed(3)}s
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-slate-900 bg-emerald-50/30">
                    {sub.afterAllowSec.toFixed(3)}s
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-mono-num font-bold bg-emerald-50/30 ${
                      sub.deltaAllowSec >= 0 ? 'text-[#047857]' : 'text-red-600'
                    }`}
                  >
                    {formatDeltaSec(sub.deltaAllowSec)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="px-4 py-3 text-xs text-slate-500">
          Perubahan terjadi pada total proses / faktor allowance tanpa perubahan rincian sub-step.
        </div>
      )}
    </div>
  );
}

export function RefreshDiffViewer({
  diffs,
  processedCount,
}: RefreshDiffViewerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAssyId, setSelectedAssyId] = useState<string | null>(
    () => diffs[0]?.assyId ?? null
  );
  const [selectedProcessId, setSelectedProcessId] = useState<ProcessId | 'all'>('all');

  useEffect(() => {
    setSelectedAssyId(diffs[0]?.assyId ?? null);
    setSelectedProcessId('all');
    setSearchQuery('');
  }, [diffs]);

  const filteredDiffs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return diffs;
    return diffs.filter(
      (d) =>
        d.assyNo.toLowerCase().includes(q) ||
        (d.customer || '').toLowerCase().includes(q)
    );
  }, [diffs, searchQuery]);

  const selectedAssy = useMemo(() => {
    if (filteredDiffs.length === 0) return null;
    return filteredDiffs.find((d) => d.assyId === selectedAssyId) ?? filteredDiffs[0];
  }, [filteredDiffs, selectedAssyId]);

  const selectedAssyIdx = useMemo(
    () =>
      selectedAssy
        ? filteredDiffs.findIndex((d) => d.assyId === selectedAssy.assyId)
        : -1,
    [filteredDiffs, selectedAssy]
  );

  const visibleProcesses = useMemo(() => {
    if (!selectedAssy) return [];
    if (selectedProcessId === 'all') return selectedAssy.processDiffs;
    const match = selectedAssy.processDiffs.filter(
      (p) => p.processId === selectedProcessId
    );
    return match.length > 0 ? match : selectedAssy.processDiffs;
  }, [selectedAssy, selectedProcessId]);

  if (diffs.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 bg-[#f8fafc]">
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2 max-w-md">
          <p className="text-sm font-bold text-slate-900">
            Tidak Ada Assy yang Terdampak Perubahan
          </p>
          <p className="text-xs text-slate-500 leading-relaxed">
            Seluruh {processedCount} Assy yang dipilih menghasilkan nilai Base Cycle dan Standard
            UMH yang identik dengan data sebelumnya. Database Assy tidak mengalami perubahan.
          </p>
        </div>
      </div>
    );
  }

  const prevAssy = selectedAssyIdx > 0 ? filteredDiffs[selectedAssyIdx - 1] : null;
  const nextAssy =
    selectedAssyIdx >= 0 && selectedAssyIdx < filteredDiffs.length - 1
      ? filteredDiffs[selectedAssyIdx + 1]
      : null;

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row bg-[#f8fafc]">
      {/* Left Sidebar: Affected Assy & Step Navigation */}
      <aside className="w-full lg:w-80 xl:w-84 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 bg-white flex flex-col max-h-64 lg:max-h-none">
        <div className="px-3.5 py-3 border-b border-slate-200 space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Assy Terdampak
            </span>
            <span className="px-2 py-0.5 rounded-md bg-blue-50 text-[#1E3A8A] border border-blue-200 text-[11px] font-bold font-mono-num">
              {diffs.length} Assy
            </span>
          </div>
          {diffs.length > 4 && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari Assy No / Customer..."
                className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20"
              />
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {filteredDiffs.length === 0 ? (
            <div className="p-5 text-center text-xs text-slate-500">
              Assy tidak ditemukan.
            </div>
          ) : (
            filteredDiffs.map((assy, idx) => {
              const isSelected = selectedAssy?.assyId === assy.assyId;
              return (
                <div key={assy.assyId}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedAssyId(assy.assyId);
                      setSelectedProcessId('all');
                    }}
                    className={`w-full text-left px-3.5 py-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50/80 border-l-3 border-l-[#1E3A8A]'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-mono-num text-slate-400">
                            {idx + 1}.
                          </span>
                          <span className="text-xs font-bold font-mono-num text-slate-900 truncate">
                            {assy.assyNo}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          {assy.customer || '-'} · {assy.processDiffs.length} proses
                        </div>
                      </div>
                      <span
                        className={`shrink-0 text-[11px] font-bold font-mono-num px-1.5 py-0.5 rounded-md ${
                          assy.deltaAllowSec >= 0
                            ? 'bg-emerald-50 text-[#047857]'
                            : 'bg-red-50 text-red-600'
                        }`}
                      >
                        {formatDeltaSec(assy.deltaAllowSec, 2)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono-num text-slate-500">
                      <span>Allow: {assy.beforeAllowSec.toFixed(2)}s</span>
                      <span>→ {assy.afterAllowSec.toFixed(2)}s</span>
                    </div>
                  </button>

                  {/* Process Step Sub-Navigation under the selected Assy */}
                  {isSelected && assy.processDiffs.length > 0 && (
                    <div className="bg-slate-50/90 border-t border-slate-100 px-3 py-2 space-y-1">
                      <button
                        type="button"
                        onClick={() => setSelectedProcessId('all')}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                          selectedProcessId === 'all'
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:bg-slate-200/70'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Layers className="w-3 h-3" />
                          Semua Proses Terdampak
                        </span>
                        <span className="font-mono-num text-[10px] opacity-80">
                          {assy.processDiffs.length}
                        </span>
                      </button>

                      {assy.processDiffs.map((proc) => {
                        const isProcActive = selectedProcessId === proc.processId;
                        return (
                          <button
                            key={proc.processId}
                            type="button"
                            onClick={() => setSelectedProcessId(proc.processId)}
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[11px] transition-colors cursor-pointer ${
                              isProcActive
                                ? 'bg-[#1E3A8A] text-white font-semibold'
                                : 'text-slate-700 hover:bg-slate-200/60'
                            }`}
                          >
                            <span className="truncate">
                              <span className="font-mono-num mr-1">#{proc.processId}</span>
                              {proc.processName}
                            </span>
                            <span
                              className={`shrink-0 font-mono-num text-[10px] font-bold ${
                                isProcActive
                                  ? 'text-blue-100'
                                  : proc.deltaAllowSec >= 0
                                  ? 'text-[#047857]'
                                  : 'text-red-600'
                              }`}
                            >
                              {formatDeltaSec(proc.deltaAllowSec, 2)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Main Panel: Selected Assy Summary + Process/Sub-Step Diff Tables */}
      <section className="flex-1 min-w-0 overflow-y-auto p-5 space-y-4">
        {selectedAssy && (
          <>
            {/* Selected Assy Overview Card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4 shadow-2xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-[#1E3A8A]">
                      {selectedAssy.customer || '-'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{getAllowanceModeLabel(selectedAssy.allowanceMode, 'short')}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">
                      {selectedAssy.processDiffs.length} proses terdampak
                    </span>
                  </div>
                  <h3 className="text-base sm:text-lg font-bold font-mono-num text-slate-900 mt-0.5 truncate">
                    {selectedAssy.assyNo}
                  </h3>
                </div>

                {filteredDiffs.length > 1 && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] font-mono-num text-slate-500 mr-1">
                      {selectedAssyIdx + 1} / {filteredDiffs.length}
                    </span>
                    <button
                      type="button"
                      disabled={!prevAssy}
                      onClick={() => {
                        if (prevAssy) {
                          setSelectedAssyId(prevAssy.assyId);
                          setSelectedProcessId('all');
                        }
                      }}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      title="Assy sebelumnya"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={!nextAssy}
                      onClick={() => {
                        if (nextAssy) {
                          setSelectedAssyId(nextAssy.assyId);
                          setSelectedProcessId('all');
                        }
                      }}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      title="Assy berikutnya"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {/* Before -> After KPI Comparison Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-slate-100 font-mono-num">
                <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5">
                  <div className="text-[11px] font-sans font-semibold text-slate-500">
                    Base Cycle (Sebelum → Sesudah)
                  </div>
                  <div className="mt-1 flex flex-wrap items-baseline gap-2">
                    <span className="text-xs text-slate-500">
                      {selectedAssy.beforeBaseSec.toFixed(3)}s
                    </span>
                    <span className="text-slate-400">→</span>
                    <span className="text-sm font-bold text-slate-900">
                      {selectedAssy.afterBaseSec.toFixed(3)}s
                    </span>
                    <span
                      className={`text-xs font-bold ${
                        selectedAssy.deltaBaseSec >= 0 ? 'text-[#047857]' : 'text-red-600'
                      }`}
                    >
                      ({formatDeltaSec(selectedAssy.deltaBaseSec)} ·{' '}
                      {formatDeltaHour(selectedAssy.deltaBaseSec)})
                    </span>
                  </div>
                </div>

                <div className="rounded-xl bg-emerald-50/60 border border-emerald-200 p-3.5">
                  <div className="text-[11px] font-sans font-semibold text-emerald-800">
                    Standard Allow UMH (Sebelum → Sesudah)
                  </div>
                  <div className="mt-1 flex flex-wrap items-baseline gap-2">
                    <span className="text-xs text-slate-500">
                      {selectedAssy.beforeAllowSec.toFixed(3)}s
                    </span>
                    <span className="text-slate-400">→</span>
                    <span className="text-sm font-bold text-slate-900">
                      {selectedAssy.afterAllowSec.toFixed(3)}s
                    </span>
                    <span
                      className={`text-xs font-bold ${
                        selectedAssy.deltaAllowSec >= 0 ? 'text-[#047857]' : 'text-red-600'
                      }`}
                    >
                      ({formatDeltaSec(selectedAssy.deltaAllowSec)} ·{' '}
                      {formatDeltaHour(selectedAssy.deltaAllowSec)})
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Process & Sub-Step Tables */}
            <div className="space-y-4">
              {visibleProcesses.map((proc) => (
                <ProcessDiffTableCard key={proc.processId} proc={proc} />
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
