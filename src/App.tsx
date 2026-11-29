import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Cpu,
  FlaskConical,
  LayoutDashboard,
  LogIn,
  LogOut,
  ScanSearch,
  Sliders,
  Sprout,
} from 'lucide-react';
import { PeteyLogo } from './components/PeteyLogo';
import { AuthProvider, useAuth } from './store/AuthContext';
import { LabProvider, useLab } from './store/LabContext';
import { PlatformProvider, usePlatform } from './store/PlatformContext';
import { ViewId } from './types/lab';
import { auditPeteyPlantManifest } from './store/datasetDb';
import {
  EngineModeDrawer,
  StorageNoticesBar,
  WorkflowBar,
  WorkflowStepItem,
} from './components/UiPrimitives';
import { WorkspaceErrorBoundary } from './components/WorkspaceErrorBoundary';
import { WalkthroughModal } from './components/WalkthroughModal';
import { MlParadigmsPanel } from './components/MlParadigmsPanel';
import { SimulatorView } from './views/SimulatorView';
import { GardenView } from './views/GardenView';
import { SpeciesView } from './views/SpeciesView';
import { BotanySoilLabView } from './views/BotanySoilLabView';
import { StatusCatalogView } from './views/StatusCatalogView';
import { DetectionLensView } from './views/DetectionLensView';
import { LabTab, ModelLabView } from './views/ModelLabView';
import { ValidationLogView } from './views/ValidationLogView';
import { ResearchPlatformView } from './views/ResearchPlatformView';

type HubId = 'operations' | 'labeling' | 'models-releases' | 'botany-ref' | 'sandbox';
type MlOpsSubMode = 'paradigms' | 'registry';

interface HubSubTab {
  key: string;
  label: string;
  targetView: ViewId;
  modelsTab?: LabTab;
  mlSubMode?: MlOpsSubMode;
  badge?: number;
}

interface HubConfig {
  id: HubId;
  label: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
  defaultView: ViewId;
  defaultModelsTab?: LabTab;
  defaultMlSubMode?: MlOpsSubMode;
}

const HUBS: HubConfig[] = [
  {
    id: 'operations',
    label: 'Operations',
    subtitle: 'Overview, intake & protocols',
    icon: LayoutDashboard,
    defaultView: 'overview',
  },
  {
    id: 'labeling',
    label: 'Detection & Labeling',
    subtitle: 'Lens queue, ROI & analytics',
    icon: ScanSearch,
    defaultView: 'lens',
  },
  {
    id: 'models-releases',
    label: 'Models & Releases',
    subtitle: 'ML paradigms, Gold gate & MCP',
    icon: FlaskConical,
    defaultView: 'ml-ops',
    defaultMlSubMode: 'paradigms',
  },
  {
    id: 'botany-ref',
    label: 'Botany & Reference',
    subtitle: '3D hydrology, species & memory',
    icon: Sprout,
    defaultView: 'botany',
  },
  {
    id: 'sandbox',
    label: 'Care Sandbox',
    subtitle: '3D simulator, plants & log',
    icon: Sliders,
    defaultView: 'lab',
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
  const [mlSubMode, setMlSubMode] = useState<MlOpsSubMode>('paradigms');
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

  const activeHubId: HubId = useMemo(() => {
    if (view === 'overview' || view === 'data-ops' || view === 'experiments') {
      return 'operations';
    }
    if (view === 'lens') return 'labeling';
    if (view === 'models') {
      return modelsTab === 'studio' || modelsTab === 'analytics'
        ? 'labeling'
        : 'models-releases';
    }
    if (view === 'ml-ops' || view === 'releases') return 'models-releases';
    if (view === 'botany' || view === 'species' || view === 'states' || view === 'memory') {
      return 'botany-ref';
    }
    return 'sandbox';
  }, [view, modelsTab]);

  const activeHub = HUBS.find((h) => h.id === activeHubId) ?? HUBS[0];

  // Live queue metrics for workflow ribbon & badges
  const unresolvedDetections = useMemo(
    () => detections.filter((d) => d.resolution === 'unresolved').length,
    [detections]
  );

  const pendingAnnotations = useMemo(
    () =>
      labTasks.filter(
        (t) =>
          t.status === 'unlabeled' ||
          t.status === 'review' ||
          t.proposalStatus === 'pending_human_approval'
      ).length,
    [labTasks]
  );

  const manifestAudit = useMemo(() => auditPeteyPlantManifest(labTasks), [labTasks]);

  const pendingTrials = useMemo(
    () => trials.filter((t) => t.fieldValidation.outcome === 'Pending').length,
    [trials]
  );

  const subTabs: HubSubTab[] = useMemo(() => {
    switch (activeHubId) {
      case 'operations':
        return [
          { key: 'overview', label: 'Overview', targetView: 'overview' },
          { key: 'data-ops', label: 'Data Intake & Quality', targetView: 'data-ops' },
          {
            key: 'experiments',
            label: 'Experiments & Telemetry',
            targetView: 'experiments',
            badge: overview?.experiments.length,
          },
        ];
      case 'labeling':
        return [
          {
            key: 'lens',
            label: 'Detection Lens',
            targetView: 'lens',
            badge: unresolvedDetections > 0 ? unresolvedDetections : undefined,
          },
          {
            key: 'studio',
            label: 'Annotation Studio',
            targetView: 'models',
            modelsTab: 'studio',
            badge: pendingAnnotations > 0 ? pendingAnnotations : undefined,
          },
          {
            key: 'analytics',
            label: 'Dataset Analytics',
            targetView: 'models',
            modelsTab: 'analytics',
          },
        ];
      case 'models-releases':
        return [
          {
            key: 'paradigms',
            label: 'ML Paradigms & Time-Series',
            targetView: 'ml-ops',
            mlSubMode: 'paradigms',
          },
          {
            key: 'registry',
            label: 'ML Registry',
            targetView: 'ml-ops',
            mlSubMode: 'registry',
            badge: overview?.mlRuns.length,
          },
          {
            key: 'releases',
            label: 'Gold Releases',
            targetView: 'releases',
          },
          {
            key: 'training',
            label: 'Hybrid & Training',
            targetView: 'models',
            modelsTab: 'training',
          },
          {
            key: 'rules',
            label: 'Watering Rules',
            targetView: 'models',
            modelsTab: 'rules',
          },
          {
            key: 'mcp',
            label: 'MCP Server',
            targetView: 'models',
            modelsTab: 'mcp',
          },
        ];
      case 'botany-ref':
        return [
          { key: 'botany', label: 'Botany & Soil Lab (3D)', targetView: 'botany' },
          { key: 'species', label: 'Species Library', targetView: 'species' },
          { key: 'states', label: 'Status Catalog', targetView: 'states' },
          {
            key: 'memory',
            label: 'Research Memory',
            targetView: 'memory',
            badge: overview?.memory.length,
          },
        ];
      case 'sandbox':
      default:
        return [
          { key: 'lab', label: 'Care Simulator (3D)', targetView: 'lab' },
          { key: 'garden', label: 'Test Specimens', targetView: 'garden' },
          {
            key: 'log',
            label: 'Validation Log',
            targetView: 'log',
            badge: trials.length > 0 ? trials.length : undefined,
          },
        ];
    }
  }, [
    activeHubId,
    overview?.experiments.length,
    overview?.mlRuns.length,
    overview?.memory.length,
    unresolvedDetections,
    pendingAnnotations,
    trials.length,
  ]);

  const activeSubTabKey = useMemo(() => {
    if (view === 'models') return modelsTab;
    if (view === 'ml-ops') return mlSubMode;
    return view;
  }, [view, modelsTab, mlSubMode]);

  const handleSelectHub = (hub: HubConfig) => {
    if (hub.defaultModelsTab) setModelsTab(hub.defaultModelsTab);
    if (hub.defaultMlSubMode) setMlSubMode(hub.defaultMlSubMode);
    navigate(hub.defaultView);
  };

  const handleSelectSubTab = (tab: HubSubTab) => {
    if (tab.modelsTab) setModelsTab(tab.modelsTab);
    if (tab.mlSubMode) setMlSubMode(tab.mlSubMode);
    navigate(tab.targetView);
  };

  // Real-world desktop ergonomics: Alt+1..5 switches between the 5 workflow hubs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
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
      if (idx >= 0 && idx < HUBS.length) {
        e.preventDefault();
        const hub = HUBS[idx];
        if (hub.defaultModelsTab) setModelsTab(hub.defaultModelsTab);
        if (hub.defaultMlSubMode) setMlSubMode(hub.defaultMlSubMode);
        navigate(hub.defaultView);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate]);

  const workflowSteps: WorkflowStepItem[] = useMemo(
    () => [
      {
        stepNumber: 1,
        label: 'Ingest & Audit',
        countLabel: `${overview?.sources.length ?? 0} sources`,
        targetView: 'data-ops',
        active: view === 'overview' || view === 'data-ops' || view === 'experiments',
        needsAttention: false,
      },
      {
        stepNumber: 2,
        label: 'Triage Detections',
        countLabel: `${unresolvedDetections} open`,
        targetView: 'lens',
        active: view === 'lens',
        needsAttention: unresolvedDetections > 0,
      },
      {
        stepNumber: 3,
        label: 'Annotate & Verify',
        countLabel: `${pendingAnnotations} pending`,
        targetView: 'models',
        active: view === 'models' && (modelsTab === 'studio' || modelsTab === 'analytics'),
        needsAttention: pendingAnnotations > 0,
      },
      {
        stepNumber: 4,
        label: 'Train & Release',
        countLabel: `${manifestAudit.eligibleCount} Gold`,
        targetView: 'releases',
        active:
          view === 'ml-ops' ||
          view === 'releases' ||
          (view === 'models' &&
            (modelsTab === 'training' || modelsTab === 'rules' || modelsTab === 'mcp')),
        needsAttention: manifestAudit.releaseBlocked,
      },
      {
        stepNumber: 5,
        label: 'Validate Care',
        countLabel: `${pendingTrials} pending`,
        targetView: 'lab',
        active: view === 'lab' || view === 'garden' || view === 'log',
        needsAttention: pendingTrials > 0,
      },
    ],
    [
      overview?.sources.length,
      unresolvedDetections,
      pendingAnnotations,
      manifestAudit.eligibleCount,
      manifestAudit.releaseBlocked,
      pendingTrials,
      view,
      modelsTab,
    ]
  );

  const nextAction = useMemo(() => {
    if (unresolvedDetections > 0) {
      return {
        label: 'Review Lens queue',
        detail: `${unresolvedDetections} unresolved detection${unresolvedDetections === 1 ? '' : 's'} waiting for human confirmation`,
        targetView: 'lens' as ViewId,
        urgency: 'attention' as const,
      };
    }
    if (pendingAnnotations > 0) {
      return {
        label: 'Open Annotation Studio',
        detail: `${pendingAnnotations} task${pendingAnnotations === 1 ? '' : 's'} pending ROI review or approval`,
        targetView: 'models' as ViewId,
        urgency: 'attention' as const,
      };
    }
    if (manifestAudit.releaseBlocked) {
      return {
        label: 'Check Gold Release Gate',
        detail: `${manifestAudit.eligibleCount} Gold-eligible rows · clear blockers to ship PeteyPlant manifest`,
        targetView: 'releases' as ViewId,
        urgency: 'attention' as const,
      };
    }
    if (pendingTrials > 0) {
      return {
        label: 'Record field outcome',
        detail: `${pendingTrials} saved care trial${pendingTrials === 1 ? '' : 's'} awaiting follow-up validation`,
        targetView: 'log' as ViewId,
        urgency: 'normal' as const,
      };
    }
    return {
      label: 'Inspect ML Paradigms',
      detail: 'All queues clear — review dry-down forecasting & calibration fit',
      targetView: 'ml-ops' as ViewId,
      urgency: 'normal' as const,
    };
  }, [
    unresolvedDetections,
    pendingAnnotations,
    manifestAudit.releaseBlocked,
    manifestAudit.eligibleCount,
    pendingTrials,
  ]);

  const handleWorkflowNavigate = (target: ViewId) => {
    if (target === 'models') {
      setModelsTab('studio');
    } else if (target === 'ml-ops') {
      setMlSubMode('paradigms');
    }
    navigate(target);
  };

  const renderActiveView = () => {
    switch (view) {
      case 'overview':
        return <ResearchPlatformView section="overview" />;
      case 'data-ops':
        return <ResearchPlatformView section="data-ops" />;
      case 'experiments':
        return <ResearchPlatformView section="experiments" />;
      case 'ml-ops':
        return mlSubMode === 'paradigms' ? (
          <MlParadigmsPanel
            onOpenReleases={() => navigate('releases')}
            onOpenRegistry={() => setMlSubMode('registry')}
          />
        ) : (
          <ResearchPlatformView section="ml-ops" />
        );
      case 'memory':
        return <ResearchPlatformView section="memory" />;
      case 'releases':
        return <ResearchPlatformView section="releases" />;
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
        return (
          <ModelLabView
            forcedTab={modelsTab}
            onTabChange={setModelsTab}
            hideHeaderTabs
          />
        );
      case 'log':
        return <ValidationLogView />;
      case 'lab':
      default:
        return <SimulatorView />;
    }
  };

  const activeSubTabLabel =
    subTabs.find((t) => t.key === activeSubTabKey)?.label ?? activeHub.label;

  return (
    <div className="min-h-screen bg-[#F4F3EE] text-[#162019] flex flex-col md:flex-row">
      {/* Desktop 5-Hub Sidebar Rail */}
      <aside className="hidden md:flex md:flex-col md:w-[252px] md:shrink-0 bg-[#EAECE5] border-r border-[#D4D7CC] sticky top-0 h-screen">
        {/* Brand lockup */}
        <div className="px-5 pt-5 pb-4 border-b border-[#D4D7CC]">
          <button
            type="button"
            onClick={() => navigate('overview')}
            className="group flex items-center gap-3 text-left cursor-pointer w-full rounded-[10px] focus-visible:outline-2 focus-visible:outline-[#1E4332]"
          >
            <span className="w-11 h-11 rounded-[11px] bg-[#FCFBF8] border border-[#C6D1C0] shadow-[0_1px_2px_rgba(22,32,25,0.08)] grid place-items-center shrink-0">
              <PeteyLogo size={36} interactive />
            </span>
            <span className="leading-tight min-w-0">
              <span className="block font-serif text-[21px] font-medium tracking-[-0.02em] text-[#162019]">
                peteycare
              </span>
              <span className="block text-xs font-semibold tracking-wide text-[#4B5950]">
                Botanical ML Lab
              </span>
            </span>
          </button>
        </div>

        {/* 5 Focused Workflow Hubs */}
        <nav
          aria-label="PeteyCare Lab 5-hub workspace"
          className="flex-1 overflow-y-auto px-3.5 py-4 space-y-1.5"
        >
          <p className="px-2.5 pb-1.5 text-xs font-semibold text-[#4B5950]">
            Workflow hubs
          </p>
          {HUBS.map((hub) => {
            const Icon = hub.icon;
            const active = activeHubId === hub.id;
            const hubBadge =
              hub.id === 'labeling'
                ? unresolvedDetections + pendingAnnotations
                : hub.id === 'sandbox'
                  ? pendingTrials
                  : 0;
            return (
              <button
                key={hub.id}
                type="button"
                onClick={() => handleSelectHub(hub)}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-start justify-between gap-2.5 px-3 py-2.5 rounded-[9px] text-left transition-colors cursor-pointer border ${
                  active
                    ? 'bg-[#D7E2D3] border-[#B4C8AE] text-[#162019]'
                    : 'bg-transparent border-transparent text-[#334138] hover:bg-[#DFE5DA] hover:text-[#162019]'
                }`}
              >
                <span className="flex items-start gap-2.5 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      active ? 'text-[#1E4332]' : 'text-[#4B5950]'
                    }`}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold leading-snug truncate">
                      {hub.label}
                    </span>
                    <span className="block text-xs text-[#4B5950] leading-snug truncate mt-0.5">
                      {hub.subtitle}
                    </span>
                  </span>
                </span>
                {hubBadge > 0 && (
                  <span className="font-mono text-xs font-semibold text-[#1E4332] bg-[#FCFBF8] border border-[#BFD3BA] px-1.5 py-0.5 rounded tabular-nums shrink-0">
                    {hubBadge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom walkthrough button */}
        <div className="p-3.5 border-t border-[#D4D7CC]">
          <button
            type="button"
            onClick={openTour}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[8px] text-[13px] font-semibold text-[#334138] hover:bg-[#DFE5DA] hover:text-[#162019] transition-colors cursor-pointer"
          >
            <Compass className="w-4 h-4 text-[#1E4332] shrink-0" aria-hidden="true" />
            <span>Quick walkthrough</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 bg-[#F4F3EE] border-b border-[#D8DAD0]">
          <div className="h-14 px-4 sm:px-7 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm min-w-0">
              <button
                type="button"
                onClick={() => navigate('overview')}
                className="group md:hidden inline-flex items-center gap-2 font-serif text-lg font-medium text-[#162019] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <PeteyLogo size={26} interactive />
                <span>peteycare</span>
              </button>
              <span className="hidden md:inline font-medium text-[#4B5950]">
                {activeHub.label}
              </span>
              <span className="hidden md:inline text-[#9FA695]" aria-hidden="true">
                /
              </span>
              <strong className="hidden md:inline font-semibold text-[#162019] truncate">
                {activeSubTabLabel}
              </strong>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setEngineSheetOpen(true)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-[8px] border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  adapterStatus.available
                    ? 'bg-[#E3ECE0] border-[#BFD3BA] text-[#1E4332] hover:bg-[#D8E5D4]'
                    : 'bg-[#FBE4DF] border-[#E4B4AB] text-[#8F241E] hover:bg-[#F5D3CC]'
                }`}
              >
                <Cpu className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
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
                    className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    <span className="hidden sm:inline max-w-[140px] truncate text-[#162019]">
                      {user.displayName || user.email}
                    </span>
                    <LogOut className="w-3.5 h-3.5 text-[#4B5950]" aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={signInWithGoogle}
                    className="mac-button-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Sign in</span>
                  </button>
                ))}
            </div>
          </div>

          {authError && (
            <div className="px-4 sm:px-7 py-2 bg-[#FBE4DF] border-t border-[#E4B4AB] text-xs font-medium text-[#8F241E]">
              {authError}
            </div>
          )}

          {/* Mobile 5-Hub selector strip */}
          <nav
            aria-label="Mobile workflow hubs"
            className="md:hidden flex items-center gap-1.5 px-3 pb-2.5 overflow-x-auto"
          >
            {HUBS.map((hub) => {
              const active = activeHubId === hub.id;
              return (
                <button
                  key={hub.id}
                  type="button"
                  onClick={() => handleSelectHub(hub)}
                  aria-current={active ? 'page' : undefined}
                  className={`px-3 py-1.5 rounded-[7px] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#1E4332] text-white'
                      : 'bg-[#EAECE5] text-[#334138]'
                  }`}
                >
                  {hub.label}
                </button>
              );
            })}
          </nav>

          {/* Focused Hub Sub-Tab Strip */}
          <nav
            aria-label={`${activeHub.label} views`}
            className="px-4 sm:px-7 py-2 bg-[#FCFBF8] border-t border-[#D8DAD0] flex items-center gap-1.5 overflow-x-auto"
          >
            {subTabs.map((tab) => {
              const active = tab.key === activeSubTabKey;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => handleSelectSubTab(tab)}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-[7px] border text-[13px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#1E4332] border-[#153124] text-white'
                      : 'bg-white border-[#D8DAD0] text-[#334138] hover:bg-[#F4F3EE] hover:text-[#162019]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.badge !== undefined && tab.badge > 0 && (
                    <span
                      className={`font-mono text-xs tabular-nums ${
                        active ? 'text-[#CFE0D4]' : 'text-[#4B5950]'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </header>

        <main className="flex-1 w-full max-w-[1360px] mx-auto px-4 sm:px-7 py-6">
          <WorkflowBar
            steps={workflowSteps}
            nextAction={nextAction}
            onNavigate={handleWorkflowNavigate}
          />
          <StorageNoticesBar
            notices={notices}
            onDismiss={dismissNotice}
            onExportBackup={exportTrialsJson}
          />
          <WorkspaceErrorBoundary
            key={`${activeHubId}-${activeSubTabKey}`}
            sectionLabel={`${activeHub.label} — ${activeSubTabLabel}`}
          >
            {renderActiveView()}
          </WorkspaceErrorBoundary>

          <footer className="mt-10 pt-5 border-t border-[#D8DAD0] flex flex-wrap items-center justify-between gap-3 text-xs text-[#4B5950]">
            <div className="flex items-center gap-2.5 min-w-0">
              <PeteyLogo size={22} />
              <span className="font-serif text-sm font-medium text-[#162019]">peteycare</span>
              <span aria-hidden="true" className="text-[#9FA695]">
                ·
              </span>
              <span>Botanical Data Engineering &amp; Container Hydrology Workbench</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
              <span className="hidden md:inline">Alt+1–5 switch hubs</span>
              <span aria-hidden="true" className="hidden md:inline text-[#9FA695]">
                ·
              </span>
              <button
                type="button"
                onClick={openTour}
                className="font-sans font-semibold text-[#1E4332] hover:underline cursor-pointer"
              >
                Quick walkthrough
              </button>
            </div>
          </footer>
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
