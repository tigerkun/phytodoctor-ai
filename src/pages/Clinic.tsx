import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { 
  Camera, 
  Info, 
  Leaf, 
  MessageCircle, 
  Sprout, 
  X, 
  AlertTriangle, 
  ShieldCheck, 
  Microscope, 
  Database, 
  Check, 
  ExternalLink, 
  RefreshCw 
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { identifyPlant, type PlantScanReport, } from '../services/geminiService';
import { classifyScanError, supportQuery, type ScanRecovery } from '../lib/scanRecovery';
import { clamp } from '../lib/scoreGuards';
import { NotificationContainer, type RewardToast } from '../components/game/RewardNotification';
import { COMMON_REWARDS } from '../game/rewardUtils';
import PageWrapper from '../components/home/PageWrapper';
import { useToast } from '../components/Toast';
import { GameService } from '../services/gameService';
import { useGeolocation } from '../hooks/useGeolocation';
import { prepareScanImage } from '../utils/imagePipeline';
import NonPlantReport from '../components/scan/NonPlantReport';
import { CaseStudy } from '../components/CaseStudy';

/**
 * Antique Brass Balance Scale Gauge
 * Stylizes diagnostic certainty as an authentic mechanical balance scale.
 * Children render inside the brass housing — the confidence breakdown
 * collapses into the instrument it explains.
 */
function AntiqueBrassScale({ confidencePct, children }: { confidencePct: number | null; children?: React.ReactNode }) {
  // Null is honest: the model offered no confidence and no differential did
  // either. The needle rests rather than borrowing the old invented 88.
  const pct = confidencePct === null ? 10 : clamp(confidencePct, 10, 100);
  // Pointer angle: 50% is center (0 deg), 10% is -24 deg, 100% is +24 deg
  const needleAngle = ((pct - 50) / 50) * 24;
  // Beam tilt: physical equilibrium balancing towards certainty
  const beamTilt = clamp(((pct - 50) / 50) * 5, -5, 5);

  return (
    <div 
      className="brass-scale-gauge rounded-2xl p-3 flex flex-col items-center justify-between shadow-md min-w-[210px] w-full sm:w-auto"
      role="meter"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={`Diagnostic Certainty Balance Scale: ${pct}%`}
    >
      <div className="flex items-center justify-between w-full text-[9px] font-black uppercase tracking-wider text-[#785a1a] dark:text-[#caa651] px-1">
        <span>Certainty Scale</span>
        <span className="font-mono text-[11px] font-bold text-[#2d2214] dark:text-[#f4edd9]">{pct}%</span>
      </div>

      {/* Antique Brass Balance SVG */}
      <div className="relative w-full h-[58px] my-1 flex items-center justify-center">
        <svg viewBox="0 0 160 56" className="w-full h-full" aria-hidden="true">
          {/* Calibrated dial arc positioned above fulcrum */}
          <path
            d="M 38 18 Q 80 8 122 18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            className="text-[#b89542]/50"
          />
          {/* Calibration ticks aligned with needle sweep */}
          <line x1="42" y1="16" x2="45" y2="20" stroke="currentColor" strokeWidth="1" className="text-[#b89542]/70" />
          <line x1="60" y1="13" x2="62" y2="17" stroke="currentColor" strokeWidth="1" className="text-[#b89542]/60" />
          <line x1="80" y1="8" x2="80" y2="13" stroke="currentColor" strokeWidth="1.5" className="text-[#b89542]" />
          <line x1="100" y1="13" x2="98" y2="17" stroke="currentColor" strokeWidth="1" className="text-[#b89542]/60" />
          <line x1="118" y1="16" x2="115" y2="20" stroke="currentColor" strokeWidth="1" className="text-[#b89542]/70" />

          {/* Central Pillar / Stand */}
          <rect x="78" y="24" width="4" height="24" rx="1" fill="url(#brassBeamGrad)" />
          <ellipse cx="80" cy="48" rx="16" ry="3.5" fill="url(#brassBeamGrad)" stroke="#634b0f" strokeWidth="0.8" />
          
          {/* Tilting Crossbeam & Suspended Pans */}
          <g transform={`rotate(${beamTilt} 80 24)`} style={{ transition: 'transform 0.8s ease-out' }}>
            <line x1="26" y1="24" x2="134" y2="24" stroke="url(#brassBeamGrad)" strokeWidth="3" strokeLinecap="round" />
            <circle cx="30" cy="24" r="1.5" fill="#634b0f" />
            <circle cx="130" cy="24" r="1.5" fill="#634b0f" />

            {/* Left suspension strings & pan */}
            <line x1="30" y1="24" x2="21" y2="39" stroke="#8a6c33" strokeWidth="0.8" />
            <line x1="30" y1="24" x2="39" y2="39" stroke="#8a6c33" strokeWidth="0.8" />
            <path d="M 19 39 Q 30 45 41 39 Z" fill="url(#brassPanGrad)" stroke="#634b0f" strokeWidth="0.8" />

            {/* Right suspension strings & pan */}
            <line x1="130" y1="24" x2="121" y2="39" stroke="#8a6c33" strokeWidth="0.8" />
            <line x1="130" y1="24" x2="139" y2="39" stroke="#8a6c33" strokeWidth="0.8" />
            <path d="M 119 39 Q 130 45 141 39 Z" fill="url(#brassPanGrad)" stroke="#634b0f" strokeWidth="0.8" />
          </g>

          {/* Central Pivot Hub */}
          <circle cx="80" cy="24" r="3.5" fill="#634b0f" stroke="#caa651" strokeWidth="1" />

          {/* Pointer needle pivoting from fulcrum upwards to calibrated arc */}
          <g transform={`rotate(${needleAngle} 80 24)`} style={{ transition: 'transform 0.8s cubic-bezier(0.34, 1.56, 0.64, 1)' }}>
            <line x1="80" y1="24" x2="80" y2="9" stroke="#b91c1c" strokeWidth="1.5" strokeLinecap="round" />
            <circle cx="80" cy="8.5" r="1.5" fill="#ef4444" />
          </g>

          {/* Pure SVG gradients */}
          <defs>
            <linearGradient id="brassBeamGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#f7e1a0" />
              <stop offset="50%" stopColor="#b89542" />
              <stop offset="100%" stopColor="#634b0f" />
            </linearGradient>
            <linearGradient id="brassPanGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#eed794" />
              <stop offset="100%" stopColor="#9a7726" />
            </linearGradient>
          </defs>
        </svg>
      </div>

      <span className="text-[8px] font-black uppercase tracking-wider text-[#5f7161] dark:text-[#9caf88]">
        {pct >= 85 ? 'Empirical Equilibrium' : pct >= 65 ? 'Probable Alignment' : 'Inconclusive Balance'}
      </span>
      {children}
    </div>
  );
}

/**
 * On-device photo metrics for the confidence breakdown. These are honest
 * measurements off the prepared scan image, not a second AI opinion: the
 * model reports one species-match confidence, and the scanReport contract
 * deliberately refuses invented certainty (see scanReport.ts's note on the
 * removed fake 88%). Sharpness is neighbour-difference variance on a small
 * grayscale pass (a cheap Laplacian proxy); exposure is mean luma scored by
 * distance from the band where leaf detail survives.
 */
interface PhotoQuality {
  sharpness: number;
  exposure: number;
}

async function measurePhotoQuality(dataUrl: string): Promise<PhotoQuality> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('image decode failed'));
    img.src = dataUrl;
  });
  const edge = 256;
  const canvas = document.createElement('canvas');
  canvas.width = edge;
  canvas.height = edge;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('canvas unavailable');
  const scale = Math.min(edge / img.width, edge / img.height, 1);
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  const luma = new Float32Array(w * h);
  let sum = 0;
  for (let i = 0; i < w * h; i++) {
    const v = 0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2];
    luma[i] = v;
    sum += v;
  }
  const mean = sum / (w * h);

  // Neighbour-difference variance: blur flattens it, leaf texture raises it.
  let diffSum = 0;
  let diffSqSum = 0;
  let n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 1; x < w; x++) {
      const d = Math.abs(luma[y * w + x] - luma[y * w + x - 1]);
      diffSum += d;
      diffSqSum += d * d;
      n++;
    }
  }
  const diffMean = diffSum / n;
  const sharpnessRaw = diffSqSum / n - diffMean * diffMean;
  // Calibrated against the 2048px prepareScanImage output: JPEG-soft leaves
  // land ~20-80, crisp foliage ~200-900. Held away from 0 and 100.
  const sharpness = clamp(Math.round(Math.log2(1 + sharpnessRaw / 12) * 21), 4, 98);

  // Exposure: detail survives roughly 90-190 mean luma; score decays with
  // distance outside that band.
  const exposure = clamp(Math.round(100 - Math.max(0, Math.abs(mean - 140) - 50) * 0.9), 5, 98);
  return { sharpness, exposure };
}

const QUALITY_BANDS = [
  { min: 80, label: 'strong', bar: 'bg-[#5A9E5A]', text: 'text-[#3D7651] dark:text-[#8FB58F]' },
  { min: 50, label: 'fair', bar: 'bg-[#D4A843]', text: 'text-[#7a602f] dark:text-[#E8C97A]' },
  { min: 0, label: 'low', bar: 'bg-[#C45B4A]', text: 'text-[#8f2f26] dark:text-[#E07A5F]' },
] as const;

function bandOf(score: number) {
  return QUALITY_BANDS.find(b => score >= b.min)!;
}

/**
 * Confidence Breakdown — what the single needle on the brass scale actually
 * stands on. Species match and symptom clarity are the model's own
 * confidences; sharpness and exposure are measured off the photo on this
 * device. No factor is invented. Each low factor ships the one fix that
 * would raise it; every factor carries a tooltip saying what it measures.
 */
function ConfidenceBreakdown({ speciesMatchPct, subjectClarityPct, photoQuality }: {
  speciesMatchPct: number | null;
  subjectClarityPct: number | null;
  photoQuality: PhotoQuality | null;
}) {
  const factors = [
    photoQuality && {
      key: 'sharpness',
      label: 'Photo Sharpness',
      score: photoQuality.sharpness,
      tooltip: 'Measured on this device from the prepared photo: how much fine leaf detail survives. Blur flattens it.',
      tip: 'Hold steadier or move closer — soft focus hides the symptoms.',
    },
    photoQuality && {
      key: 'exposure',
      label: 'Exposure',
      score: photoQuality.exposure,
      tooltip: 'Measured on this device from the prepared photo: whether lighting sits in the band where leaf detail survives.',
      tip: 'Scan in indirect daylight — harsh glare and deep shade both wash out detail.',
    },
    speciesMatchPct !== null && {
      key: 'species',
      label: 'Species Match',
      score: speciesMatchPct,
      tooltip: "The model's own confidence in its top identification — never an invented number.",
      tip: 'A leaf flat to the lens with its edge visible reads more clearly to the model.',
    },
    subjectClarityPct !== null && {
      key: 'clarity',
      label: 'Symptom Clarity',
      score: subjectClarityPct,
      tooltip: "How clearly the model could read the specimen's visible condition — a low score means the photo doesn't show what's wrong.",
      tip: 'Move closer so the affected area fills the frame — distant shots hide what matters.',
    },
  ].filter(Boolean) as { key: string; label: string; score: number; tooltip: string; tip: string }[];

  if (factors.length === 0) return null;

  return (
    <details className="w-full sm:w-auto mt-2 group">
      <summary className="min-h-[44px] inline-flex items-center gap-1.5 text-[9px] font-black uppercase tracking-wider text-[#785a1a] dark:text-[#caa651] cursor-pointer list-none select-none hover:underline underline-offset-2">
        <span aria-hidden="true" className="transition-transform group-open:rotate-90">▸</span>
        What the needle reads
      </summary>
      <ul className="mt-2 space-y-2 w-full sm:w-[240px]" aria-label="Confidence factors">
        {factors.map(f => {
          const band = bandOf(f.score);
          return (
            <li key={f.key}>
              <div className="flex items-center justify-between text-[9px] font-mono font-bold uppercase tracking-wider">
                <span className="text-[var(--text-stone)]" title={f.tooltip}>{f.label}</span>
                <span className={band.text} title={f.tooltip}>{f.score}% · {band.label}</span>
              </div>
              <div
                className="h-1.5 mt-1 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden"
                role="meter"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={f.score}
                aria-label={`${f.label}: ${f.score}%`}
              >
                <div className={`h-full rounded-full ${band.bar}`} style={{ width: `${f.score}%` }} />
              </div>
              {band.label === 'low' && (
                <p className="text-[9px] text-[var(--text-muted)] mt-0.5 leading-snug">{f.tip}</p>
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

export default function Clinic() {
  const { info, success, error: toastError } = useToast();
  const navigate = useNavigate();
  // Opt-in place context: a typed city or device fix feeds the scan's
  // location-aware fields (local pests, seasonal care). Nothing requests
  // permission on mount.
  const { location, city } = useGeolocation();
  const [images, setImages] = useState<string[]>([]);
  // On-device photo metrics for the confidence breakdown — measured per scan.
  const [photoQuality, setPhotoQuality] = useState<PhotoQuality | null>(null);
  const latestScanImage = images[images.length - 1];
  useEffect(() => {
    if (!latestScanImage) {
      setPhotoQuality(null);
      return;
    }
    let live = true;
    measurePhotoQuality(latestScanImage).then(
      (q) => { if (live) setPhotoQuality(q); },
      () => { if (live) setPhotoQuality(null); },
    );
    return () => { live = false; };
  }, [latestScanImage]);
  const [identification, setIdentification] = useState<PlantScanReport | null>(null);
  const [subjectNotice, setSubjectNotice] = useState<any | null>(null);
  // The provenance gate's hold on this session's reward, with the one-tap
  // release. Same policy as the Lab: the verdict is evidence, never a block.
  const [provenanceHold, setProvenanceHold] = useState<{ verdict: string; withheldSeeds: number } | null>(null);
  const [attested, setAttested] = useState(false);

  const [loading, setLoading] = useState(false);
  const [loadingPhase, setLoadingPhase] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // Recovery framing for the current error, classified once per change.
  // The raw message stays the source of truth; this only adds the headline
  // and the next step.
  const scanRecovery = error ? classifyScanError(error) : null;

  /** Hands the failed scan to the support chat with the details attached. */
  const contactSupport = (recovery: ScanRecovery) => {
    info('Support chat opened with the error details.');
    navigate(`?query=${encodeURIComponent(supportQuery(recovery.kind, error ?? ''))}`);
  };
  const [activeTab, setActiveTab] = useState<'diagnosis' | 'timeline' | 'differential'>('diagnosis');
  const [showDisclaimer, setShowDisclaimer] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedPlantId, setSavedPlantId] = useState<string | null>(null);
  const [showBotanistChat, setShowBotanistChat] = useState(false);
  const [showCaseStudyDrawer, setShowCaseStudyDrawer] = useState(false);
  const [notifications, setNotifications] = useState<RewardToast[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const LOADING_PHRASES = useMemo(
    () => [
      'Consulting dispensary herbals...',
      'Calibrating brass certainty scales...',
      'Reading moisture & cellular signatures...',
      'Compounding restorative botanical regimen...',
    ],
    []
  );

  useEffect(() => {
    let interval: number | undefined;
    if (loading) {
      interval = window.setInterval(() => {
        setLoadingPhase((prev) => (prev + 1) % LOADING_PHRASES.length);
      }, 2000);
    }
    return () => {
      if (interval) window.clearInterval(interval);
    };
  }, [loading, LOADING_PHRASES.length]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowDisclaimer(false);
        setShowCaseStudyDrawer(false);
        setShowBotanistChat(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Shared by the file input and the drag-and-drop target: one path in, so
  // no entry point can skip the pipeline again.
  const processScanFile = async (file: File) => {
    let base64: string;
    try {
      // Downscale before upload: raw phone photos reach the server's 6MB cap
      // and return 413 before the AI sees anything.
      base64 = (await prepareScanImage(file)).dataUrl;
    } catch {
      setError('Unable to read selected leaf specimen file. Please select another.');
      return;
    }
    setImages((prev) => [...prev, base64].slice(-3));
    setIdentification(null);
    setSavedPlantId(null);
    identify(base64);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Reset input value so re-uploading the same file works
    e.target.value = '';

    await processScanFile(file);
  };

  const identify = async (base64Image: string) => {
    setLoading(true);
    setError(null);
    setSubjectNotice(null);
    setProvenanceHold(null);
    setAttested(false);
    try {
      // The Keeper's place, when chosen, personalises the location-aware
      // fields on the payload (local pest risks, seasonal care).
      let locationCtx: any;
      if (location?.latitude && location?.longitude) {
        locationCtx = { city, latitude: location.latitude, longitude: location.longitude };
      } else if (city) {
        locationCtx = { city };
      }
      const result = await identifyPlant(base64Image, locationCtx);

      // The scan triaged as something other than a plant. No botanical verdict
      // exists, so nothing is saved and no reward is paid — say what was seen.
      if (result?.report?.kind !== 'plant') {
        setSubjectNotice(result.report);
        return;
      }

      // The clinic renders the server-shaped plant report — no client-side
      // reshaping of raw model fields anymore.
      setIdentification(result.report);

      // Award diagnosis reward, gated by image provenance. Same policy as the
      // Lab: self-captured pays in full, unverified pays half, likely-synthetic
      // pays nothing until the attestation. The clawback is its own ledger line
      // so the withholding is auditable, and payloads that predate the feature
      // carry no verdict and default to permissive.
      const verdict: string = result?.report?.provenance?.verdict || result?.provenance?.verdict || 'self_captured';
      let seeds = 0;
      let xp = 0;
      let capExceeded: boolean | undefined;
      try {
        const rewardResult = await COMMON_REWARDS.diagnose('clinic-session');
        seeds = rewardResult.seedsAwarded;
        xp = rewardResult.xpAwarded;
        capExceeded = rewardResult.capExceeded;
      } catch (rewardErr) {
        console.error('Reward error:', rewardErr);
      }

      if (verdict !== 'self_captured' && seeds > 0) {
        const clawback = verdict === 'likely_synthetic' ? seeds : Math.floor(seeds / 2);
        if (clawback > 0) {
          try {
            await GameService.spendSeeds(clawback, 'spend', `Provenance gate (${verdict}): clinic scan`);
            seeds -= clawback;
            setProvenanceHold({ verdict, withheldSeeds: clawback });
          } catch {
            // A cap-exhausted balance cannot absorb the clawback; let the full
            // award stand rather than throwing away a completed triage.
          }
        }
      }

      const rewardId = crypto.randomUUID();
      setNotifications(prev => [...prev, {
        id: rewardId,
        xp,
        seeds,
        actionName: 'Dispensary Triage Complete',
        capExceeded,
      }]);
      setTimeout(() => {
        setNotifications(prev => prev.filter(n => n.id !== rewardId));
      }, 4000);
    } catch (err: any) {
      // Context for debugging: which bucket the failure fell into and the
      // server's own words — no secrets, no payloads.
      const recovery = classifyScanError(err);
      console.error('[clinic] diagnosis failed', { kind: recovery.kind, message: err?.message });
      setError(err?.message || 'The diagnosis could not be completed.');
    } finally {
      setLoading(false);
    }
  };

  /** Releases exactly what the provenance gate withheld, once attested. */
  const attestSelfCaptured = async () => {
    if (!provenanceHold) return;
    try {
      await GameService.earnSeeds(
        provenanceHold.withheldSeeds,
        'bonus',
        'Attested self-captured: clinic reward released'
      );
      success(`${provenanceHold.withheldSeeds} seeds returned — thank you for confirming.`);
      setProvenanceHold(null);
      setAttested(true);
    } catch (e: any) {
      toastError(e?.message || 'Could not release the withheld reward.');
    }
  };

  const handleSaveToVault = async () => {
    if (!identification || savedPlantId || saving) return;
    setSaving(true);
    try {
      const photoUrl = images[0] || '';
      const saved = await GameService.indexScannedPlant(identification, photoUrl);
      setSavedPlantId(saved.id);
      success(`Specimen admitted to Herbarium records: ${saved.name}`);
    } catch (err: any) {
      console.error('Dexie persistence error:', err);
      toastError('Could not record specimen in dispensary ledger. Please retry.');
    } finally {
      setSaving(false);
    }
  };

  const reset = () => {
    setImages([]);
    setIdentification(null);
    setError(null);
    setSavedPlantId(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setShowBotanistChat(false);
    setActiveTab('diagnosis');
  };

  // Both come from the server-shaped report now. confidencePct may genuinely
  // be null — the old code filled the gap with an invented 88 — and the
  // severity keyword heuristic lives server-side in src/lib/scanReport.
  const ConfidencePct = identification ? identification.confidencePct : null;

  const severityLevel = identification ? identification.severity : 1;

  const isQuarantineRequired = severityLevel >= 3;

  const HealthPill = () => {
    const label = identification?.healthStatus;
    if (!label) return null;
    // The status is a validated server enum, so the tone mapping is exact
    // rather than substring-guessed.
    const tone = label === 'Infested' || label === 'Diseased'
      ? 'bg-[#dc2626] text-white'
      : label === 'Healthy'
        ? 'bg-[#5f7161] text-white'
        : 'bg-[#e07a5f] text-white';

    return (
      <span className={`px-3.5 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider shadow-xs ${tone}`}>
        {label}
      </span>
    );
  };

  const TabButton = ({
    id,
    label,
  }: {
    id: 'diagnosis' | 'timeline' | 'differential';
    label: string;
  }) => {
    const active = activeTab === id;
    return (
      <button
        type="button"
        onClick={() => setActiveTab(id)}
        className={
          'flex-1 py-2.5 px-3 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all min-h-[44px] ' +
          (active
            ? 'bg-white dark:bg-[#2b2118] text-[var(--text-bark)] shadow-sm border border-[#b89542]/35'
            : 'text-[var(--text-stone)]/70 hover:text-[var(--text-bark)]')
        }
      >
        {label}
      </button>
    );
  };

  const differentialItems = identification?.differential;

  return (
    <PageWrapper className="skin-clinic">
      <NotificationContainer 
        notifications={notifications} 
        onDismiss={(id) => setNotifications(prev => prev.filter(n => n.id !== id))} 
      />

      <div className="min-h-screen text-[var(--text-bark)] relative z-[10] px-3 sm:px-6 py-6 max-w-7xl mx-auto">
        {/* Dispensary Masthead */}
        <header className="mb-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-[var(--border-light)] pb-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-2 text-xs font-mono text-[var(--text-stone)]">
              {/* Breadcrumb links are the only way back from this page, and they
                  measured 16px tall at 390px. min-h makes the box a real 44px
                  target; the negative margin keeps the breadcrumb row from
                  growing to match. */}
              <Link to="/" className="-my-2 inline-flex items-center min-h-[44px] py-2 px-1 hover:text-[var(--text-bark)] transition-colors">Command Center</Link>
              <span>/</span>
              <Link to="/lab" className="-my-2 inline-flex items-center min-h-[44px] py-2 px-1 hover:text-[var(--text-bark)] transition-colors">Botanical Lab</Link>
              <span>/</span>
              <span className="text-[#5f7161] dark:text-[#9caf88] font-bold">Dispensary</span>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#5f7161]/15 text-[#5f7161] dark:text-[#9caf88] border border-[#5f7161]/25 text-[10px] font-black uppercase tracking-widest font-mono">
                <Leaf size={11} aria-hidden="true" /> Plant Health Clinic
              </span>
              <span className="text-[10px] font-mono uppercase text-[var(--text-stone)]">
                Visual checkup &amp; care plan
              </span>
            </div>
            <h1 className="font-serif text-3xl sm:text-4xl font-bold text-[var(--text-bark)] mt-1 tracking-tight">
              Plant Health Clinic
            </h1>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            {/* Historical Case Drawer Link */}
            <button
              type="button"
              onClick={() => setShowCaseStudyDrawer(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-[#785a1a] dark:text-[#caa651] text-[10px] font-black uppercase tracking-wider border border-[#b89542]/30 transition-all min-h-[44px]"
            >
              <Microscope size={14} className="text-[#b89542]" />
              <span>Case Drawer #001</span>
            </button>

            <Link
              to="/clinic/case-study"
              aria-label="Open full-page case study archive"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-glass)] hover:bg-white text-[var(--text-stone)] hover:text-[var(--text-bark)] text-[10px] font-black uppercase tracking-wider border border-[var(--border-light)] transition-all min-h-[44px] min-w-[44px]"
              title="Open full-page case study archive"
            >
              <ExternalLink size={13} />
              <span className="hidden sm:inline">Archive</span>
            </Link>

            <button
              type="button"
              onClick={() => setShowDisclaimer(true)}
              className="p-2.5 rounded-xl border border-[var(--border-light)] bg-[var(--bg-glass)] hover:bg-white text-[var(--text-stone)] hover:text-[var(--text-bark)] transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center"
              aria-label="Clinical Notice"
              title="Dispensary Protocol Notice"
            >
              <Info size={16} />
            </button>
          </div>
        </header>

        {/* Clinical Notice Modal */}
        <AnimatePresence>
          {showDisclaimer && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[999] bg-[var(--text-bark)]/60 flex items-center justify-center p-4"
            >
              <motion.div
                initial={{ scale: 0.98, y: 8 }}
                animate={{ scale: 1, y: 0 }}
                className="w-full max-w-[480px] bg-[var(--bg-glass)] rounded-3xl border border-[var(--border-light)] shadow-2xl p-6 relative"
              >
                <div className="flex items-center justify-between border-b border-[var(--border-light)] pb-3 mb-4">
                  <div className="flex items-center gap-2 text-[#785a1a] dark:text-[#caa651]">
                    <ShieldCheck size={20} />
                    <h3 className="font-serif text-xl font-bold">Dispensary Care Notice</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowDisclaimer(false)}
                    className="p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                  >
                    <X size={16} />
                  </button>
                </div>
                <p className="text-sm text-[var(--text-stone)] leading-relaxed font-sans">
                  The Botanical Sanatorium provides physiological triage, hydration balances, and dispensary regimens. Guidance complements professional arboricultural practice. Always isolate quarantined specimens promptly.
                </p>
                <button
                  type="button"
                  onClick={() => setShowDisclaimer(false)}
                  className="mt-6 w-full py-3 bg-[var(--text-bark)] hover:bg-[var(--moss)] text-white rounded-xl text-[10px] font-black uppercase tracking-widest transition-all min-h-[44px]"
                >
                  Acknowledge & Enter Dispensary
                </button>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Not a <main>: Layout already provides the page's one main landmark. */}
        <div className="pb-20">
          {/* INTAKE / UPLOAD STATE: Mounted on the Masonite Triage Clipboard */}
          {images.length === 0 && (
            <div className="w-full max-w-5xl mx-auto my-4">
              {/* Tactile Riveted Steel Binder Clip */}
              <div className="tactile-clipboard-clip" aria-hidden="true">
                <div className="w-16 h-1.5 bg-slate-300/50 rounded-full mx-auto" />
              </div>

              {/* Masonite Clipboard backing */}
              <section 
                className="masonite-clipboard rounded-3xl p-4 sm:p-8 pt-9 transition-all"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files?.[0];
                  if (file && file.type.startsWith('image/')) {
                    void processScanFile(file);
                  }
                }}
              >
                <div className="bg-[#fdfbf7] dark:bg-[#1f1b16] rounded-2xl border border-[#b89542]/30 shadow-inner p-6 sm:p-10">
                  <div className="max-w-2xl mx-auto text-center flex flex-col items-center">
                    <span className="inline-flex items-center gap-2 px-3 py-1 bg-[#5f7161]/10 border border-[#5f7161]/25 rounded-full text-[9px] font-black uppercase tracking-[0.2em] text-[#5f7161] dark:text-[#9caf88] font-mono">
                      Form RX-INTAKE • Living Specimen Registry
                    </span>

                    <h2 className="font-serif text-3xl sm:text-4xl font-bold text-[var(--text-bark)] mt-4">
                      Botanical Clinical Triage
                    </h2>

                    <p className="mt-3 text-sm text-[var(--text-stone)] leading-relaxed font-sans max-w-xl">
                      Mount your leaf specimen upon the triage clipboard. Computer vision telemetry examines pigment variations, stomatal turgor, and cellular stress markers to prescribe targeted herbal regimens.
                    </p>

                    <div className="mt-8 w-full max-w-md">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full py-4 px-6 bg-[var(--text-bark)] hover:bg-[#5f7161] text-white font-black uppercase tracking-widest text-xs rounded-2xl shadow-xl transition-all active:scale-[0.98] flex items-center justify-center gap-2.5 min-h-[48px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5f7161]"
                      >
                        <Camera size={16} aria-hidden="true" />
                        Upload photo to check plant
                      </button>

                      <p className="mt-3 text-xs text-[var(--text-stone)] leading-snug">
                        Photos are analyzed for this checkup and only saved to your garden if you choose to save them.
                      </p>
                      <div className="mt-2 flex items-center justify-center gap-1.5 text-[11px] text-[var(--text-stone)]/80 font-mono">
                        <Sprout size={12} className="text-[#5f7161]" aria-hidden="true" />
                        <span>Includes +150 XP &amp; Seeds upon diagnosis</span>
                      </div>
                    </div>

                    <div className="mt-10 grid grid-cols-1 sm:grid-cols-3 gap-3 w-full border-t border-[#b89542]/20 pt-6 text-left">
                      <div className="p-3.5 rounded-xl bg-black/5 dark:bg-white/5 border border-[var(--border-light)]">
                        <span className="text-[10px] font-black uppercase tracking-wider text-[#785a1a] dark:text-[#caa651] block font-mono">
                          1. Leaf color &amp; vigor
                        </span>
                        <p className="text-xs text-[var(--text-stone)] mt-1">Checks yellowing, spots, and pigment loss</p>
                      </div>
                      <div className="p-3.5 rounded-xl bg-black/5 dark:bg-white/5 border border-[var(--border-light)]">
                        <span className="text-[10px] font-black uppercase tracking-wider text-[#785a1a] dark:text-[#caa651] block font-mono">
                          2. Hydration &amp; firmness
                        </span>
                        <p className="text-xs text-[var(--text-stone)] mt-1">Assesses wilting, dryness, and leaf curl</p>
                      </div>
                      <div className="p-3.5 rounded-xl bg-black/5 dark:bg-white/5 border border-[var(--border-light)]">
                        <span className="text-[10px] font-black uppercase tracking-wider text-[#785a1a] dark:text-[#caa651] block font-mono">
                          3. Pest &amp; isolation check
                        </span>
                        <p className="text-xs text-[var(--text-stone)] mt-1">Flags contagious pests needing separation</p>
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              <input 
                type="file" 
                ref={fileInputRef} 
                onChange={handleImageUpload} 
                accept="image/*" 
                className="hidden" 
              />
            </div>
          )}

          {/* DIAGNOSIS STATE */}
          <AnimatePresence mode="wait">
            {images.length > 0 && (
              <motion.div 
                initial={{ opacity: 0 }} 
                animate={{ opacity: 1 }} 
                exit={{ opacity: 0 }}
                className="w-full"
              >
                {/* Masonite Clipboard Mount for Diagnosis */}
                <div className="tactile-clipboard-clip" aria-hidden="true">
                  <div className="w-16 h-1.5 bg-slate-300/50 rounded-full mx-auto" />
                </div>

                <div className="masonite-clipboard rounded-3xl p-3 sm:p-6 pt-8">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 w-full">
                    {/* LEFT COLUMN: Specimen Mount on Clipboard */}
                    <div className="lg:col-span-5 flex flex-col space-y-4">
                      <div className={`relative rounded-2xl overflow-hidden shadow-xl border-2 transition-all ${
                        identification && isQuarantineRequired 
                          ? 'border-red-600/80 shadow-red-950/30 ring-2 ring-red-500/20' 
                          : 'border-[#b89542]/40'
                      } bg-white dark:bg-zinc-900`}>
                        <img 
                          src={images[images.length - 1]} 
                          alt="Patient leaf specimen" 
                          className="w-full aspect-4/3 object-cover" 
                        />

                        {/* Top Telemetry badge */}
                        <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-wider bg-black/75 text-white backdrop-blur-xs font-mono">
                          Specimen Lens • In Focus
                        </div>

                        {/* Reset button */}
                        <button
                          type="button"
                          onClick={reset}
                          className="absolute top-3 right-3 p-2 bg-black/60 hover:bg-black/80 text-white rounded-xl transition-all shadow-sm active:scale-95 min-h-[44px] min-w-[44px] flex items-center justify-center z-10"
                          title="Clear specimen & reset"
                          aria-label="Clear specimen"
                        >
                          <X size={16} />
                        </button>

                        {/* Diagonal Hazard Quarantine Ribbon overlaid on specimen card */}
                        {identification && isQuarantineRequired && (
                          <div 
                            className="quarantine-ribbon absolute bottom-4 -left-6 -right-6 py-2 px-6 shadow-2xl flex items-center justify-center gap-2 z-20 pointer-events-none"
                            role="alert"
                          >
                            <AlertTriangle size={14} className="text-white shrink-0 animate-pulse" />
                            <span className="text-[10px] sm:text-xs font-mono font-black tracking-widest text-white drop-shadow-md">
                              BIO-HAZARD QUARANTINE • SEVERITY {severityLevel}
                            </span>
                          </div>
                        )}

                        {/* Loading overlay */}
                        {loading && (
                          <div className="absolute inset-0 bg-black/80 backdrop-blur-xs z-50 flex flex-col items-center justify-center p-6 text-center text-white">
                            <motion.div 
                              animate={{ rotate: 360 }} 
                              transition={{ duration: 1.2, repeat: Infinity, ease: 'linear' }}
                              className="w-10 h-10 rounded-full border-2 border-amber-400 border-t-transparent mb-3"
                            />
                            <p className="font-serif text-base font-medium text-amber-100">
                              {LOADING_PHRASES[loadingPhase]}
                            </p>
                          </div>
                        )}
                      </div>

                      {/* Non-plant triage: replaced with NonPlantReport profile */}
                      {subjectNotice && (
                        <div className="mb-6">
                          <NonPlantReport
                            report={subjectNotice}
                            onScanAgain={() => {
                              setSubjectNotice(null);
                              setImages([]);
                              fileInputRef.current?.click();
                            }}
                          />
                        </div>
                      )}

                      {/* Provenance hold: the reward was gated, never the
                          diagnosis. One tap releases it if the photo was the
                          Keeper's own. */}
                      {provenanceHold && !attested && (
                        <div className={`p-3.5 rounded-xl border ${provenanceHold.verdict === 'likely_synthetic' ? 'bg-red-950/30 border-red-500/40' : 'bg-amber-950/30 border-amber-500/40'}`} role="alert">
                          <div className="flex items-center gap-2 font-mono font-bold uppercase text-[11px] text-amber-300 mb-1">
                            <AlertTriangle size={13} className="shrink-0" />
                            <span>Provenance unverified — reward held</span>
                          </div>
                          <p className="text-[11px] leading-relaxed text-[var(--text-stone)] mb-2.5">
                            {provenanceHold.verdict === 'likely_synthetic'
                              ? 'This photo carries signs it was generated or taken from the web, so the triage reward is being held. The diagnosis itself was never affected.'
                              : 'This photo carried no camera metadata, so half the triage reward is held.'}
                          </p>
                          <button
                            type="button"
                            onClick={attestSelfCaptured}
                            className="w-full py-2.5 rounded-lg bg-[#b89542]/20 hover:bg-[#b89542]/30 border border-[#b89542]/50 text-[var(--text-bark)] text-[10px] font-black uppercase tracking-widest transition-all active:scale-95"
                          >
                            🤝 I took this photo myself — release {provenanceHold.withheldSeeds} seeds
                          </button>
                        </div>
                      )}
                      {attested && (
                        <div className="p-2.5 rounded-xl bg-[#5f7161]/15 border border-[#5f7161]/30 flex items-center justify-center gap-2 text-[#5f7161] dark:text-[#9caf88]">
                          <ShieldCheck size={14} />
                          <span className="text-[10px] font-mono font-bold uppercase tracking-wider">Origin confirmed by you · reward released</span>
                        </div>
                      )}

                      {/* Quarantine Directive Alert Box */}
                      {identification && isQuarantineRequired && (
                        <div 
                          className="p-3.5 rounded-xl bg-red-950/40 border border-red-500/40 text-red-200 text-xs font-sans space-y-1"
                          role="alert"
                        >
                          <div className="flex items-center gap-2 font-mono font-bold text-red-400 uppercase text-[11px]">
                            <AlertTriangle size={14} className="text-red-400 shrink-0" />
                            <span>Isolation Protocol Active (Severity {severityLevel}/5)</span>
                          </div>
                          <p className="text-[11px] leading-relaxed text-red-300/90 font-mono">
                            Mandatory bio-containment: isolate specimen from adjacent plants, sterilize dispensary implements, and withhold foliar spraying.
                          </p>
                        </div>
                      )}

                      {/* Healthy Clearance Badge when severity < 3 */}
                      {identification && !isQuarantineRequired && (
                        <div className="p-2.5 rounded-xl bg-[#5f7161]/15 border border-[#5f7161]/30 flex items-center justify-center gap-2 text-[#5f7161] dark:text-[#9caf88]">
                          <ShieldCheck size={16} />
                          <span className="text-[10px] font-mono font-bold uppercase tracking-wider">
                            Clearance Granted • No Bio-Quarantine Required
                          </span>
                        </div>
                      )}

                      {/* Angle thumbnails */}
                      <div className="flex gap-2 items-center overflow-x-auto pb-1">
                        {images.map((img, i) => (
                          <div
                            key={i}
                            className="w-14 h-14 rounded-xl border-2 border-[#b89542]/40 overflow-hidden shadow-xs bg-white shrink-0"
                          >
                            <img src={img} alt={`Specimen angle ${i + 1}`} className="w-full h-full object-cover" />
                          </div>
                        ))}

                        {images.length < 3 && (
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="w-14 h-14 rounded-xl border border-dashed border-[#b89542]/50 hover:bg-white/20 transition-all flex flex-col items-center justify-center text-[var(--text-stone)] hover:text-[#5f7161] gap-1 shrink-0 min-h-[44px] min-w-[44px]"
                            title="Add additional leaf angle"
                          >
                            <Camera size={14} />
                            <span className="text-[8px] font-mono font-bold uppercase">+Angle</span>
                          </button>
                        )}
                      </div>

                      {/* Actions on specimen card: Admit to Vault / Persist to Dexie */}
                      {identification && (
                        <div className="pt-2 border-t border-[#b89542]/20 flex flex-col gap-2">
                          <button
                            type="button"
                            onClick={handleSaveToVault}
                            disabled={saving || !!savedPlantId}
                            className={`w-full py-3 px-4 rounded-xl text-xs font-black uppercase tracking-wider font-mono flex items-center justify-center gap-2 transition-all min-h-[44px] ${
                              savedPlantId 
                                ? 'bg-[#5f7161] text-white cursor-default' 
                                : 'bg-[var(--text-bark)] hover:bg-[#5f7161] text-white shadow-md active:scale-[0.98]'
                            }`}
                          >
                            {saving ? (
                              <>
                                <RefreshCw size={14} className="animate-spin" />
                                <span>Admitting Specimen to Dexie...</span>
                              </>
                            ) : savedPlantId ? (
                              <>
                                <Check size={14} />
                                <span>Admitted to Herbarium Register</span>
                              </>
                            ) : (
                              <>
                                <Database size={14} />
                                <span>Save Specimen to Vault Register</span>
                              </>
                            )}
                          </button>

                          {savedPlantId && (
                            <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-stone)] px-1">
                              <span>Accession ID: #{savedPlantId.slice(0, 8)}</span>
                              <Link to={`/plant/${savedPlantId}`} className="text-[#785a1a] dark:text-[#caa651] hover:underline flex items-center gap-1 font-bold">
                                <span>View Specimen</span>
                                <ExternalLink size={12} />
                              </Link>
                            </div>
                          )}
                        </div>
                      )}

                      <input 
                        type="file" 
                        ref={fileInputRef} 
                        onChange={handleImageUpload} 
                        accept="image/*" 
                        className="hidden" 
                      />
                    </div>

                    {/* RIGHT COLUMN: Clinical Dispensary Chart */}
                    <div className="lg:col-span-7 flex flex-col">
                      <div className="bg-[#fdfbf7] dark:bg-[#1e1a15] rounded-2xl border border-[#b89542]/30 p-5 sm:p-7 shadow-sm">
                        {/* Specimen Header & Brass Balance Scale */}
                        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-[#b89542]/20 pb-4">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="px-2.5 py-0.5 bg-[#b89542]/10 border border-[#b89542]/25 rounded-full text-[9px] font-black uppercase tracking-wider text-[#785a1a] dark:text-[#caa651] font-mono">
                                Patient Record • Rx-{severityLevel}
                              </span>
                              <HealthPill />
                            </div>

                            <h2 className="font-serif text-3xl sm:text-4xl font-bold text-[var(--text-bark)] mt-1.5 tracking-tight">
                              {identification?.displayName || 'Plant Under Triage'}
                            </h2>
                            <p className="text-xs italic font-serif text-[#5f7161] dark:text-[#9caf88] mt-0.5">
                              {identification?.scientificName || 'Botanical classification pending...'}
                            </p>
                          </div>

                          {/* Antique Brass Balance Scale */}
                          <div className="shrink-0">
                            <AntiqueBrassScale confidencePct={ConfidencePct}>
                              <ConfidenceBreakdown
                                speciesMatchPct={ConfidencePct}
                                subjectClarityPct={identification?.subject?.confidencePct ?? null}
                                photoQuality={photoQuality}
                              />
                            </AntiqueBrassScale>
                          </div>
                        </div>

                        {/* Triage Tabs */}
                        <div className="mt-5 bg-black/5 dark:bg-white/5 rounded-xl border border-[var(--border-light)] p-1">
                          <div className="grid grid-cols-3 gap-1">
                            <TabButton id="diagnosis" label="Prescription" />
                            <TabButton id="timeline" label="Timeline (℞)" />
                            <TabButton id="differential" label="Differential" />
                          </div>
                        </div>

                        {/* TAB PANELS */}
                        <div className="mt-5">
                          {/* TAB 1: Prescription & Diagnostic Summary */}
                          {activeTab === 'diagnosis' && (
                            <div className="space-y-4">
                              {/* Apothecary Rx Slip */}
                              <div className="apothecary-rx-slip rounded-2xl p-5 sm:p-6">
                                <div className="flex items-center justify-between border-b border-[#b89542]/20 pb-2 mb-3">
                                  <div className="flex items-center gap-2">
                                    <span className="font-serif font-bold text-xl text-[#785a1a] dark:text-[#caa651]">℞</span>
                                    <span className="text-[10px] font-mono uppercase tracking-wider font-bold text-[#785a1a] dark:text-[#caa651]">
                                      Diagnostic Finding
                                    </span>
                                  </div>
                                  <span className="text-[9px] font-mono text-[var(--text-stone)]">
                                    Dispensed at Triage Desk
                                  </span>
                                </div>

                                <p className="font-serif text-lg sm:text-xl font-semibold italic text-[var(--text-bark)] leading-relaxed">
                                  “{identification?.diagnosis || '—'}”
                                </p>

                                <div className="mt-4 pt-3 border-t border-dashed border-[#b89542]/20 text-xs text-[var(--text-stone)] font-sans leading-relaxed">
                                  <span className="font-bold text-[#785a1a] dark:text-[#caa651] font-mono uppercase text-[10px] block mb-1">
                                    Vulnerability & Environmental Notes:
                                  </span>
                                  {identification?.vulnerabilityNotes || '—'}
                                </div>
                              </div>

                              {/* Dispensary Viticultural Measurements */}
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                {[
                                  { label: 'Hydration ʒ', val: identification?.care.watering || '—' },
                                  { label: 'Light Lux', val: identification?.care.light || '—' },
                                  { label: 'Substrate', val: identification?.care.soil || '—' },
                                  { label: 'Temp °C', val: identification?.care.temperature || '—' },
                                ].map((item) => (
                                  <div key={item.label} className="p-3 rounded-xl bg-black/5 dark:bg-white/5 border border-[#b89542]/20">
                                    <span className="text-[9px] font-mono uppercase tracking-wider text-[#785a1a] dark:text-[#caa651] block font-bold">
                                      {item.label}
                                    </span>
                                    <span className="text-xs font-semibold text-[var(--text-bark)] block mt-0.5 truncate">
                                      {item.val}
                                    </span>
                                  </div>
                                ))}
                              </div>

                              {/* Dispensary Compounding Instructions Slip */}
                              {identification?.treatmentSteps && identification.treatmentSteps.length > 0 && (
                                <div className="apothecary-rx-slip rounded-2xl p-5 sm:p-6 space-y-3">
                                  <div className="flex items-center justify-between border-b border-[#b89542]/20 pb-2">
                                    <div className="flex items-center gap-2">
                                      <span className="font-serif font-bold text-lg text-[#785a1a] dark:text-[#caa651]">℞</span>
                                      <span className="text-[10px] font-mono uppercase tracking-wider font-bold text-[#785a1a] dark:text-[#caa651]">
                                        Dispensary Compounding Instructions
                                      </span>
                                    </div>
                                    <span className="text-[9px] font-mono text-[var(--text-stone)]">
                                      Signa: Usus Botanicus
                                    </span>
                                  </div>

                                  <ul className="space-y-2 text-xs text-[var(--text-stone)] font-sans">
                                    {identification.treatmentSteps.map((instr: string, i: number) => (
                                      <li key={i} className="flex items-start gap-2">
                                        <span className="font-mono text-[10px] font-bold text-[#785a1a] dark:text-[#caa651] mt-0.5 shrink-0">
                                          {i + 1}.
                                        </span>
                                        <span className="leading-relaxed">{instr}</span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}

                              {error && scanRecovery && (
                                <div className="p-4 rounded-xl border border-red-300 bg-red-500/10 text-red-600 text-xs font-sans space-y-1.5">
                                  <p className="font-semibold">{scanRecovery.title}</p>
                                  <p className="text-red-500/90">{scanRecovery.advice}</p>
                                  {/* The real failure stays visible — the framing
                                      above never replaces what actually happened. */}
                                  {scanRecovery.kind === 'unknown' && (
                                    <p className="text-red-500/70 break-words">{error}</p>
                                  )}
                                  <div className="flex gap-2 pt-1 flex-wrap">
                                    <button
                                      type="button"
                                      onClick={() => identify(latestScanImage)}
                                      disabled={loading || !latestScanImage}
                                      className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white font-black uppercase tracking-widest text-[10px] transition-colors disabled:opacity-50"
                                    >
                                      <RefreshCw size={12} /> Retry
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => contactSupport(scanRecovery)}
                                      className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-red-300 hover:bg-red-500/10 text-red-600 font-black uppercase tracking-widest text-[10px] transition-colors"
                                    >
                                      Contact Support
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}

                          {/* TAB 2: Treatment Timeline styled as Perforated Tear-off Rx Slips */}
                          {activeTab === 'timeline' && (
                            <div className="space-y-3">
                              {(identification?.timeline || []).map((step: any, idx: number) => (
                                <div key={idx} className="apothecary-rx-slip rounded-xl p-4 sm:p-5">
                                  <div className="flex items-center justify-between border-b border-[#b89542]/20 pb-2 mb-2">
                                    <div className="flex items-center gap-2">
                                      <span className="font-serif font-bold text-base text-[#785a1a] dark:text-[#caa651]">℞</span>
                                      <span className="px-2.5 py-0.5 rounded-full bg-[var(--text-bark)] text-white text-[9px] font-mono font-bold uppercase tracking-wider">
                                        Day {String(step.day).replace(/^day\s+/i, '')} Dispensary Order
                                      </span>
                                    </div>
                                    <span className="text-[9px] font-mono uppercase tracking-wider text-[#785a1a] dark:text-[#caa651]">
                                      Phase #{idx + 1}
                                    </span>
                                  </div>

                                  <h4 className="font-serif text-base font-bold text-[var(--text-bark)]">
                                    {step.action}
                                  </h4>
                                  <p className="text-xs text-[var(--text-stone)] font-sans mt-1">
                                    <span className="font-semibold text-[#5f7161] dark:text-[#9caf88]">Expected Prognosis:</span> {step.expectedOutcome}
                                  </p>

                                  <div className="mt-3 pt-2 border-t border-dashed border-[#b89542]/20 flex items-center justify-between text-[9px] font-mono text-[#785a1a] dark:text-[#caa651]">
                                    <span>Prescribed Dosage: q.s. ℈ iv</span>
                                    <span>Sanatorium Register</span>
                                  </div>
                                </div>
                              ))}

                              {(!(identification?.timeline) || identification.timeline.length === 0) && (
                                <div className="p-6 text-center text-xs text-[var(--text-stone)] font-mono">
                                  No timeline required. Specimen displays vital equilibrium.
                                </div>
                              )}
                            </div>
                          )}

                          {/* TAB 3: Differential Diagnoses styled as Perforated Tear-off Rx Slips */}
                          {activeTab === 'differential' && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              {(differentialItems || []).map((item, idx) => (
                                <div key={idx} className="apothecary-rx-slip rounded-xl p-4 sm:p-5 flex flex-col justify-between">
                                  <div>
                                    <div className="flex items-center justify-between border-b border-[#b89542]/20 pb-2 mb-2">
                                      <div className="flex items-center gap-1.5">
                                        <span className="font-serif font-bold text-base text-[#785a1a] dark:text-[#caa651]">℞</span>
                                        <h4 className="font-serif text-sm font-bold text-[var(--text-bark)] truncate">
                                          {item.name}
                                        </h4>
                                      </div>
                                      <span className="px-2 py-0.5 rounded-full bg-[#5f7161]/15 text-[#5f7161] dark:text-[#9caf88] text-[9px] font-mono font-bold uppercase shrink-0">
                                        Match {item.confidencePct}%
                                      </span>
                                    </div>

                                    <p className="text-xs text-[var(--text-stone)] font-sans leading-relaxed">
                                      {item.description}
                                    </p>
                                  </div>

                                  <div className="mt-3 pt-2 border-t border-dashed border-[#b89542]/20 flex items-center justify-between text-[9px] font-mono text-[#785a1a] dark:text-[#caa651]">
                                    <span>Formula: ʒ ii Sol. Herbaria</span>
                                    <span>Score: {item.confidencePct}/100</span>
                                  </div>
                                </div>
                              ))}

                              {(!differentialItems || differentialItems.length === 0) && (
                                <div className="col-span-2 p-6 text-center text-xs text-[var(--text-stone)] font-mono">
                                  No differential conflicts noted. Specimen matches primary signature.
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* HISTORICAL CASE STUDY DRAWER */}
        <AnimatePresence>
          {showCaseStudyDrawer && (
            <div 
              className="fixed inset-0 z-[100] flex justify-end bg-black/60 backdrop-blur-xs"
              onClick={() => setShowCaseStudyDrawer(false)}
            >
              <motion.div
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ type: 'spring', damping: 25, stiffness: 220 }}
                className="w-full max-w-2xl h-full bg-[#181512] shadow-2xl overflow-y-auto p-4 sm:p-6 border-l border-amber-900/40"
                onClick={(e) => e.stopPropagation()}
              >
                <CaseStudy isDrawer={true} onClose={() => setShowCaseStudyDrawer(false)} />
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Floating Botanist consultation assistant */}
        <div className="fixed bottom-6 right-4 z-[50]">
          <button
            type="button"
            aria-label="Ask the Botanist"
            onClick={() => setShowBotanistChat((v) => !v)}
            className="w-13 h-13 rounded-full flex items-center justify-center bg-[#5f7161] hover:bg-[#4d5c4e] text-white shadow-xl transition-all active:scale-95"
            title="Ask the Sanatorium Botanist"
          >
            <MessageCircle size={20} />
          </button>
        </div>

        <AnimatePresence>
          {showBotanistChat && (
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 16 }}
              className="fixed bottom-22 right-4 z-[55] w-[320px] max-w-[92vw] rounded-2xl border border-[#b89542]/30 shadow-2xl bg-[#fdfbf7] dark:bg-[#1e1a15] p-4 text-[var(--text-bark)]"
            >
              <div className="flex items-start justify-between gap-3 mb-3 border-b border-[var(--border-light)] pb-2">
                <div>
                  <h3 className="font-serif text-lg font-bold">Dispensary Botanist</h3>
                  <p className="text-[11px] text-[var(--text-stone)] font-sans">
                    Herbal remedies & immediate care guidance
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBotanistChat(false)}
                  className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="space-y-2">
                {[
                  'What is the optimal watering frequency for this species?',
                  'How to treat early leaf chlorosis naturally?',
                  'What light exposure produces best vigor?',
                ].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => info(`Botanist: "${prompt}" — Recommended dispensary action: adjust moisture and place in bright filtered light.`)}
                    className="w-full text-left px-3 py-2 rounded-xl border border-[var(--border-light)] bg-black/5 dark:bg-white/5 hover:bg-black/10 transition-colors text-xs font-sans"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </PageWrapper>
  );
}
