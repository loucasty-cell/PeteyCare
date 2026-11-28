import React, { useMemo, useState } from 'react';
import { LayoutGrid, List, Play, Search } from 'lucide-react';
import { CARE_RULES, URGENCY_ORDER } from '../engine/careEngine';
import { CareRuleDefinition, UrgencyLevel } from '../types/lab';
import { useLab } from '../store/LabContext';
import {
  PageHeader,
  SegmentedControl,
  SegmentedOption,
  UrgencyTag,
} from '../components/UiPrimitives';

type FilterLevel = 'All' | UrgencyLevel;
type LayoutMode = 'list' | 'grid';

const GROUP_DESCRIPTIONS: Record<UrgencyLevel, string> = {
  Emergency: 'Highest-priority overrides that pause routine watering immediately.',
  Today: 'Actionable dry-down or pest cues intended for same-day attention.',
  Check: 'Data quality, drainage, or symptom checks that hold watering until verified.',
  Monitor: 'Environmental shifts and boundary states worth watching over coming days.',
  Routine: 'Default steady-state rule when no alerts or adjustments apply.',
};

export const StatusCatalogView: React.FC = () => {
  const { activePlant, loadRuleFixtureInSimulator } = useLab();
  const [filterLevel, setFilterLevel] = useState<FilterLevel>('All');
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('list');
  const [query, setQuery] = useState('');

  const filterOptions: SegmentedOption<FilterLevel>[] = [
    { value: 'All', label: `All (${CARE_RULES.length})` },
    ...URGENCY_ORDER.map((lvl) => ({
      value: lvl,
      label: `${lvl} (${CARE_RULES.filter((r) => r.level === lvl).length})`,
    })),
  ];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CARE_RULES.filter((rule) => {
      if (filterLevel !== 'All' && rule.level !== filterLevel) return false;
      if (!q) return true;
      return (
        rule.status.toLowerCase().includes(q) ||
        rule.id.toLowerCase().includes(q) ||
        rule.action.toLowerCase().includes(q) ||
        rule.triggerSummary.toLowerCase().includes(q) ||
        rule.triggerRationale.toLowerCase().includes(q) ||
        rule.suggestedCareAdjustment.toLowerCase().includes(q)
      );
    });
  }, [filterLevel, query]);

  const groupedRules = useMemo(() => {
    const levelsToShow =
      filterLevel === 'All' ? URGENCY_ORDER : ([filterLevel] as UrgencyLevel[]);
    return levelsToShow
      .map((level) => ({
        level,
        rules: filtered
          .filter((r) => r.level === level)
          .sort((a, b) => a.order - b.order),
      }))
      .filter((group) => group.rules.length > 0);
  }, [filtered, filterLevel]);

  const renderMetadataBlocks = (rule: CareRuleDefinition, inGrid: boolean) => (
    <dl
      className={
        inGrid
          ? 'space-y-3.5 pt-3.5 border-t border-[#ECECE5]'
          : 'grid grid-cols-1 xl:grid-cols-3 gap-4 xl:gap-6'
      }
    >
      <div>
        <dt className="text-[11px] font-semibold tracking-wide text-[#556258] mb-1">
          Why it triggers
        </dt>
        <dd className="text-[13px] text-[#1B261E] font-medium leading-relaxed">
          {rule.triggerSummary}
        </dd>
        <dd className="mt-1 text-[13px] text-[#556258] leading-relaxed">
          {rule.triggerRationale}
        </dd>
      </div>

      <div>
        <dt className="text-[11px] font-semibold tracking-wide text-[#556258] mb-1">
          Recommended action
        </dt>
        <dd className="text-[13px] text-[#1B261E] font-medium leading-relaxed">
          {rule.action}
        </dd>
        <dd className="mt-1 text-xs text-[#556258]">{rule.timingLabel}</dd>
      </div>

      <div>
        <dt className="text-[11px] font-semibold tracking-wide text-[#224434] mb-1">
          Suggested Care Adjustment
        </dt>
        <dd className="text-[13px] text-[#1B261E] leading-relaxed">
          {rule.suggestedCareAdjustment}
        </dd>
      </div>
    </dl>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="Decision reference"
        title="Status Catalog"
        description={`All ${CARE_RULES.length} care rules from the Petey Plant engine, grouped by urgency while preserving each rule’s exact top-to-bottom evaluation order (#01–#${CARE_RULES.length}).`}
      />

      {/* Filter, Search & Layout Toolbar */}
      <section className="mac-panel p-4 sm:p-5 bg-[#FCFBF8] flex flex-col gap-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <SegmentedControl
            ariaLabel="Filter status catalog by urgency"
            options={filterOptions}
            value={filterLevel}
            onChange={setFilterLevel}
          />

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5">
            <div className="relative flex-1 sm:w-72">
              <Search
                className="w-4 h-4 text-[#556258] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter states, triggers, or adjustments..."
                aria-label="Search status catalog"
                className="mac-input w-full pl-9 pr-3 py-1.5 text-sm"
              />
            </div>

            <div
              role="group"
              aria-label="Catalog layout view"
              className="inline-flex items-center p-1 rounded-[9px] bg-[#E4E6DE] border border-[#D4D7CC] gap-0.5 shrink-0"
            >
              <button
                type="button"
                onClick={() => setLayoutMode('list')}
                aria-pressed={layoutMode === 'list'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  layoutMode === 'list'
                    ? 'bg-white text-[#1B261E] shadow-[0_1px_2px_rgba(27,38,30,0.09)] border border-[#D8DBD0]'
                    : 'text-[#556258] hover:text-[#1B261E] border border-transparent'
                }`}
              >
                <List className="w-3.5 h-3.5" aria-hidden="true" />
                <span>List</span>
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('grid')}
                aria-pressed={layoutMode === 'grid'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  layoutMode === 'grid'
                    ? 'bg-white text-[#1B261E] shadow-[0_1px_2px_rgba(27,38,30,0.09)] border border-[#D8DBD0]'
                    : 'text-[#556258] hover:text-[#1B261E] border border-transparent'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Grid</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Grouped Results */}
      {groupedRules.length === 0 ? (
        <section className="mac-panel p-10 text-center">
          <p className="text-sm font-medium text-[#1B261E]">
            No states match your filter.
          </p>
          <p className="mt-1 text-xs text-[#556258]">
            Try clearing the search query or switching back to All levels.
          </p>
        </section>
      ) : (
        <div className="space-y-7">
          {groupedRules.map(({ level, rules }) => (
            <section key={level} aria-labelledby={`group-heading-${level}`} className="space-y-3">
              {/* Calm Group Section Header */}
              <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <UrgencyTag level={level} compact />
                  <h2
                    id={`group-heading-${level}`}
                    className="font-serif text-xl font-medium text-[#1B261E]"
                  >
                    {level} states
                  </h2>
                  <span className="font-mono text-xs text-[#556258] tabular-nums">
                    {rules.length} {rules.length === 1 ? 'rule' : 'rules'}
                  </span>
                </div>
                <p className="text-xs text-[#556258]">{GROUP_DESCRIPTIONS[level]}</p>
              </div>

              {layoutMode === 'list' ? (
                /* List View: Single flat macOS container with hairline-divided rows */
                <div className="mac-panel overflow-hidden divide-y divide-[#DBDCD3]">
                  {rules.map((rule) => (
                    <article
                      key={rule.id}
                      className="p-5 sm:px-6 hover:bg-[#F7F6F1] transition-colors"
                    >
                      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                        {/* Left Header Column: Order, Title, ID, Mood */}
                        <div className="md:w-56 xl:w-60 shrink-0">
                          <div className="flex items-baseline gap-2.5">
                            <span className="font-mono text-xs font-medium text-[#556258] tabular-nums">
                              #{String(rule.order).padStart(2, '0')}
                            </span>
                            <h3 className="font-serif text-lg font-medium text-[#1B261E] leading-snug">
                              {rule.status}
                            </h3>
                          </div>
                          <p className="mt-1 text-xs text-[#556258]">
                            <span className="font-mono">{rule.id}</span>
                            <span className="mx-1.5" aria-hidden="true">
                              ·
                            </span>
                            <span>
                              {rule.reachable ? 'Reachable via rules' : 'Reference entry'}
                            </span>
                          </p>
                          <p className="mt-1 text-[11px] text-[#556258] leading-relaxed">
                            {rule.expressionCue}
                          </p>
                        </div>

                        {/* Middle Aligned Metadata Columns */}
                        <div className="flex-1 min-w-0">
                          {renderMetadataBlocks(rule, false)}
                        </div>

                        {/* Right Action */}
                        <div className="shrink-0 md:pt-0.5">
                          <button
                            type="button"
                            onClick={() => loadRuleFixtureInSimulator(rule.id)}
                            title={`Load representative ${rule.status} fixture on ${activePlant.name}`}
                            className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer"
                          >
                            <Play className="w-3 h-3 text-[#224434]" aria-hidden="true" />
                            <span>Load case</span>
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                /* Grid View: Flat single-elevation cards directly on canvas (zero nesting) */
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                  {rules.map((rule) => (
                    <article
                      key={rule.id}
                      className="mac-panel p-5 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-3.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-baseline gap-2">
                              <span className="font-mono text-xs font-medium text-[#556258] tabular-nums">
                                #{String(rule.order).padStart(2, '0')}
                              </span>
                              <h3 className="font-serif text-xl font-medium text-[#1B261E] leading-snug">
                                {rule.status}
                              </h3>
                            </div>
                            <p className="mt-0.5 text-xs text-[#556258]">
                              <span className="font-mono">{rule.id}</span>
                              <span className="mx-1.5" aria-hidden="true">
                                ·
                              </span>
                              <span>
                                {rule.reachable ? 'Reachable via rules' : 'Reference entry'}
                              </span>
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => loadRuleFixtureInSimulator(rule.id)}
                            title={`Load representative ${rule.status} fixture on ${activePlant.name}`}
                            className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Play className="w-3 h-3 text-[#224434]" aria-hidden="true" />
                            <span>Load case</span>
                          </button>
                        </div>

                        {renderMetadataBlocks(rule, true)}
                      </div>

                      <p className="pt-3 border-t border-[#ECECE5] text-[11px] text-[#556258]">
                        Specimen cue: {rule.expressionCue}
                      </p>
                    </article>
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
};
