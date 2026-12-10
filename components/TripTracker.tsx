'use client';

import React, { useState, useEffect } from 'react';
import {
  Play,
  Square,
  Download,
  Trash2,
  Shield,
  Plus,
  Check,
  Cloud,
  RotateCcw,
  AlertCircle,
} from 'lucide-react';
import { TransportMethod, calculateCostKm, BASELINE_DIESEL } from './CostCalculator';

export type TripSource = 'simulated_gps' | 'manual' | 'sample';

export interface TripRecord {
  id: string;
  timestamp: string;
  distance_km: number;
  method: TransportMethod;
  cost_zar: number;
  fuel_index: number;
  duration_sec: number;
  anonymous_device_hash: string;
  source?: TripSource;
}

const TRIPS_STORAGE_KEY = 'openkm_trips_v1';

const SAMPLE_TRIPS: TripRecord[] = [
  {
    id: 'tr-001',
    timestamp: '2025-02-16 07:15',
    distance_km: 2.3,
    method: 'e-bike',
    cost_zar: 4.95,
    fuel_index: 1.088,
    duration_sec: 420,
    anonymous_device_hash: '8f4a9b...c21e',
    source: 'sample',
  },
  {
    id: 'tr-002',
    timestamp: '2025-02-16 08:30',
    distance_km: 1.8,
    method: 'myciti',
    cost_zar: 3.23,
    fuel_index: 1.088,
    duration_sec: 310,
    anonymous_device_hash: '8f4a9b...c21e',
    source: 'sample',
  },
  {
    id: 'tr-003',
    timestamp: '2025-02-16 12:45',
    distance_km: 3.5,
    method: 'taxi',
    cost_zar: 9.64,
    fuel_index: 1.088,
    duration_sec: 640,
    anonymous_device_hash: '8f4a9b...c21e',
    source: 'sample',
  },
  {
    id: 'tr-004',
    timestamp: '2025-02-16 17:20',
    distance_km: 2.1,
    method: 'e-bike',
    cost_zar: 4.52,
    fuel_index: 1.088,
    duration_sec: 380,
    anonymous_device_hash: '8f4a9b...c21e',
    source: 'sample',
  },
];

function isValidTripArray(data: unknown): data is TripRecord[] {
  if (!Array.isArray(data)) return false;
  return data.every(
    (item) =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as TripRecord).id === 'string' &&
      typeof (item as TripRecord).timestamp === 'string' &&
      typeof (item as TripRecord).distance_km === 'number' &&
      typeof (item as TripRecord).cost_zar === 'number'
  );
}

interface GoogleDriveWindow {
  google?: {
    accounts?: {
      oauth2?: {
        initTokenClient: (config: {
          client_id: string;
          scope: string;
          callback: (response: { error?: string; access_token?: string }) => void;
          error_callback?: () => void;
        }) => { requestAccessToken: (opts?: { prompt?: string }) => void };
        revoke?: (token: string, done: () => void) => void;
      };
    };
  };
}

export default function TripTracker() {
  const [trips, setTrips] = useState<TripRecord[]>(SAMPLE_TRIPS);
  const [hasLoadedStorage, setHasLoadedStorage] = useState<boolean>(false);
  const [isTracking, setIsTracking] = useState<boolean>(false);
  const [activeSeconds, setActiveSeconds] = useState<number>(0);
  const [activeDistance, setActiveDistance] = useState<number>(0.0);
  const [selectedMethod, setSelectedMethod] = useState<TransportMethod>('e-bike');
  const [referenceDiesel, setReferenceDiesel] = useState<number>(23.40);
  const [toastMessage, setToastMessage] = useState<{ type: 'info' | 'error'; text: string } | null>(null);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [confirmingDriveSync, setConfirmingDriveSync] = useState<boolean>(false);

  // Load persisted trips from browser localStorage
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(TRIPS_STORAGE_KEY);
      if (stored !== null) {
        const parsed = JSON.parse(stored);
        if (isValidTripArray(parsed)) {
          setTrips(parsed);
        }
      }
    } catch {
      // Retain sample defaults if storage cannot be parsed
    } finally {
      setHasLoadedStorage(true);
    }
  }, []);

  // Persist trip changes to browser localStorage
  useEffect(() => {
    if (!hasLoadedStorage) return;
    try {
      window.localStorage.setItem(TRIPS_STORAGE_KEY, JSON.stringify(trips));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [trips, hasLoadedStorage]);

  // Fetch reference diesel baseline for trip valuation
  useEffect(() => {
    async function loadReferenceFuel() {
      try {
        const res = await fetch('/api/fuel');
        if (res.ok) {
          const data = await res.json();
          if (typeof data.current_diesel === 'number' && data.current_diesel > 0) {
            setReferenceDiesel(data.current_diesel);
          }
        }
      } catch {
        // Keep baseline default
      }
    }
    loadReferenceFuel();
  }, []);

  // Simulated GPS accumulation timer while tracking is active
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | null = null;
    if (isTracking) {
      interval = setInterval(() => {
        setActiveSeconds((prev) => prev + 1);
        const speedKmh = selectedMethod === 'walk' ? 4.5 : selectedMethod === 'e-bike' ? 18 : 26;
        const kmPerSec = speedKmh / 3600;
        setActiveDistance((prev) => +(prev + kmPerSec).toFixed(3));
      }, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isTracking, selectedMethod]);

  const showToast = (text: string, type: 'info' | 'error' = 'info', duration = 3500) => {
    setToastMessage({ type, text });
    setTimeout(() => {
      setToastMessage((prev) => (prev?.text === text ? null : prev));
    }, duration);
  };

  const handleStartTracking = () => {
    setActiveSeconds(0);
    setActiveDistance(0.0);
    setIsTracking(true);
    showToast('Simulated GPS trip recording started (saves to browser localStorage).');
  };

  const handleStopTracking = () => {
    setIsTracking(false);
    if (activeDistance < 0.1 && activeSeconds < 2) {
      showToast('Trip too short to record (<0.1 km).', 'error');
      return;
    }

    const recordedDistance = Math.max(0.1, +activeDistance.toFixed(2));
    const calc = calculateCostKm({
      distance_km: recordedDistance,
      method: selectedMethod,
      current_diesel: referenceDiesel,
      availability: 1.0,
    });

    const now = new Date();
    const timeStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    const newTrip: TripRecord = {
      id: `tr-${Date.now().toString().slice(-4)}`,
      timestamp: timeStr,
      distance_km: recordedDistance,
      method: selectedMethod,
      cost_zar: calc.totalCost,
      fuel_index: +(referenceDiesel / BASELINE_DIESEL).toFixed(3),
      duration_sec: activeSeconds,
      anonymous_device_hash: '8f4a9b...c21e',
      source: 'simulated_gps',
    };

    setTrips((prev) => [newTrip, ...prev]);
    showToast(`Saved ${newTrip.distance_km} km trip (${selectedMethod}) to browser localStorage.`);
  };

  const handleAddManualTrip = () => {
    const defaultKm = selectedMethod === 'walk' ? 1.2 : 2.5;
    const calc = calculateCostKm({
      distance_km: defaultKm,
      method: selectedMethod,
      current_diesel: referenceDiesel,
      availability: 1.0,
    });

    const now = new Date();
    const timeStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    const newTrip: TripRecord = {
      id: `tr-${Date.now().toString().slice(-4)}`,
      timestamp: timeStr,
      distance_km: defaultKm,
      method: selectedMethod,
      cost_zar: calc.totalCost,
      fuel_index: +(referenceDiesel / BASELINE_DIESEL).toFixed(3),
      duration_sec: Math.round(defaultKm * 180),
      anonymous_device_hash: '8f4a9b...c21e',
      source: 'manual',
    };

    setTrips((prev) => [newTrip, ...prev]);
    showToast(`Logged ${defaultKm} km manual trip to browser localStorage.`);
  };

  const buildCsvContent = () => {
    const headers = 'trip_id,timestamp,distance_km,method,cost_zar,fuel_index,duration_sec,anonymous_hash,source\n';
    const rows = trips
      .map(
        (t) =>
          `${t.id},"${t.timestamp}",${t.distance_km},${t.method},${t.cost_zar},${t.fuel_index},${t.duration_sec},${t.anonymous_device_hash},${t.source || 'sample'}`
      )
      .join('\n');
    return headers + rows;
  };

  const handleExportCSV = () => {
    const csvContent = buildCsvContent();
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `openkm_trips_export_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast('CSV export generated and downloaded.');
  };

  const handleRequestDriveSync = () => {
    const gWindow = typeof window !== 'undefined' ? (window as unknown as GoogleDriveWindow) : null;
    if (!gWindow?.google?.accounts?.oauth2) {
      showToast('Google Identity Services not loaded yet.', 'error');
      return;
    }
    const clientId = process.env.NEXT_PUBLIC_OAUTH_CLIENT_ID;
    if (!clientId) {
      showToast('Google OAuth Client ID is not configured for Drive export.', 'error');
      return;
    }
    setConfirmingDriveSync(true);
  };

  const handleConfirmDriveSync = () => {
    setConfirmingDriveSync(false);
    const gWindow = typeof window !== 'undefined' ? (window as unknown as GoogleDriveWindow) : null;
    const clientId = process.env.NEXT_PUBLIC_OAUTH_CLIENT_ID;

    if (!gWindow?.google?.accounts?.oauth2 || !clientId) {
      showToast('Google Drive authentication is unavailable.', 'error');
      return;
    }

    setIsSyncing(true);
    showToast('Requesting one-time Google Drive file permission...');

    try {
      const client = gWindow.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: 'https://www.googleapis.com/auth/drive.file',
        callback: async (response) => {
          if (response.error !== undefined || !response.access_token) {
            setIsSyncing(false);
            showToast('Google Drive authorization was canceled or failed.', 'error');
            return;
          }
          await uploadToDrive(response.access_token);
          // Revoke ephemeral Drive upload token immediately after upload completes
          try {
            gWindow.google?.accounts?.oauth2?.revoke?.(response.access_token, () => {});
          } catch {
            // Ignore revoke failures
          }
        },
        error_callback: () => {
          setIsSyncing(false);
          showToast('Google Drive authorization prompt could not open.', 'error');
        },
      });
      client.requestAccessToken({ prompt: 'consent' });
    } catch {
      setIsSyncing(false);
      showToast('Failed to initialize Google Drive export.', 'error');
    }
  };

  const uploadToDrive = async (accessToken: string) => {
    try {
      const csvContent = buildCsvContent();
      const metadataRes = await fetch('https://www.googleapis.com/drive/v3/files', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: `openkm_trips_export_${new Date().toISOString().slice(0, 10)}.csv`,
          mimeType: 'text/csv',
        }),
      });

      if (!metadataRes.ok) throw new Error('Failed to create file metadata');
      const fileData = await metadataRes.json();

      const uploadRes = await fetch(
        `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileData.id)}?uploadType=media`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'text/csv',
          },
          body: csvContent,
        }
      );

      if (!uploadRes.ok) throw new Error('Upload failed');
      showToast('Exported trip CSV to your Google Drive.');
    } catch {
      showToast('Failed to upload CSV to Google Drive.', 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleClearHistory = () => {
    setTrips([]);
    showToast('Cleared browser localStorage trip history.');
  };

  const handleRestoreSamples = () => {
    setTrips(SAMPLE_TRIPS);
    showToast('Restored 4 sample trips to browser localStorage.');
  };

  const totalKm = trips.reduce((acc, t) => acc + t.distance_km, 0);
  const totalZar = trips.reduce((acc, t) => acc + t.cost_zar, 0);

  return (
    <div className="rounded-xl border border-[#e2e8f0] bg-white p-5 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f1f5f9] pb-4 mb-5">
        <div>
          <h3 className="text-[16px] font-bold text-[#0f172a]">Translator App · Trip Logger &amp; Simulator</h3>
          <p className="text-[12px] text-[#64748b] mt-1">
            Browser localStorage persistence · Optional user-initiated Google Drive CSV export (drive.file scope).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRequestDriveSync}
            disabled={trips.length === 0 || isSyncing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#cbd5e1] text-[#005C99] font-mono text-[11px] font-medium hover:bg-[#f8fafc] transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Cloud className="w-3.5 h-3.5" /> {isSyncing ? 'Uploading...' : 'Sync to Drive'}
          </button>
          <button
            type="button"
            onClick={handleExportCSV}
            disabled={trips.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#005C99] text-white font-mono text-[11px] font-medium hover:bg-[#004877] transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV ({trips.length})
          </button>
        </div>
      </div>

      {confirmingDriveSync && (
        <div className="mb-4 px-4 py-3 rounded-lg bg-[#fffbeb] border border-[#fde68a] text-[#92400e] flex flex-wrap items-center justify-between gap-3 text-[12px]">
          <div>
            <span className="font-semibold text-[#78350f]">Confirm Google Drive export:</span> Upload {trips.length} trip record(s) as a new CSV file to your Google Drive?
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmingDriveSync(false)}
              className="px-3 py-1.5 rounded-lg bg-white border border-[#fcd34d] text-[#78350f] hover:bg-[#fef3c7] font-medium cursor-pointer whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmDriveSync}
              className="px-3.5 py-1.5 rounded-lg bg-[#005C99] hover:bg-[#00487a] text-white font-semibold cursor-pointer whitespace-nowrap"
            >
              Confirm Upload
            </button>
          </div>
        </div>
      )}

      {toastMessage && (
        <div
          className={`mb-4 px-3.5 py-2 rounded-lg text-[12px] font-mono flex items-center gap-2 border ${
            toastMessage.type === 'error'
              ? 'bg-[#fef2f2] border-[#fecaca] text-[#991b1b]'
              : 'bg-[#f0fdfa] border-[#99f6e0] text-[#0f766e]'
          }`}
        >
          {toastMessage.type === 'error' ? (
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Check className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Active Trip Tracker Card */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 mb-6">
        <div className="md:col-span-6 rounded-xl bg-[#f8fafc] border border-[#e2e8f0] p-4">
          <div className="flex justify-between items-center mb-3 text-[11px] font-mono">
            <span className="text-[#475569] font-bold">Simulated GPS Km Tracker</span>
            <span className="text-[#005C99] font-semibold">
              {isTracking ? 'RECORDING SIMULATED TRIP' : 'STANDBY'}
            </span>
          </div>

          <div className="flex items-center justify-between bg-white p-3 rounded-lg border border-[#e2e8f0] mb-4">
            <div>
              <div className="text-[10px] font-mono text-[#64748b]">Distance</div>
              <div className="text-[26px] font-black text-[#005C99] leading-tight font-mono tabular-nums">
                {activeDistance.toFixed(2)} <span className="text-[14px] font-normal text-[#64748b]">km</span>
              </div>
            </div>
            <div className="text-right">
              <div className="text-[10px] font-mono text-[#64748b]">Elapsed Time</div>
              <div className="text-[22px] font-mono tabular-nums text-[#334155]">
                {String(Math.floor(activeSeconds / 60)).padStart(2, '0')}:{String(activeSeconds % 60).padStart(2, '0')}
              </div>
            </div>
          </div>

          <div className="mb-4">
            <div className="text-[11px] font-mono text-[#64748b] mb-1.5">Tracking Mode:</div>
            <div className="grid grid-cols-4 gap-1.5">
              {(['e-bike', 'taxi', 'myciti', 'walk'] as TransportMethod[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  disabled={isTracking}
                  onClick={() => setSelectedMethod(m)}
                  className={`py-1.5 px-2 rounded text-[11px] font-medium capitalize border transition-colors cursor-pointer ${
                    selectedMethod === m
                      ? 'bg-[#005C99] text-white border-[#005C99]'
                      : 'bg-white text-[#475569] border-[#cbd5e1] hover:bg-[#f1f5f9]'
                  } ${isTracking ? 'opacity-60 cursor-not-allowed' : ''}`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div className="flex gap-2">
            {!isTracking ? (
              <button
                type="button"
                onClick={handleStartTracking}
                className="flex-1 py-2.5 px-4 rounded-lg bg-[#00A6A6] hover:bg-[#008f8f] text-white text-[13px] font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" /> Start Simulated Recording
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStopTracking}
                className="flex-1 py-2.5 px-4 rounded-lg bg-[#dc2626] hover:bg-[#b91c1c] text-white text-[13px] font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Square className="w-4 h-4 fill-current" /> Stop &amp; Save Trip
              </button>
            )}
            <button
              type="button"
              onClick={handleAddManualTrip}
              disabled={isTracking}
              title="Add a manual 2.5km trip entry"
              className="py-2.5 px-3 rounded-lg border border-[#cbd5e1] bg-white text-[#475569] hover:bg-[#f8fafc] text-[12px] font-medium flex items-center gap-1 transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" /> Quick Log
            </button>
          </div>
        </div>

        {/* Aggregate Stats Card */}
        <div className="md:col-span-6 rounded-xl bg-[#0b1220] text-white p-4 flex flex-col justify-between border border-[#1e293b]">
          <div>
            <div className="flex justify-between items-center mb-3 text-[11px] font-mono">
              <span className="text-[#93c5fd] font-bold">Browser Storage Aggregates</span>
              <span className="text-[#94a3b8]">localStorage · R{referenceDiesel.toFixed(2)}/L ref</span>
            </div>

            <div className="grid grid-cols-2 gap-3 mt-2">
              <div className="bg-[#111a2e] p-3 rounded-lg border border-[#1e293b]">
                <div className="text-[10px] font-mono text-[#94a3b8]">Total Feeder Km</div>
                <div className="text-[24px] font-bold text-white font-mono tabular-nums">{totalKm.toFixed(1)} km</div>
              </div>
              <div className="bg-[#111a2e] p-3 rounded-lg border border-[#1e293b]">
                <div className="text-[10px] font-mono text-[#94a3b8]">Total Cost Value</div>
                <div className="text-[24px] font-bold text-[#34d399] font-mono tabular-nums">R {totalZar.toFixed(2)}</div>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-[#1e293b] flex items-center justify-between text-[11px] font-mono text-[#94a3b8]">
            <span className="flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-[#38bdf8]" /> Local device ID placeholder: 8f4a9b...c21e
            </span>
            {trips.length > 0 && (
              <button
                type="button"
                onClick={handleClearHistory}
                className="text-[#f87171] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" /> Clear
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Trips Table */}
      <div className="rounded-xl border border-[#e2e8f0] overflow-hidden">
        <div className="px-4 py-2.5 bg-[#f8fafc] border-b border-[#e2e8f0] flex justify-between items-center text-[11px] font-mono text-[#64748b]">
          <span>Recorded Local Trips ({trips.length})</span>
          <span>Browser Local Storage · OpenKM Format</span>
        </div>

        {trips.length === 0 ? (
          <div className="p-8 text-center text-[#64748b] text-[13px] space-y-3">
            <p>No trips stored in browser localStorage yet. Start a simulated recording or quick-log an entry.</p>
            <button
              type="button"
              onClick={handleRestoreSamples}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#cbd5e1] bg-[#f8fafc] hover:bg-[#f1f5f9] text-[#334155] text-[12px] font-medium cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Load 4 Sample Trips
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[260px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-[12px]">
              <thead className="bg-[#f1f5f9] text-[11px] font-mono text-[#475569] sticky top-0">
                <tr>
                  <th className="px-3 py-2">Trip ID</th>
                  <th className="px-3 py-2">Timestamp</th>
                  <th className="px-3 py-2">Method</th>
                  <th className="px-3 py-2">Origin</th>
                  <th className="px-3 py-2 text-right">Distance</th>
                  <th className="px-3 py-2 text-right">Cost (ZAR)</th>
                  <th className="px-3 py-2 text-right">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f5f9]">
                {trips.map((trip) => (
                  <tr key={trip.id} className="hover:bg-[#f8fafc] font-mono tabular-nums">
                    <td className="px-3 py-2 text-[#64748b]">{trip.id}</td>
                    <td className="px-3 py-2 text-[#334155]">{trip.timestamp}</td>
                    <td className="px-3 py-2 capitalize font-semibold text-[#005C99]">{trip.method}</td>
                    <td className="px-3 py-2 text-[#64748b]">
                      {trip.source === 'simulated_gps'
                        ? 'Simulated GPS'
                        : trip.source === 'manual'
                        ? 'Manual Log'
                        : 'Sample'}
                    </td>
                    <td className="px-3 py-2 text-right font-bold text-[#0f172a]">
                      {trip.distance_km.toFixed(1)} km
                    </td>
                    <td className="px-3 py-2 text-right text-[#005C99] font-bold">
                      R {trip.cost_zar.toFixed(2)}
                    </td>
                    <td className="px-3 py-2 text-right text-[#64748b]">
                      {Math.floor(trip.duration_sec / 60)}m {trip.duration_sec % 60}s
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
