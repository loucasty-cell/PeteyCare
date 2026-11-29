import React from 'react';
import {
  BookOpen,
  CheckSquare,
  Compass,
  Cpu,
  FlaskConical,
  Flower2,
  Leaf,
  ListChecks,
  ScanSearch,
  Sliders,
  Sprout,
} from 'lucide-react';
import { LabProvider, useLab } from './store/LabContext';
import { ViewId } from './types/lab';
import {
  EngineModeDrawer,
  StorageNoticesBar,
} from './components/UiPrimitives';
import { WalkthroughModal } from './components/WalkthroughModal';
import { SimulatorView } from './views/SimulatorView';
import { GardenView } from './views/GardenView';
import { SpeciesView } from './views/SpeciesView';
import { BotanySoilLabView } from './views/BotanySoilLabView';
import { StatusCatalogView } from './views/StatusCatalogView';
import { DetectionLensView } from './views/DetectionLensView';
import { ModelLabView } from './views/ModelLabView';
import { ValidationLogView } from './views/ValidationLogView';

interface NavGroup {
  heading: string;
  items: Array<{
    id: ViewId;
    label: string;
    icon: React.FC<{ className?: string }>;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    heading: 'Care workspace',
    items: [
      { id: 'lab', label: 'Care Simulator', icon: Sliders },
      { id: 'garden', label: 'My Garden', icon: Flower2 },
      { id: 'lens', label: 'Detection Lens', icon: ScanSearch },
    ],
  },
  {
    heading: 'Reference & bioscience',
    items: [
      { id: 'species', label: 'Species Library', icon: BookOpen },
      { id: 'botany', label: 'Botany & Soil Lab', icon: Sprout },
      { id: 'states', label: 'Status Catalog', icon: ListChecks },
    ],
  },
  {
    heading: 'Validation & models',
    items: [
      { id: 'models', label: 'Model Lab', icon: FlaskConical },
      { id: 'log', label: 'Validation Log', icon: CheckSquare },
    ],
  },
];

const FLAT_NAV = NAV_GROUPS.flatMap((g) => g.items);

const VIEW_LABELS: Record<ViewId, string> = {
  lab: 'Care Simulator',
  garden: 'My Garden',
  species: 'Species Library',
  botany: 'Botany & Soil Lab',
  states: 'Status Catalog',
  lens: 'Detection Lens',
  models: 'Model Lab',
  log: 'Validation Log',
};

const LabShell: React.FC = () => {
  const {
    view,
    navigate,
    adapterStatus,
    ruleVersion,
    setEngineSheetOpen,
    openTour,
    notices,
    dismissNotice,
    exportTrialsJson,
    trials,
  } = useLab();

  const renderActiveView = () => {
    switch (view) {
      case 'garden':
        return <GardenView />;
      case 'species':
        return <SpeciesView />;
      case 'botany':
        return <BotanySoilLabView />;
      case 'states':
        return <StatusCatalogView />;
      case 'lens':
        return <DetectionLensView />;
      case 'models':
        return <ModelLabView />;
      case 'log':
        return <ValidationLogView />;
      case 'lab':
      default:
        return <SimulatorView />;
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F3EE] text-[#1B261E] flex flex-col md:flex-row">
      {/* Desktop macOS-Style Left Sidebar Rail */}
      <aside className="hidden md:flex md:flex-col md:w-[238px] md:shrink-0 bg-[#EAECE5] border-r border-[#D7DACF] sticky top-0 h-screen">
        {/* Brand lockup */}
        <div className="px-5 pt-6 pb-5 border-b border-[#D7DACF]">
          <button
            type="button"
            onClick={() => navigate('lab')}
            className="flex items-center gap-3 text-left group cursor-pointer"
          >
            <span className="w-9 h-9 rounded-[10px] bg-[#224434] text-[#FCFBF8] grid place-items-center shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]">
              <Leaf className="w-4.5 h-4.5" aria-hidden="true" />
            </span>
            <span className="leading-tight">
              <span className="block font-serif text-[21px] font-medium tracking-[-0.02em] text-[#1B261E]">
                petey plant
              </span>
              <span className="block text-[10px] font-bold tracking-[0.18em] text-[#556258] mt-0.5">
                CARE LAB
              </span>
            </span>
          </button>
        </div>

        {/* Grouped navigation */}
        <nav aria-label="Care Lab workspace" className="flex-1 overflow-y-auto px-3.5 py-5 space-y-6">
          {NAV_GROUPS.map((group) => (
            <div key={group.heading}>
              <p className="px-2.5 mb-1.5 text-[11px] font-semibold text-[#556258]">
                {group.heading}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = view === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigate(item.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-[8px] text-[13.5px] transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#D8E2D4] text-[#173626] font-semibold shadow-[inset_0_0_0_1px_rgba(34,68,52,0.14)]'
                          : 'text-[#3F4E43] font-medium hover:bg-[#DFE5DA] hover:text-[#1B261E]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2.5 truncate">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active ? 'text-[#224434]' : 'text-[#556258]'
                          }`}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.id === 'log' && trials.length > 0 && (
                        <span className="font-mono text-[11px] text-[#556258] tabular-nums">
                          {trials.length}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Bottom walkthrough button */}
        <div className="p-3.5 border-t border-[#D7DACF]">
          <button
            type="button"
            onClick={openTour}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[8px] text-[13px] font-medium text-[#3F4E43] hover:bg-[#DFE5DA] hover:text-[#1B261E] transition-colors cursor-pointer"
          >
            <Compass className="w-4 h-4 text-[#224434] shrink-0" aria-hidden="true" />
            <span>Quick walkthrough</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar (Clean single-row desktop bar; compact mobile header <= 15% height) */}
        <header className="sticky top-0 z-30 bg-[#F4F3EE]/95 backdrop-blur-sm border-b border-[#DBDCD3]">
          <div className="h-14 px-4 sm:px-7 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="md:hidden inline-flex items-center gap-2 font-serif text-lg font-medium text-[#1B261E] whitespace-nowrap shrink-0">
                <Leaf className="w-4 h-4 text-[#224434]" aria-hidden="true" />
                <span>petey plant</span>
              </span>
              <span className="hidden md:inline text-[#556258]">Workspace</span>
              <span className="hidden md:inline text-[#B6BBAE]" aria-hidden="true">
                /
              </span>
              <strong className="hidden md:inline font-semibold text-[#1B261E] truncate">
                {VIEW_LABELS[view]}
              </strong>
            </div>

            <button
              type="button"
              onClick={() => setEngineSheetOpen(true)}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-[8px] border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                adapterStatus.available
                  ? 'bg-[#E3ECE0] border-[#C6D7C2] text-[#224434] hover:bg-[#D8E5D4]'
                  : 'bg-[#F7DFDA] border-[#E5B9B0] text-[#8A2B24] hover:bg-[#F2D2CB]'
              }`}
            >
              <Cpu className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {adapterStatus.available
                  ? `Simulation · ${ruleVersion}`
                  : 'Live service unavailable'}
              </span>
            </button>
          </div>

          {/* Mobile horizontal navigation strip */}
          <nav
            aria-label="Mobile workspace navigation"
            className="md:hidden flex items-center gap-1 px-3 pb-2.5 overflow-x-auto"
          >
            {FLAT_NAV.map((item) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`px-3 py-1.5 rounded-[7px] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#224434] text-white'
                      : 'bg-[#EAECE5] text-[#3F4E43]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </header>

        <main className="flex-1 w-full max-w-[1360px] mx-auto px-4 sm:px-7 py-6 sm:py-8">
          <StorageNoticesBar
            notices={notices}
            onDismiss={dismissNotice}
            onExportBackup={exportTrialsJson}
          />
          {renderActiveView()}
        </main>
      </div>

      <WalkthroughModal />
      <EngineModeDrawer />
    </div>
  );
};

export default function App() {
  return (
    <LabProvider>
      <LabShell />
    </LabProvider>
  );
}
