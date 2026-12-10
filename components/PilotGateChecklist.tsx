'use client';

import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  Circle,
  Clock,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  ExternalLink,
  AlertCircle,
} from 'lucide-react';

export type GateStatus = 'pending' | 'in_progress' | 'passed';

export interface GateItem {
  id: string;
  title: string;
  target: string;
  baselineNote: string;
  why: string;
  status: GateStatus;
  evidenceNote: string;
  evidenceUrl: string;
  approverName: string;
  updatedAt: string | null;
}

const STORAGE_KEY = 'openkm_pilot_gates_v1';

const INITIAL_GATES: GateItem[] = [
  {
    id: 'g-1',
    title: 'Zero Punctures Downtime',
    target: '0 punctures over 30 days',
    baselineNote: 'Awaiting 30-day pilot inspection across 5 Tannus Airless 20x2.0 bikes.',
    why: 'Confirms airless tire spec eliminates roadside tube downtime.',
    status: 'in_progress',
    evidenceNote: '',
    evidenceUrl: '',
    approverName: '',
    updatedAt: null,
  },
  {
    id: 'g-2',
    title: 'Bike Fleet Circulation',
    target: '> 90% available hours in motion',
    baselineNote: 'Pending weekday circulation telemetry from shared Sixty60 and commuter shifts.',
    why: 'Validates daytime commercial + peak commuter turnover.',
    status: 'pending',
    evidenceNote: '',
    evidenceUrl: '',
    approverName: '',
    updatedAt: null,
  },
  {
    id: 'g-3',
    title: 'MyCiTi Feeder Uplift',
    target: 'Measurable tap-on increase (>4%) at paired station',
    baselineNote: 'Pending 14-day pre-pilot vs pilot tap-on comparison within 500m catchment.',
    why: 'Measures direct feeder ridership uplift at trunk rank.',
    status: 'pending',
    evidenceNote: '',
    evidenceUrl: '',
    approverName: '',
    updatedAt: null,
  },
  {
    id: 'g-4',
    title: 'Checkers Sixty60 Uptime & Theft',
    target: 'Zero battery theft incidents; <18 min battery turnaround',
    baselineNote: 'Pending cabinet swap-cycle logs and site security audit.',
    why: 'Verifies locked steel cabinet thermal cutoff and rider turnaround.',
    status: 'pending',
    evidenceNote: '',
    evidenceUrl: '',
    approverName: '',
    updatedAt: null,
  },
  {
    id: 'g-5',
    title: 'Side-Road Rejuvenation Fund',
    target: 'First 50m of potholes patched from shared savings',
    baselineNote: 'Pending municipal work-order sign-off and GPS repair verification.',
    why: 'Documents visible local road repair co-benefit.',
    status: 'pending',
    evidenceNote: '',
    evidenceUrl: '',
    approverName: '',
    updatedAt: null,
  },
];

function isSafeHttpUrl(raw: string): boolean {
  if (!raw.trim()) return true;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isValidGateArray(data: unknown): data is GateItem[] {
  if (!Array.isArray(data) || data.length === 0) return false;
  return data.every(
    (item) =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as GateItem).id === 'string' &&
      typeof (item as GateItem).title === 'string' &&
      ['pending', 'in_progress', 'passed'].includes((item as GateItem).status)
  );
}

export default function PilotGateChecklist() {
  const [gates, setGates] = useState<GateItem[]>(INITIAL_GATES);
  const [expandedId, setExpandedId] = useState<string | null>('g-1');
  const [draftEvidence, setDraftEvidence] = useState<Record<string, { note: string; url: string; approver: string }>>({});
  const [validationError, setValidationError] = useState<Record<string, string>>({});
  const [hasLoadedStorage, setHasLoadedStorage] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (isValidGateArray(parsed)) {
          setGates(parsed);
        }
      }
    } catch {
      // Fall back to clean pending/in_progress defaults if storage is unreadable
    } finally {
      setHasLoadedStorage(true);
    }
  }, []);

  useEffect(() => {
    if (!hasLoadedStorage) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(gates));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [gates, hasLoadedStorage]);

  const getDraft = (gate: GateItem) => {
    return (
      draftEvidence[gate.id] || {
        note: gate.evidenceNote,
        url: gate.evidenceUrl,
        approver: gate.approverName,
      }
    );
  };

  const updateDraft = (id: string, field: 'note' | 'url' | 'approver', value: string, gate: GateItem) => {
    const current = getDraft(gate);
    setDraftEvidence((prev) => ({
      ...prev,
      [id]: {
        ...current,
        [field]: value,
      },
    }));
    if (validationError[id]) {
      setValidationError((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  };

  const handleSaveGate = (gate: GateItem, targetStatus: GateStatus) => {
    const draft = getDraft(gate);
    const trimmedNote = draft.note.trim();
    const trimmedUrl = draft.url.trim();
    const trimmedApprover = draft.approver.trim();

    if (trimmedUrl && !isSafeHttpUrl(trimmedUrl)) {
      setValidationError((prev) => ({
        ...prev,
        [gate.id]: 'Reference URL must start with https:// or http://',
      }));
      return;
    }

    if (targetStatus === 'passed' && (!trimmedNote || !trimmedApprover)) {
      setValidationError((prev) => ({
        ...prev,
        [gate.id]: 'Provide both an evidence summary and an approver name/role before marking as passed.',
      }));
      return;
    }

    setGates((prev) =>
      prev.map((item) =>
        item.id === gate.id
          ? {
              ...item,
              status: targetStatus,
              evidenceNote: trimmedNote,
              evidenceUrl: trimmedUrl,
              approverName: trimmedApprover,
              updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
            }
          : item
      )
    );
  };

  const handleResetSingle = (gate: GateItem) => {
    const base = INITIAL_GATES.find((g) => g.id === gate.id) || gate;
    setGates((prev) => prev.map((item) => (item.id === gate.id ? { ...base } : item)));
    setDraftEvidence((prev) => {
      const next = { ...prev };
      delete next[gate.id];
      return next;
    });
    setValidationError((prev) => {
      const next = { ...prev };
      delete next[gate.id];
      return next;
    });
  };

  const handleResetAll = () => {
    setGates(INITIAL_GATES);
    setDraftEvidence({});
    setValidationError({});
  };

  const passedCount = gates.filter((g) => g.status === 'passed').length;
  const inProgressCount = gates.filter((g) => g.status === 'in_progress').length;

  return (
    <div className="rounded-xl border border-[#e2e8f0] bg-white p-5 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f1f5f9] pb-4 mb-5">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#005C99]" />
            <h3 className="text-[16px] font-bold text-[#0f172a]">Pilot Gate &amp; Go/No-Go Evaluation</h3>
          </div>
          <p className="text-[12px] text-[#64748b] mt-1">
            Gates start unverified and require logged evidence plus reviewer sign-off before unlocking Hubs 2 &amp; 3.
          </p>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-[12px] font-mono tabular-nums text-[#334155]">
            <span className="font-bold text-[#0f172a]">{passedCount}/{gates.length}</span> verified
            <span className="mx-2 text-[#cbd5e1]" aria-hidden="true">·</span>
            <span>{inProgressCount} in progress</span>
          </div>
          <button
            type="button"
            onClick={handleResetAll}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#cbd5e1] bg-[#f8fafc] hover:bg-[#f1f5f9] text-[12px] font-medium text-[#334155] cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset All
          </button>
        </div>
      </div>

      <div className="divide-y divide-[#e2e8f0] border border-[#e2e8f0] rounded-xl overflow-hidden">
        {gates.map((g) => {
          const isExpanded = expandedId === g.id;
          const draft = getDraft(g);
          const errorMsg = validationError[g.id];

          return (
            <div
              key={g.id}
              className={`transition-colors ${
                g.status === 'passed'
                  ? 'bg-[#f0fdf4]/60'
                  : g.status === 'in_progress'
                  ? 'bg-[#fffbeb]/50'
                  : 'bg-white'
              }`}
            >
              <button
                type="button"
                onClick={() => setExpandedId(isExpanded ? null : g.id)}
                className="w-full text-left p-4 flex items-start justify-between gap-4 hover:bg-[#f8fafc]/80 transition-colors cursor-pointer"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="mt-0.5 shrink-0">
                    {g.status === 'passed' ? (
                      <CheckCircle2 className="w-5 h-5 text-[#16a34a]" />
                    ) : g.status === 'in_progress' ? (
                      <Clock className="w-5 h-5 text-[#d97706]" />
                    ) : (
                      <Circle className="w-5 h-5 text-[#94a3b8]" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[13px]">
                      <span className="font-bold text-[#0f172a]">{g.title}</span>
                      <span className="text-[#cbd5e1]" aria-hidden="true">·</span>
                      <span
                        className={`font-mono text-[11px] font-semibold ${
                          g.status === 'passed'
                            ? 'text-[#15803d]'
                            : g.status === 'in_progress'
                            ? 'text-[#b45309]'
                            : 'text-[#64748b]'
                        }`}
                      >
                        {g.status === 'passed'
                          ? 'Verified & Passed'
                          : g.status === 'in_progress'
                          ? 'In Progress'
                          : 'Pending Verification'}
                      </span>
                    </div>
                    <div className="text-[12px] text-[#334155] mt-1">
                      <span className="font-semibold text-[#005C99]">Target:</span> {g.target}
                    </div>
                    <div className="text-[12px] text-[#64748b] mt-0.5">
                      {g.evidenceNote ? (
                        <>
                          <span className="font-semibold text-[#334155]">Evidence:</span> {g.evidenceNote}
                          {g.approverName && (
                            <>
                              <span className="mx-1.5 text-[#cbd5e1]" aria-hidden="true">·</span>
                              <span>Signed off by {g.approverName}</span>
                            </>
                          )}
                          {g.updatedAt && (
                            <>
                              <span className="mx-1.5 text-[#cbd5e1]" aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">{g.updatedAt}</span>
                            </>
                          )}
                        </>
                      ) : (
                        g.baselineNote
                      )}
                    </div>
                  </div>
                </div>

                <div className="shrink-0 text-[#64748b] mt-1">
                  {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </div>
              </button>

              {isExpanded && (
                <div className="px-4 pb-4 pt-2 border-t border-[#f1f5f9] bg-white space-y-3">
                  <div className="text-[12px] text-[#475569]">
                    <span className="font-semibold text-[#0f172a]">Audit Rationale:</span> {g.why}
                  </div>

                  {errorMsg && (
                    <div className="px-3 py-2 rounded-lg bg-[#fef2f2] border border-[#fecaca] text-[#991b1b] text-[12px] flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 text-[#dc2626]" />
                      <span>{errorMsg}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[12px]">
                    <div className="md:col-span-1">
                      <label className="block font-mono text-[11px] text-[#475569] mb-1">
                        Approver Name / Role <span className="text-[#dc2626]">*</span>
                      </label>
                      <input
                        type="text"
                        value={draft.approver}
                        onChange={(e) => updateDraft(g.id, 'approver', e.target.value, g)}
                        placeholder="e.g. Ops Lead · Gordon's Bay"
                        className="w-full px-3 py-2 rounded-lg border border-[#cbd5e1] bg-[#f8fafc] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#005C99]/30 text-[#0f172a]"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block font-mono text-[11px] text-[#475569] mb-1">
                        Source / Reference URL (optional, https://)
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="url"
                          value={draft.url}
                          onChange={(e) => updateDraft(g.id, 'url', e.target.value, g)}
                          placeholder="https://..."
                          className="w-full px-3 py-2 rounded-lg border border-[#cbd5e1] bg-[#f8fafc] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#005C99]/30 text-[#0f172a]"
                        />
                        {g.evidenceUrl && isSafeHttpUrl(g.evidenceUrl) && (
                          <a
                            href={g.evidenceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#cbd5e1] text-[11px] font-medium text-[#005C99] hover:bg-[#f8fafc] shrink-0"
                          >
                            Open <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="text-[12px]">
                    <label className="block font-mono text-[11px] text-[#475569] mb-1">
                      Evidence / Measurement Summary <span className="text-[#dc2626]">*</span>
                    </label>
                    <textarea
                      rows={2}
                      value={draft.note}
                      onChange={(e) => updateDraft(g.id, 'note', e.target.value, g)}
                      placeholder="Document observed metrics, inspection date, or audit sample ID..."
                      className="w-full px-3 py-2 rounded-lg border border-[#cbd5e1] bg-[#f8fafc] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#005C99]/30 text-[#0f172a]"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleResetSingle(g)}
                      className="text-[12px] font-medium text-[#64748b] hover:text-[#0f172a] underline cursor-pointer"
                    >
                      Reset this gate
                    </button>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSaveGate(g, 'in_progress')}
                        className="px-3.5 py-2 rounded-lg border border-[#cbd5e1] bg-[#f8fafc] hover:bg-[#f1f5f9] text-[#334155] text-[12px] font-medium cursor-pointer whitespace-nowrap"
                      >
                        Save as In Progress
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveGate(g, 'passed')}
                        className="px-4 py-2 rounded-lg bg-[#005C99] hover:bg-[#00487a] text-white text-[12px] font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Approve &amp; Mark Passed
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
