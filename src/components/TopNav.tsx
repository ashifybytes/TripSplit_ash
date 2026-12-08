import { Compass, MapPinned, Plus, Receipt, Scale } from 'lucide-react';

export type AppTab = 'overview' | 'route' | 'expenses' | 'settle';

interface TopNavProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onAddExpense: () => void;
  isTripClosed: boolean;
}

const NAV_ITEMS: { id: AppTab; label: string; icon: typeof Compass }[] = [
  { id: 'overview', label: 'Overview', icon: Compass },
  { id: 'route', label: 'Route', icon: MapPinned },
  { id: 'expenses', label: 'Expenses', icon: Receipt },
  { id: 'settle', label: 'Settle', icon: Scale },
];

export function TopNav({
  activeTab,
  onSelectTab,
  onAddExpense,
  isTripClosed,
}: TopNavProps) {
  return (
    <>
      {/* Desktop & Mobile Top Navigation Bar (Strict 3-zone contract) */}
      <header className="sticky top-0 z-30 h-14 bg-[#FBF6EC]/92 backdrop-blur-md border-b border-[#D6C4A8] shadow-[0_4px_14px_-10px_rgba(52,35,20,0.28)]">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => onSelectTab('overview')}
            className="font-display text-xl font-bold tracking-tight text-[#261B15] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BD384B] rounded-md px-1 -ml-1 cursor-pointer"
          >
            TripSplit
          </button>

          {/* Zone 2: Physical Scrapbook File-Folder Index Tabs */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-end h-full gap-2 text-sm font-medium pt-2"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative px-4 h-10 flex items-center whitespace-nowrap shrink-0 rounded-t-xl border-x border-t transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BD384B] ${
                    isActive
                      ? 'bg-[#FDF9F1] border-[#D6C4A8] text-[#9E2A48] font-semibold translate-y-[1px] shadow-[0_-2px_6px_-2px_rgba(52,35,20,0.12)]'
                      : 'bg-[#F0E3CC]/75 border-transparent text-[#5E4E42] hover:bg-[#F7ECDA] hover:text-[#261B15]'
                  }`}
                >
                  <span>{item.label}</span>
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 left-3 right-3 h-0.5 bg-[#BD384B] rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 perforated ticket primary action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={onAddExpense}
              disabled={isTripClosed}
              className="btn-ticket-coral min-h-[40px] px-4 py-2 rounded-xl text-sm font-semibold disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#BD384B]"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Add Expense</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Bottom File-Tab Ledger Bar (Thumb-zone navigation, <= 64px height) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-[#FBF6EC]/95 backdrop-blur-md border-t border-[#D6C4A8]"
      >
        <div className="grid grid-cols-4 h-full">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#BD384B] ${
                  isActive
                    ? 'text-[#9E2A48] bg-[#FDF9F1] border-t-2 border-[#BD384B]'
                    : 'text-[#66574C] hover:text-[#261B15]'
                }`}
              >
                <Icon
                  className="w-5 h-5"
                  strokeWidth={isActive ? 2.25 : 1.75}
                  aria-hidden="true"
                />
                <span className="text-[11px] font-semibold tracking-tight whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
