import React, { useState } from 'react';
import { Download, Share2, Smartphone, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../usePWAInstall';

export const PWAInstallButton: React.FC<{ compact?: boolean; className?: string }> = ({
  compact = false,
  className = '',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // If already running as an installed standalone PWA, hide install prompt
  if (isInstalled) {
    return null;
  }

  // Chromium / Android / Desktop direct prompt flow
  if (isInstallable) {
    return (
      <button
        onClick={install}
        className={`flex items-center gap-1.5 rounded-lg border border-cyan-400/50 bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/30 hover:border-cyan-300 font-semibold cursor-pointer shadow-lg shadow-cyan-950/40 transition-all ${
          compact ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-xs'
        } ${className}`}
        title="Install Wangan Cel-Drift as an Android or Desktop App"
      >
        <Download className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
        <span>Install App</span>
      </button>
    );
  }

  // iOS Safari flow
  if (isIOS) {
    return (
      <>
        <button
          onClick={() => setShowIOSGuide(true)}
          className={`flex items-center gap-1.5 rounded-lg border border-fuchsia-400/50 bg-fuchsia-500/20 text-fuchsia-200 hover:bg-fuchsia-500/30 font-semibold cursor-pointer shadow-lg transition-all ${
            compact ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-xs'
          } ${className}`}
          title="Install on iPhone / iPad"
        >
          <Smartphone className="w-3.5 h-3.5 text-fuchsia-400 shrink-0" />
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-xl bg-[#090e1d] border border-cyan-400/40 p-5 shadow-2xl text-slate-200">
              <div className="flex items-center justify-between mb-3 border-b border-white/10 pb-2">
                <div className="flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-cyan-400" />
                  <h3 className="font-display text-sm font-bold text-white">Install on iPhone / iPad</h3>
                </div>
                <button
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="text-xs text-slate-300 space-y-2 mb-4 leading-relaxed">
                <span className="block font-medium text-white mb-1.5">To play fullscreen like a native game:</span>
                <span className="flex items-center gap-2">
                  <Share2 className="w-4 h-4 text-cyan-400 shrink-0" />
                  1. Tap the <strong>Share</strong> button in Safari toolbar.
                </span>
                <span className="flex items-center gap-2">
                  <Download className="w-4 h-4 text-fuchsia-400 shrink-0" />
                  2. Scroll down and tap <strong>Add to Home Screen</strong>.
                </span>
              </div>
              <button
                onClick={() => setShowIOSGuide(false)}
                className="w-full rounded-lg bg-cyan-500 hover:bg-cyan-400 py-2 text-xs font-bold text-slate-950 transition-colors"
              >
                Got It
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  // Universal fallback for browser preview
  return (
    <>
      <button
        onClick={() => {
          if (isInstallable) {
            install();
          } else {
            setShowIOSGuide(true);
          }
        }}
        className={`flex items-center gap-1.5 rounded-lg border border-cyan-400/30 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25 hover:border-cyan-400 font-semibold cursor-pointer transition-all ${
          compact ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-xs'
        } ${className}`}
        title="Install Wangan Cel-Drift App (PWA)"
      >
        <Download className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
        <span>Install App</span>
      </button>

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-xl bg-[#090e1d] border border-cyan-400/40 p-5 shadow-2xl text-slate-200">
            <div className="flex items-center justify-between mb-3 border-b border-white/10 pb-2">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-cyan-400" />
                <h3 className="font-display text-sm font-bold text-white">Install Wangan Cel-Drift</h3>
              </div>
              <button
                onClick={() => setShowIOSGuide(false)}
                className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-slate-300 space-y-2 mb-4 leading-relaxed">
              <p className="text-white font-medium">Install as a native standalone app:</p>
              <p>• <strong>Chrome / Edge / Android:</strong> Click the Install icon in the address bar or browser menu (&quot;Install app&quot;).</p>
              <p>• <strong>Safari on iPhone/iPad:</strong> Tap Share → &quot;Add to Home Screen&quot;.</p>
              <p>• <strong>Offline Support:</strong> Fully cached for play without internet connection.</p>
            </div>
            <button
              onClick={() => setShowIOSGuide(false)}
              className="w-full rounded-lg bg-cyan-500 hover:bg-cyan-400 py-2 text-xs font-bold text-slate-950 transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-500/90 backdrop-blur-sm border border-amber-300/40 px-3 py-1.5 text-xs font-semibold text-slate-950 shadow-xl">
      <span className="h-2 w-2 rounded-full bg-slate-950 animate-pulse" />
      <span>Offline Mode — Game running from local cache</span>
    </div>
  );
};
