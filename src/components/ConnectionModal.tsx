import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Server,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { testDaphileConnection } from '../services/daphileClient';
import type {
  ConnectionMode,
  ConnectionTestResult,
  DaphileHostProfile,
} from '../types/daphile';
import {
  DEFAULT_BRIDGE_HTTPS_URL,
  DEFAULT_BRIDGE_URL,
  generateLanBridgeScript,
  isCapacitorNative,
  isLmsSkinHosted,
  isPrivateLanHost,
  isRemoteCloudOrigin,
  normalizeDaphileUrl,
} from '../utils/lanBridge';

interface ConnectionModalProps {
  open: boolean;
  onClose: () => void;
  activeProfile: DaphileHostProfile;
  onSaveProfile: (profile: DaphileHostProfile) => void;
}

export function ConnectionModal({
  open,
  onClose,
  activeProfile,
  onSaveProfile,
}: ConnectionModalProps) {
  const remoteOrigin = isRemoteCloudOrigin();
  const capacitorNative = isCapacitorNative();
  const lmsSkinHosted = isLmsSkinHosted();

  const [name, setName] = useState(
    activeProfile.mode === 'demo' ? 'Daphile Audio Server' : activeProfile.name
  );
  const [hostUrl, setHostUrl] = useState(() => {
    if (activeProfile.mode !== 'demo') return activeProfile.hostUrl;
    if (lmsSkinHosted && typeof window !== 'undefined') return window.location.origin;
    if (capacitorNative) return '192.168.0.251:9000';
    return '192.168.0.251';
  });
  const [mode, setMode] = useState<ConnectionMode>(() => {
    if (activeProfile.mode !== 'demo') return activeProfile.mode;
    if (capacitorNative || lmsSkinHosted) return 'direct';
    return remoteOrigin ? 'bridge' : 'proxy';
  });
  const [bridgeUrl, setBridgeUrl] = useState(
    activeProfile.bridgeUrl || DEFAULT_BRIDGE_URL
  );
  const [username, setUsername] = useState(activeProfile.username || '');
  const [password, setPassword] = useState(activeProfile.password || '');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTestResult(null);
    setName(activeProfile.mode === 'demo' ? 'Daphile Audio Server' : activeProfile.name);
    setHostUrl(
      activeProfile.mode !== 'demo'
        ? activeProfile.hostUrl
        : lmsSkinHosted && typeof window !== 'undefined'
        ? window.location.origin
        : capacitorNative
        ? '192.168.0.251:9000'
        : '192.168.0.251'
    );
    setMode(
      activeProfile.mode !== 'demo'
        ? activeProfile.mode
        : capacitorNative || lmsSkinHosted
        ? 'direct'
        : remoteOrigin
        ? 'bridge'
        : 'proxy'
    );
    setBridgeUrl(activeProfile.bridgeUrl || DEFAULT_BRIDGE_URL);
    setUsername(activeProfile.username || '');
    setPassword(activeProfile.password || '');
  }, [open, activeProfile, capacitorNative, lmsSkinHosted, remoteOrigin]);

  if (!open) return null;

  const isLanTarget = isPrivateLanHost(hostUrl);
  const normalizedTarget = normalizeDaphileUrl(hostUrl) || 'http://192.168.0.251';
  const bridgeCommand = `node philedeck-lan-bridge.mjs ${normalizedTarget}`;

  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;

  const buildDraftProfile = (overrideHost?: string, overrideBridge?: string): DaphileHostProfile => ({
    id:
      activeProfile.mode !== 'demo'
        ? activeProfile.id
        : `daphile-${Date.now()}`,
    name: name.trim() || 'Daphile Server',
    hostUrl: normalizeDaphileUrl(overrideHost || hostUrl),
    mode,
    bridgeUrl:
      mode === 'bridge'
        ? normalizeDaphileUrl(overrideBridge || bridgeUrl || DEFAULT_BRIDGE_URL)
        : undefined,
    username: username.trim() || undefined,
    password: password || undefined,
    pollIntervalMs: 1200,
  });

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const result = await testDaphileConnection(buildDraftProfile());
    if (result.ok && result.resolvedUrl) {
      setHostUrl(result.resolvedUrl);
    }
    if (result.ok && result.resolvedBridgeUrl) {
      setBridgeUrl(result.resolvedBridgeUrl);
    }
    setTestResult(result);
    setTesting(false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!hostUrl.trim() || testing) return;

    let finalHost =
      testResult?.ok && testResult.resolvedUrl ? testResult.resolvedUrl : hostUrl;
    let finalBridge =
      testResult?.ok && testResult.resolvedBridgeUrl
        ? testResult.resolvedBridgeUrl
        : bridgeUrl;

    if (!testResult?.ok) {
      setTesting(true);
      setTestResult(null);
      const result = await testDaphileConnection(buildDraftProfile());
      setTestResult(result);
      setTesting(false);
      if (!result.ok) {
        return;
      }
      if (result.resolvedUrl) {
        finalHost = result.resolvedUrl;
        setHostUrl(result.resolvedUrl);
      }
      if (result.resolvedBridgeUrl) {
        finalBridge = result.resolvedBridgeUrl;
        setBridgeUrl(result.resolvedBridgeUrl);
      }
    }

    onSaveProfile(buildDraftProfile(finalHost, finalBridge));
    onClose();
  };

  const handleDownloadBridge = () => {
    const content = generateLanBridgeScript(normalizedTarget);
    const blob = new Blob([content], { type: 'text/javascript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'philedeck-lan-bridge.mjs';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText(bridgeCommand);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 2000);
    } catch {
      // Clipboard blocked in some contexts; input remains selectable
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-modal-title"
    >
      <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] shadow-2xl">
        <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between sticky top-0 bg-white dark:bg-[#13161B] z-10">
          <div className="flex items-center gap-2.5">
            <Server className="w-4 h-4 text-amber-500" />
            <h2
              id="connect-modal-title"
              className="text-base font-bold text-zinc-900 dark:text-zinc-100"
            >
              Connect Self-Hosted Daphile Server
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close connection dialog"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Profile Label
              </span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Living Room Daphile"
                className="w-full px-3.5 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Daphile IP or URL
              </span>
              <input
                type="text"
                required
                value={hostUrl}
                onChange={(e) => {
                  setHostUrl(e.target.value);
                  setTestResult(null);
                }}
                placeholder="192.168.0.251:9000 or https://daphile.example.com"
                className="w-full px-3.5 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Connection Method
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setMode('bridge');
                  setTestResult(null);
                }}
                className={`p-2.5 text-left rounded-lg border text-xs transition-colors ${
                  mode === 'bridge'
                    ? 'border-amber-500 bg-amber-500/10 text-zinc-900 dark:text-zinc-100'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <div className="font-semibold">Local LAN Bridge</div>
                <div className="text-[11px] opacity-80 mt-0.5">
                  Reach {isLanTarget ? 'LAN IP' : '192.168.x.x'} from cloud preview
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMode('proxy');
                  setTestResult(null);
                }}
                className={`p-2.5 text-left rounded-lg border text-xs transition-colors ${
                  mode === 'proxy'
                    ? 'border-amber-500 bg-amber-500/10 text-zinc-900 dark:text-zinc-100'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <div className="font-semibold">Server Relay</div>
                <div className="text-[11px] opacity-80 mt-0.5">
                  For local Duffy Deck or public HTTPS tunnel
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMode('direct');
                  setTestResult(null);
                }}
                className={`p-2.5 text-left rounded-lg border text-xs transition-colors ${
                  mode === 'direct'
                    ? 'border-amber-500 bg-amber-500/10 text-zinc-900 dark:text-zinc-100'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <div className="font-semibold">
                  {capacitorNative
                    ? 'Direct Native LAN'
                    : lmsSkinHosted
                    ? 'Direct Same-Origin'
                    : 'Direct Browser'}
                </div>
                <div className="text-[11px] opacity-80 mt-0.5">
                  {capacitorNative
                    ? 'Native Android HTTP straight to LAN IP'
                    : lmsSkinHosted
                    ? 'Direct JSON-RPC inside Daphile LMS'
                    : 'HTTPS + CORS enabled Daphile endpoint'}
                </div>
              </button>
            </div>
          </div>

          {/* Cloud-to-LAN Advisory Banner */}
          {remoteOrigin && isLanTarget && mode !== 'bridge' && (
            <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">
                  Private LAN IP ({hostUrl}) cannot be reached directly from a cloud HTTPS URL.
                </p>
                <p className="opacity-90">
                  Switch to <strong>Local LAN Bridge</strong> below to connect your browser on this network directly to {hostUrl}, or enter a public HTTPS tunnel URL (Tailscale Funnel / Cloudflare Tunnel).
                </p>
              </div>
            </div>
          )}

          {/* Local LAN Bridge Setup Panel */}
          {mode === 'bridge' && (
            <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0D0F13] space-y-3">
              {isInIframe && typeof window !== 'undefined' && (
                <div className="p-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
                  <span>
                    Firefox often blocks local <code className="font-mono">127.0.0.1</code> requests inside an embedded preview frame.
                  </span>
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-500 text-zinc-950 font-semibold whitespace-nowrap shrink-0"
                  >
                    Open in Tab
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Local LAN Bridge Helper (Node.js)
                  </div>
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Run on a computer on the same Wi-Fi/LAN as {normalizedTarget} (probes ports 80 & 9000 automatically).
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleDownloadBridge}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Script
                </button>
              </div>

              <div className="flex items-center gap-2">
                <code className="flex-1 px-3 py-2 rounded-lg bg-white dark:bg-[#13161B] border border-zinc-200 dark:border-zinc-800 text-[11px] font-mono text-zinc-800 dark:text-zinc-200 overflow-x-auto whitespace-nowrap">
                  {bridgeCommand}
                </code>
                <button
                  type="button"
                  onClick={handleCopyCommand}
                  aria-label="Copy bridge command"
                  className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] text-xs text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 shrink-0"
                >
                  {copiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                    Local Bridge Address
                  </span>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        setBridgeUrl((prev) =>
                          prev.startsWith('https://')
                            ? DEFAULT_BRIDGE_URL
                            : DEFAULT_BRIDGE_HTTPS_URL
                        )
                      }
                      className="text-amber-600 dark:text-amber-400 hover:underline font-medium"
                    >
                      {bridgeUrl.startsWith('https://') ? 'Use HTTP (:3090)' : 'Use HTTPS (:3091)'}
                    </button>
                    {bridgeUrl.startsWith('https://') && (
                      <>
                        <span className="text-zinc-400" aria-hidden="true">
                          ·
                        </span>
                        <a
                          href={`${normalizeDaphileUrl(bridgeUrl)}/health`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-zinc-600 dark:text-zinc-300 hover:underline"
                        >
                          Trust Local Cert
                        </a>
                      </>
                    )}
                  </div>
                </div>
                <input
                  type="text"
                  aria-label="Local Bridge Address"
                  value={bridgeUrl}
                  onChange={(e) => setBridgeUrl(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-[#13161B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
                />
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Firefox HTTPS-Only Mode? Click <strong>Use HTTPS (:3091)</strong>, click <strong>Trust Local Cert</strong> once (Accept Risk), then click <strong>Test Connection</strong>.
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Username (Optional)
              </span>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Password (Optional)
              </span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
              />
            </label>
          </div>

          {testResult && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-start gap-2.5 ${
                testResult.ok
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                  : 'bg-red-500/10 border-red-500/40 text-red-700 dark:text-red-300'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <div>
                {testResult.ok ? (
                  <span>
                    Connected to {testResult.version} ({testResult.resolvedUrl}) ·{' '}
                    {testResult.playerCount} player(s) · {testResult.latencyMs} ms
                  </span>
                ) : (
                  <span>{testResult.error}</span>
                )}
              </div>
            </div>
          )}

          <div className="pt-2 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleTest}
              disabled={testing || !hostUrl.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50"
            >
              {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Test Connection
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium rounded-lg text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={testing || !hostUrl.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 hover:opacity-90 disabled:opacity-50"
              >
                {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save & Connect
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
