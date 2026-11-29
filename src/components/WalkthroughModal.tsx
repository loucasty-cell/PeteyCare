import React, { useEffect, useState } from 'react';
import { ArrowRight, X } from 'lucide-react';
import { useLab } from '../store/LabContext';
import { PeteyLogo } from './PeteyLogo';

const STEPS = [
  {
    title: 'Meet your specimen',
    body: 'Choose any plant from the stage switcher or Test Specimens. Each specimen keeps its own confirmed or unknown species, pot volume (L), growing conditions, and independent trial history.',
    actionLabel: 'Continue',
  },
  {
    title: 'Simulate hydrology & care conditions',
    body: 'Test soil hydraulic conductivity (K_sat), moisture diffusion waves, NPK nutrient profiles, or stale sensors. Every chart and 3D chamber updates from deterministic scientific models with explicit provenance.',
    actionLabel: 'Continue',
  },
  {
    title: 'Freeze trials & export lab reports',
    body: 'Save immutable care trials, export high-resolution 3D specimen plates or CSV/JSON datasets, and verify field outcomes in the Validation Log—past records stay intact even if you edit the plant later.',
    actionLabel: 'Open Care Simulator',
  },
];

export const WalkthroughModal: React.FC = () => {
  const { tourOpen, closeTour, navigate } = useLab();
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!tourOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setStep(0);
        closeTour();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tourOpen, closeTour]);

  if (!tourOpen) return null;

  const current = STEPS[step];
  const isLast = step === STEPS.length - 1;

  const handleClose = () => {
    setStep(0);
    closeTour();
  };

  const handleNext = () => {
    if (isLast) {
      setStep(0);
      closeTour();
      navigate('lab');
    } else {
      setStep((s) => s + 1);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1B261E]/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="walkthrough-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="mac-panel bg-[#FCFBF8] w-full max-w-md overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#DBDCD3] bg-[#F4F3EE]">
          <div className="flex items-center gap-2.5">
            <PeteyLogo size={26} />
            <span className="font-mono text-xs font-medium text-[#556258] tabular-nums">
              PeteyCare Lab · Step {step + 1} of {STEPS.length}
            </span>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close walkthrough"
            className="p-1.5 rounded-md text-[#556258] hover:text-[#1B261E] hover:bg-black/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6">
          <h2 id="walkthrough-title" className="font-serif text-2xl font-medium text-[#1B261E]">
            {current.title}
          </h2>
          <p className="mt-3 text-sm text-[#556258] leading-relaxed">{current.body}</p>

          <div className="mt-6 flex items-center gap-1.5" aria-hidden="true">
            {STEPS.map((_, idx) => (
              <span
                key={idx}
                className={`h-1.5 rounded-[3px] transition-all ${
                  idx === step ? 'w-7 bg-[#1E4332]' : 'w-2 bg-[#D3D6CA]'
                }`}
              />
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between px-6 py-4 border-t border-[#DBDCD3] bg-[#F4F3EE]">
          <button
            type="button"
            onClick={handleClose}
            className="mac-button-secondary px-3.5 py-2 rounded-lg text-sm font-semibold cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleNext}
            className="mac-button-primary inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer"
          >
            <span>{current.actionLabel}</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
