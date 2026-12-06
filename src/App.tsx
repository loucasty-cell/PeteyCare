import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Compass,
  Cpu,
  Database,
  Droplets,
  FlaskConical,
  LogIn,
  LogOut,
} from 'lucide-react';
import { PeteyLogo } from './components/PeteyLogo';
import { AuthProvider, useAuth } from './store/AuthContext';
import { LabProvider, useLab } from './store/LabContext';
import { PlatformProvider, usePlatform } from './store/PlatformContext';
import type { ViewId } from './types/lab';
import { EngineModeDrawer, StorageNoticesBar } from './components/UiPrimitives';
import { WorkspaceErrorBoundary } from './components/WorkspaceErrorBoundary';
import { WalkthroughModal } from './components/WalkthroughModal';
import { MlParadigmsPanel } from './components/MlParadigmsPanel';
import { DatasetsWorkbench, type DatasetTab } from './components/DatasetsWorkbench';
import { SimulatorView } from './views/SimulatorView';
import { GardenView } from './views/GardenView';
import { SpeciesView } from './views/SpeciesView';
import { BotanySoilLabView } from './views/BotanySoilLabView';
import { StatusCatalogView } from './views/StatusCatalogView';
import { DetectionLensView } from './views/DetectionLensView';
import { LabTab, ModelLabView } from './views/ModelLabView';
import { ValidationLogView } from './views/ValidationLogView';
import { ResearchPlatformView } from './views/ResearchPlatformView';
import { NutritionCheckupView } from './components/NutritionCheckupView';

type PrimarySectionId = 'datasets' | 'care-trials' | 'model-runs' | 'reference';
type MlOpsSubMode = 'registry' | 'paradigms';

interface SectionSubTab {
  key: string;
  label: string;
  targetView: ViewId;
  modelsTab?: LabTab;
  mlSubMode?: MlOpsSubMode;
  badge?: number;
}

interface PrimarySectionConfig {
  id: PrimarySectionId;
  label: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
  logoSrc?: string;
  logoClassName?: string;
  defaultView: ViewId;
  defaultModelsTab?: LabTab;
  defaultMlSubMode?: MlOpsSubMode;
}

const PRIMARY_SECTIONS: PrimarySectionConfig[] = [
  {
    id: 'datasets',
    label: 'Datasets',
    subtitle: 'Tasks, Focus labeling, Review & Releases',
    icon: Database,
    logoSrc: '/assets/aistudio/image_8891e6f2.png',
    defaultView: 'datasets',
  },
  {
    id: 'care-trials',
    label: 'Care Trials',
    subtitle: 'Follow-ups, trials, specimens & simulator',
    icon: Droplets,
    logoSrc: '/assets/aistudio/image_3cf19094.png',
    defaultView: 'log',
  },
  {
    id: 'model-runs',
    label: 'Model Runs',
    subtitle: 'Verified training runs & ML paradigms',
    icon: FlaskConical,
    logoSrc: '/assets/aistudio/image_3776acd4.png',
    logoClassName: 'scale-[1.45]',
    defaultView: 'ml-ops',
    defaultMlSubMode: 'registry',
  },
  {
    id: 'reference',
    label: 'Reference & Settings',
    subtitle: 'Species, botany 3D, rules, memory & MCP',
    icon: BookOpen,
    logoSrc: '/assets/aistudio/image_4bcf8e77.png',
    defaultView: 'species',
  },
];

const LabShell: React.FC = () => {
  const { user, loading: authLoading, authError, signInWithGoogle, signOut } = useAuth();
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
    detections,
    compareTargetTrialId,
  } = useLab();
  const { overview, labTasks } = usePlatform();

  const [modelsTab, setModelsTab] = useState<LabTab>('studio');
  const [mlSubMode, setMlSubMode] = useState<MlOpsSubMode>('registry');
  const [isFocusMode, setIsFocusMode] = useState(false);
  const prevCompareRef = useRef(compareTargetTrialId);

  // When a user clicks "Compare rules" from a frozen trial, jump straight to Watering Rules
  useEffect(() => {
    if (
      compareTargetTrialId !== prevCompareRef.current &&
      compareTargetTrialId !== 'current'
    ) {
      setModelsTab('rules');
    }
    prevCompareRef.current = compareTargetTrialId;
  }, [compareTargetTrialId]);

  const activeSectionId: PrimarySectionId = useMemo(() => {
    if (view === 'datasets' || view === 'overview' || view === 'releases' || view === 'lens') {
      return 'datasets';
    }
    if (
      view === 'care-trials' ||
      view === 'nutrition' ||
      view === 'log' ||
      view === 'experiments' ||
      view === 'garden' ||
      view === 'lab'
    ) {
      return 'care-trials';
    }
    if (view === 'model-runs' || view === 'ml-ops') {
      return 'model-runs';
    }
    if (view === 'models') {
      if (modelsTab === 'studio' || modelsTab === 'analytics') return 'datasets';
      if (modelsTab === 'training') return 'model-runs';
      return 'reference';
    }
    return 'reference';
  }, [view, modelsTab]);

  const activeSection =
    PRIMARY_SECTIONS.find((s) => s.id === activeSectionId) ?? PRIMARY_SECTIONS[0];

  const unresolvedDetections = useMemo(
    () => detections.filter((d) => d.resolution === 'unresolved').length,
    [detections]
  );

  const pendingRealTasks = useMemo(
    () =>
      labTasks.filter(
        (t) =>
          t.source !== 'fixture-batch' &&
          t.dataOrigin !== 'synthetic' &&
          (t.status === 'unlabeled' || t.status === 'review')
      ).length,
    [labTasks]
  );

  const pendingTrials = useMemo(
    () => trials.filter((t) => t.fieldValidation.outcome === 'Pending').length,
    [trials]
  );

  // Sub-tabs for secondary sections (Datasets manages its own clean Tasks/Review/Releases/Insights/Demo bar)
  const subTabs: SectionSubTab[] = useMemo(() => {
    switch (activeSectionId) {
      case 'datasets':
        if (view === 'lens' || view === 'models') {
          return [
            { key: 'datasets', label: 'Specimen Dataset', targetView: 'datasets' },
            {
              key: 'lens',
              label: 'Detection Lens Queue',
              targetView: 'lens',
              badge: unresolvedDetections > 0 ? unresolvedDetections : undefined,
            },
          ];
        }
        return [];
      case 'care-trials':
        return [
          {
            key: 'log',
            label: 'Follow-ups',
            targetView: 'log',
            badge: pendingTrials > 0 ? pendingTrials : undefined,
          },
          {
            key: 'nutrition',
            label: 'Nutrition',
            targetView: 'nutrition',
          },
          {
            key: 'experiments',
            label: 'Trials & Telemetry',
            targetView: 'experiments',
            badge: overview?.experiments.length,
          },
          { key: 'garden', label: 'Specimens', targetView: 'garden' },
          { key: 'lab', label: 'Simulator (Simulated)', targetView: 'lab' },
        ];
      case 'model-runs':
        return [
          {
            key: 'registry',
            label: 'Registered Runs',
            targetView: 'ml-ops',
            mlSubMode: 'registry',
            badge: overview?.mlRuns.length,
          },
          {
            key: 'paradigms',
            label: 'ML Paradigms',
            targetView: 'ml-ops',
            mlSubMode: 'paradigms',
          },
          {
            key: 'training',
            label: 'Hybrid & Training',
            targetView: 'models',
            modelsTab: 'training',
          },
        ];
      case 'reference':
      default:
        return [
          { key: 'species', label: 'Species Library', targetView: 'species' },
          { key: 'botany', label: 'Botany & Soil Lab (3D)', targetView: 'botany' },
          { key: 'states', label: 'Status Catalog', targetView: 'states' },
          { key: 'rules', label: 'Watering Rules', targetView: 'models', modelsTab: 'rules' },
          {
            key: 'memory',
            label: 'Research Memory',
            targetView: 'memory',
            badge: overview?.memory.length,
          },
          { key: 'data-ops', label: 'Intake & Sources', targetView: 'data-ops' },
          { key: 'mcp', label: 'MCP Server', targetView: 'models', modelsTab: 'mcp' },
        ];
    }
  }, [
    activeSectionId,
    view,
    unresolvedDetections,
    pendingTrials,
    overview?.experiments.length,
    overview?.mlRuns.length,
    overview?.memory.length,
  ]);

  const activeSubTabKey = useMemo(() => {
    if (view === 'care-trials') return 'log';
    if (view === 'model-runs') return mlSubMode;
    if (view === 'reference') return 'species';
    if (view === 'models') return modelsTab;
    if (view === 'ml-ops') return mlSubMode;
    return view;
  }, [view, modelsTab, mlSubMode]);

  const handleSelectSection = (section: PrimarySectionConfig) => {
    setIsFocusMode(false);
    if (section.defaultModelsTab) setModelsTab(section.defaultModelsTab);
    if (section.defaultMlSubMode) setMlSubMode(section.defaultMlSubMode);
    navigate(section.defaultView);
  };

  const handleSelectSubTab = (tab: SectionSubTab) => {
    setIsFocusMode(false);
    if (tab.modelsTab) setModelsTab(tab.modelsTab);
    if (tab.mlSubMode) setMlSubMode(tab.mlSubMode);
    navigate(tab.targetView);
  };

  // Alt+1..4 switches between the 4 primary sections (disabled while typing or in Focus mode)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isFocusMode) return;
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < PRIMARY_SECTIONS.length) {
        e.preventDefault();
        const section = PRIMARY_SECTIONS[idx];
        if (section.defaultModelsTab) setModelsTab(section.defaultModelsTab);
        if (section.defaultMlSubMode) setMlSubMode(section.defaultMlSubMode);
        navigate(section.defaultView);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFocusMode, navigate]);

  const renderDatasetsView = (forcedInitialTab?: DatasetTab) => (
    <DatasetsWorkbench
      initialTab={forcedInitialTab}
      onFocusModeChange={setIsFocusMode}
    />
  );

  const renderActiveView = () => {
    switch (view) {
      case 'datasets':
      case 'overview':
        return renderDatasetsView('tasks');
      case 'releases':
        return renderDatasetsView('releases');
      case 'lens':
        return <DetectionLensView />;
      case 'care-trials':
      case 'log':
        return <ValidationLogView />;
      case 'nutrition':
        return <NutritionCheckupView />;
      case 'experiments':
        return <ResearchPlatformView section="experiments" />;
      case 'garden':
        return <GardenView />;
      case 'lab':
        return <SimulatorView />;
      case 'model-runs':
      case 'ml-ops':
        return mlSubMode === 'paradigms' ? (
          <MlParadigmsPanel
            onOpenReleases={() => navigate('releases')}
            onOpenRegistry={() => setMlSubMode('registry')}
          />
        ) : (
          <ResearchPlatformView section="ml-ops" />
        );
      case 'reference':
      case 'species':
        return <SpeciesView />;
      case 'botany':
        return <BotanySoilLabView />;
      case 'states':
        return <StatusCatalogView />;
      case 'memory':
        return <ResearchPlatformView section="memory" />;
      case 'data-ops':
        return <ResearchPlatformView section="data-ops" />;
      case 'models':
        return (
          <ModelLabView
            forcedTab={modelsTab}
            onTabChange={setModelsTab}
            hideHeaderTabs
          />
        );
      default:
        return renderDatasetsView('tasks');
    }
  };

  const isFocusFullscreen =
    isFocusMode && (view === 'datasets' || view === 'overview' || view === 'releases');

  const activeSubTabLabel =
    subTabs.find((t) => t.key === activeSubTabKey)?.label ?? activeSection.label;

  return (
    <div className="min-h-screen bg-[#F4F3EE] text-[#141E18] flex flex-col md:flex-row">
      {/* Desktop 4-Section Sidebar Rail (hidden in full-viewport Focus Mode without unmounting main content) */}
      {!isFocusFullscreen && (
        <aside className="hidden md:flex md:flex-col md:w-[272px] md:shrink-0 bg-[#F2F0E7] border-r border-[#40543B]/20 sticky top-0 h-screen">
          <div className="px-5 pt-5 pb-4 border-b border-[#40543B]/15">
            <button
              type="button"
              onClick={() => navigate('datasets')}
              className="group flex items-center gap-3 text-left cursor-pointer w-full rounded-xl focus-visible:outline-2 focus-visible:outline-[#263D2C]"
            >
              <span className="w-10 h-10 rounded-[13px] bg-[#FFFDF5] border-[1.5px] border-[#40543B] shadow-[1.5px_2px_0_#40543B] grid place-items-center shrink-0">
                <PeteyLogo size={30} interactive />
              </span>
              <span className="leading-tight min-w-0">
                <span className="block font-serif text-xl font-semibold tracking-[-0.02em] text-[#263D2C]">
                  peteycare
                </span>
                <span className="block type-meta text-[#40543B]">
                  Botanical ML Lab
                </span>
              </span>
            </button>
          </div>

          <nav
            aria-label="PeteyCare Lab workspace"
            className="flex-1 overflow-y-auto px-3.5 py-4 space-y-2.5"
          >
            {PRIMARY_SECTIONS.map((section) => {
              const Icon = section.icon;
              const active = activeSectionId === section.id;
              const badge =
                section.id === 'datasets'
                  ? pendingRealTasks
                  : section.id === 'care-trials'
                    ? pendingTrials
                    : 0;
              return (
                <button
                  key={section.id}
                  type="button"
                  data-active={active ? 'true' : 'false'}
                  onClick={() => handleSelectSection(section)}
                  aria-current={active ? 'page' : undefined}
                  className="petey-sidebar-sticker group w-full flex items-center justify-between gap-2.5 px-3 py-2.5 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#263D2C]"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    {section.logoSrc ? (
                      <span className="petey-sidebar-sticker-icon w-10 h-10 overflow-hidden shrink-0">
                        <img
                          src={section.logoSrc}
                          alt=""
                          aria-hidden="true"
                          className={`w-full h-full object-cover ${section.logoClassName ?? ''}`}
                        />
                      </span>
                    ) : (
                      <span className="petey-sidebar-sticker-icon w-10 h-10 shrink-0 grid place-items-center text-[#263D2C]">
                        <Icon className="w-4.5 h-4.5" aria-hidden="true" />
                      </span>
                    )}
                    <span className="min-w-0">
                      <span
                        className={`block type-label leading-snug truncate text-[#263D2C] ${
                          active ? 'font-semibold tracking-[-0.01em]' : 'font-semibold'
                        }`}
                      >
                        {section.label}
                      </span>
                      <span
                        className={`block type-meta leading-snug truncate mt-0.5 ${
                          active ? 'text-[#263D2C]/85 font-medium' : 'text-[#40543B]/85'
                        }`}
                      >
                        {section.subtitle}
                      </span>
                    </span>
                  </span>

                  {badge > 0 && (
                    <span
                      className={`type-data text-[13px] font-semibold px-1.5 py-0.5 rounded-md border shrink-0 ml-1 ${
                        active
                          ? 'bg-[#FFFDF5] border-[#40543B] text-[#263D2C] shadow-[1px_1.5px_0_#40543B]'
                          : 'bg-[#FFFDF5]/80 border-[#40543B]/30 text-[#263D2C]'
                      }`}
                    >
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="p-3.5 border-t border-[#40543B]/15">
            <button
              type="button"
              onClick={openTour}
              className="mac-button-secondary w-full flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl type-label text-[#141E18] whitespace-nowrap cursor-pointer"
            >
              <Compass className="w-4 h-4 text-[#1E4332] shrink-0" aria-hidden="true" />
              <span>Quick walkthrough</span>
            </button>
          </div>
        </aside>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {!isFocusFullscreen && (
          <header className="sticky top-0 z-30 bg-[#F4F3EE]/95 backdrop-blur-sm border-b border-[#D4D1C7]">
            <div className="min-h-14 py-2 px-3 sm:px-8 flex items-center justify-between gap-2 sm:gap-4">
              <div className="flex items-center gap-2 type-label min-w-0">
                <button
                  type="button"
                  onClick={() => navigate('datasets')}
                  className="group md:hidden inline-flex items-center gap-1.5 font-serif text-base font-semibold text-[#141E18] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <PeteyLogo size={24} interactive />
                  <span>peteycare</span>
                </button>
                <span className="hidden md:inline font-medium text-[#425048]">
                  {activeSection.label}
                </span>
                {activeSubTabLabel !== activeSection.label && (
                  <>
                    <span className="hidden md:inline text-[#9FA695]" aria-hidden="true">
                      /
                    </span>
                    <strong className="hidden md:inline font-semibold text-[#141E18] truncate">
                      {activeSubTabLabel}
                    </strong>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setEngineSheetOpen(true)}
                  className={`mac-button-secondary inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl type-label whitespace-nowrap shrink-0 cursor-pointer ${
                    adapterStatus.available ? 'text-[#1E4332]' : 'text-[#8F241E] border-[#DFB0A7]'
                  }`}
                >
                  <Cpu className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="sm:hidden">
                    {adapterStatus.available ? 'Sim' : 'Offline'}
                  </span>
                  <span className="hidden sm:inline">
                    {adapterStatus.available
                      ? `Simulation · ${ruleVersion}`
                      : 'Live service unavailable'}
                  </span>
                </button>

                {!authLoading &&
                  (user ? (
                    <button
                      type="button"
                      onClick={signOut}
                      title={`Signed in as ${user.email ?? user.displayName ?? 'Researcher'}`}
                      className="mac-button-secondary inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl type-label whitespace-nowrap cursor-pointer"
                    >
                      <span className="hidden sm:inline max-w-[140px] truncate text-[#141E18]">
                        {user.displayName || user.email}
                      </span>
                      <LogOut className="w-4 h-4 text-[#425048]" aria-hidden="true" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={signInWithGoogle}
                      className="wf-cartoon-card mac-button-primary inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl type-label whitespace-nowrap cursor-pointer"
                    >
                      <LogIn className="w-4 h-4" aria-hidden="true" />
                      <span>Sign in</span>
                    </button>
                  ))}
              </div>
            </div>

            {authError && (
              <div className="px-4 sm:px-8 py-2.5 bg-[#FBE4DF] border-t border-[#E4B4AB] type-label text-[#8F241E]">
                {authError}
              </div>
            )}

            {/* Mobile 4-section selector strip */}
            <nav
              aria-label="Mobile workspace sections"
              className="petey-subnav-scroll md:hidden flex items-center gap-2 px-3 pb-2.5 overflow-x-auto"
            >
              {PRIMARY_SECTIONS.map((section) => {
                const Icon = section.icon;
                const active = activeSectionId === section.id;
                return (
                  <button
                    key={section.id}
                    type="button"
                    data-active={active ? 'true' : 'false'}
                    onClick={() => handleSelectSection(section)}
                    aria-current={active ? 'page' : undefined}
                    className="petey-subnav-tab inline-flex items-center gap-2 px-3.5 py-1.5 type-label whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {section.logoSrc ? (
                      <img
                        src={section.logoSrc}
                        alt=""
                        aria-hidden="true"
                        className="w-5 h-5 rounded object-cover shrink-0 bg-[#FFFDF5] border border-[#40543B]/40"
                      />
                    ) : (
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>{section.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Secondary Section Sub-Tabs (only shown when section has sub-tabs) */}
            {subTabs.length > 0 && (
              <nav
                aria-label={`${activeSection.label} views`}
                className="petey-subnav-scroll px-4 sm:px-8 py-2.5 bg-[#F2F0E7]/90 border-t border-[#40543B]/15 flex items-center md:flex-wrap gap-2 overflow-x-auto md:overflow-x-visible"
              >
                {subTabs.map((tab) => {
                  const active = tab.key === activeSubTabKey;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      data-active={active ? 'true' : 'false'}
                      onClick={() => handleSelectSubTab(tab)}
                      aria-current={active ? 'page' : undefined}
                      className="petey-subnav-tab inline-flex items-center gap-2 px-3.5 py-1.5 type-label whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#263D2C]"
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 transition-transform ${
                          active
                            ? 'bg-[#263D2C] scale-110'
                            : 'bg-[#40543B]/30'
                        }`}
                        aria-hidden="true"
                      />
                      <span className={active ? 'font-semibold text-[#263D2C]' : 'font-medium'}>
                        {tab.label}
                      </span>
                      {tab.badge !== undefined && tab.badge > 0 && (
                        <span
                          className={`type-data text-[12px] font-semibold px-1.5 py-0.2 rounded-md border ${
                            active
                              ? 'bg-[#FFFDF5] border-[#40543B] text-[#263D2C] shadow-[1px_1px_0_#40543B]'
                              : 'bg-[#FFFDF5]/80 border-[#40543B]/25 text-[#36473B]'
                          }`}
                        >
                          {tab.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            )}
          </header>
        )}

        <main
          className={
            isFocusFullscreen
              ? 'flex-1 w-full'
              : 'flex-1 w-full max-w-[1360px] mx-auto px-4 sm:px-7 py-6'
          }
        >
          {!isFocusFullscreen && (
            <StorageNoticesBar
              notices={notices}
              onDismiss={dismissNotice}
              onExportBackup={exportTrialsJson}
            />
          )}
          <WorkspaceErrorBoundary
            key={`${activeSectionId}-${activeSubTabKey}`}
            sectionLabel={`${activeSection.label} — ${activeSubTabLabel}`}
          >
            {renderActiveView()}
          </WorkspaceErrorBoundary>

          {!isFocusFullscreen && (
            <footer className="mt-10 pt-5 border-t border-[#D8DAD0] flex flex-wrap items-center justify-between gap-3 type-meta">
              <div className="flex items-center gap-2.5 min-w-0">
                <PeteyLogo size={22} />
                <span className="font-serif text-base font-semibold text-[#141E18]">peteycare</span>
                <span aria-hidden="true" className="text-[#9FA695]">
                  ·
                </span>
                <span>Botanical Data Engineering &amp; Container Hydrology Workbench</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="hidden md:inline">Alt+1–4 switch sections</span>
                <span aria-hidden="true" className="hidden md:inline text-[#9FA695]">
                  ·
                </span>
                <button
                  type="button"
                  onClick={openTour}
                  className="font-semibold text-[#1E4332] hover:underline cursor-pointer"
                >
                  Quick walkthrough
                </button>
              </div>
            </footer>
          )}
        </main>
      </div>

      <WalkthroughModal />
      <EngineModeDrawer />
    </div>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <LabProvider>
        <PlatformProvider>
          <LabShell />
        </PlatformProvider>
      </LabProvider>
    </AuthProvider>
  );
}
