import { Cloud, LogOut } from 'lucide-react';
import { useCloudVault } from '../context/CloudVaultContext';
import type { AppTab } from '../types/camera';

interface TopNavProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  captureCount: number;
}

const NAV_ITEMS: { id: AppTab; label: string }[] = [
  { id: 'viewfinder', label: 'Viewfinder' },
  { id: 'color-lab', label: 'Color Lab' },
  { id: 'ai-director', label: 'AI Director' },
  { id: 'cloud-vault', label: 'Cloud Vault' },
];

export function TopNav({ activeTab, onSelectTab, captureCount }: TopNavProps) {
  const { user, signingIn, signInWithGoogle, signOutUser } = useCloudVault();

  return (
    <header className="sticky top-0 z-40 h-14 bg-[#050505]/90 backdrop-blur-md border-b border-white/10">
      <div className="max-w-[1440px] mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab('viewfinder')}
          className="text-base sm:text-lg font-semibold tracking-tight text-zinc-100 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded"
        >
          Aperture Pro
        </button>

        {/* Zone 2: 4 Clean Single-Line Nav Links */}
        <nav
          aria-label="Studio sections"
          className="hidden md:flex items-center gap-7 text-sm font-medium"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative py-1 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded ${
                  isActive ? 'text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {item.label}
                {item.id === 'cloud-vault' && captureCount > 0 ? (
                  <span className="ml-1.5 font-mono-tabular text-xs text-zinc-500">
                    {captureCount}
                  </span>
                ) : null}
                {isActive ? (
                  <span className="absolute left-0 right-0 -bottom-[17px] h-[2px] bg-amber-500" />
                ) : null}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => void signOutUser()}
              title={`Signed in as ${user.displayName || 'Creator'} — Click to sign out`}
              className="flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-zinc-200 bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
            >
              <Cloud className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="max-w-[110px] truncate">{user.displayName || 'Cloud Synced'}</span>
              <LogOut className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            </button>
          ) : (
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void signInWithGoogle()}
              className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-zinc-950 bg-amber-500 hover:bg-amber-400 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
            >
              <Cloud className="w-3.5 h-3.5 shrink-0" />
              <span>{signingIn ? 'Connecting...' : 'Sign In for Cloud'}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
