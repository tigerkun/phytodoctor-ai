import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Droplets, Scissors, FlaskConical, Pencil, Sprout, Plus } from 'lucide-react';
import { useTimeOfDay } from '@/hooks/useTimeOfDay';
import { useEcoMode } from '@/hooks/useEcoMode';
import { triggerHaptic, playAudio } from '@/utils/hapticAudio';
import { PlantService } from '@/services/plantService';
import { PlantPhoto } from '../PlantPhoto';

interface HeroSectionProps {
  plantId?: string;
  plantName: string;
  plantSpecies: string;
  healthScore: number;
  lastAnalyzed: string;
  photoUrl: string;
  profile: any;
  totalPlants: number;
  plantIndex?: number;
  weather?: any;
  isDemo?: boolean;
  /** Days between waterings for this specimen; the Water tool uses it to
   *  schedule the next reminder. */
  wateringIntervalDays?: number | null;
  /** Recovery milestones this specimen has earned, newest last — the badge
   *  chip shows the latest one. */
  milestones?: { kind: string; at: string }[];
  onAddPlant: () => void;
}

export function HeroSection({
  plantId,
  plantName,
  plantSpecies,
  healthScore,
  lastAnalyzed,
  photoUrl,
  profile,
  totalPlants,
  plantIndex = 0,
  weather,
  isDemo = false,
  wateringIntervalDays,
  milestones,
  onAddPlant
}: HeroSectionProps) {
  const { greeting } = useTimeOfDay();
  const { shouldDisableAnimations } = useEcoMode();

  // States for visual effects
  const [activeEffect, setActiveEffect] = useState<'water' | 'prune' | 'nourish' | null>(null);

  // States for editing nickname
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editedName, setEditedName] = useState(plantName);

  useEffect(() => {
    setEditedName(plantName);
  }, [plantName]);

  const handleTriggerAction = async (action: 'water' | 'prune' | 'nourish') => {
    triggerHaptic('medium');
    
    if (action === 'water') {
      playAudio('water-drop');
      if (plantId) {
        // Record a real watering: this button used to bump updatedAt and
        // nothing else, so last_watered_at stayed NULL forever. The server's
        // reminder scheduler reads exactly that column, so watering appeared
        // to work while never changing what the scheduler saw.
        try {
          await PlantService.waterPlant(plantId, new Date(), wateringIntervalDays || 7);
        } catch (err) {
          console.error('Failed to record watering:', err);
        }
      }
    } else if (action === 'prune') {
      playAudio('leaf-rustle');
    } else {
      playAudio('chime');
    }

    setActiveEffect(action);
    setTimeout(() => {
      setActiveEffect(null);
    }, 550);
  };

  const handleSaveNickname = async () => {
    if (!editedName.trim() || !plantId) return;
    try {
      await PlantService.updatePlant(plantId, { name: editedName.trim() });
      triggerHaptic('medium');
      playAudio('success');
      setIsEditModalOpen(false);
    } catch (err) {
      console.error('Failed to update nickname:', err);
    }
  };

  const handleDeletePlant = async () => {
    if (!plantId) return;
    if (window.confirm(`Are you sure you wish to delete "${plantName || 'this specimen'}" from your botanical records?`)) {
      try {
        const result = await PlantService.deletePlant(plantId);
        triggerHaptic('heavy');
        setIsEditModalOpen(false);
        if (result && !result.remoteCleanupOk) {
          window.alert('Specimen removed, but some private photo files in cloud storage could not be deleted right now. Deletion has been queued to retry automatically.');
        }
      } catch (err) {
        console.error('Failed to delete plant:', err);
      }
    }
  };


  const healthLabel = healthScore >= 90 ? 'Thriving' : healthScore >= 70 ? 'Healthy' : healthScore >= 50 ? 'Needs Attention' : 'Critical';
  const healthColor = healthScore >= 90 ? 'var(--health-thriving)'
    : healthScore >= 70 ? 'var(--health-healthy)'
    : healthScore >= 50 ? 'var(--health-stressed)'
    : 'var(--health-critical)';

  // The latest recovery milestone this specimen earned, if any — the most
  // recent entry wins because the log is append-ordered.
  const latestMilestone = milestones?.length ? milestones[milestones.length - 1] : null;

  return (
    <motion.section
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ delay: 0.2, duration: 0.8 }}
      className="relative pt-12 pb-20 px-4"
    >
      <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Left Panel - Plant of the Day OR Empty Sanctuary State */}
        <motion.div
          className="lg:col-span-2"
          initial={{ opacity: 0, x: -50 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.3, duration: 0.6 }}
        >
          {totalPlants === 0 ? (
            <div className="relative rounded-3xl p-10 oiled-teak-frame text-center flex flex-col items-center justify-center min-h-[420px]">
              <div className="w-16 h-16 rounded-full bg-moss/10 flex items-center justify-center mb-6 border border-moss/20">
                <Sprout size={28} className="text-moss" strokeWidth={1.5} aria-hidden="true" />
              </div>
              {/* The page's h1 in the empty-garden state. This panel and the
                  featured-specimen panel below are exclusive, so exactly one
                  of the two is ever the page's single top-level heading. */}
              <h1 className="text-2xl font-serif font-bold text-text-bark mb-3">
                Your sanctuary is empty
              </h1>
              <p className="text-sm text-text-stone max-w-md mb-8 leading-relaxed font-medium">
                Add your first plant to start tracking its health, get diagnoses, and earn seeds for its care.
              </p>
              <button
                onClick={onAddPlant}
                className="px-6 py-3 rounded-[var(--radius-sm)] font-semibold text-sm text-white flex items-center gap-2 cursor-pointer transition-colors active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-moss focus-visible:ring-offset-2"
                style={{ background: 'var(--moss-deep)' }}
              >
                <Plus size={16} aria-hidden="true" /> Add your first plant
              </button>
            </div>
          ) : (
            <div
              className="relative rounded-3xl overflow-hidden oiled-teak-frame transition-all duration-300 hover:shadow-2xl"
            >
            {/* Oiled Teak Top Slat Molding Accent */}
            <div className="h-2 w-full bg-gradient-to-r from-[#4d321d] via-[#785333] to-[#4d321d] opacity-90 shadow-inner" />

            {/* Vine border animation */}
            {!shouldDisableAnimations && (
              <motion.svg
                className="absolute inset-0 w-full h-full pointer-events-none z-10"
                viewBox="0 0 400 600"
                initial={{ strokeDashoffset: 1000 }}
                animate={{ strokeDashoffset: 0 }}
                transition={{ duration: 3, delay: 0.5 }}
              >
                <motion.path
                  d="M 10 10 Q 20 200 10 400 L 10 590"
                  stroke={healthColor}
                  strokeWidth="2"
                  fill="none"
                  opacity="0.3"
                  strokeDasharray="1000"
                />
              </motion.svg>
            )}

            {/* Plant Photo Container */}
            <div className="relative h-96 bg-bg-tertiary overflow-hidden">
              <PlantPhoto
                photoUrl={photoUrl}
                speciesName={plantSpecies}
                alt={plantName}
                className="w-full h-full object-cover"
                motionProps={{
                  initial: { scale: 0.95, opacity: 0 },
                  animate: { scale: 1, opacity: 1 },
                  transition: { delay: 0.4, duration: 0.8 },
                  whileHover: !shouldDisableAnimations ? { scale: 1.05 } : {},
                }}
              />

              {/* Active Care feedback — a single tint flash. Previously this
                  spawned 43 animating emoji nodes (💧🍃✨) per action. */}
              <AnimatePresence>
                {activeEffect && (
                  <motion.div
                    key={activeEffect}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: shouldDisableAnimations ? 0 : 0.2 }}
                    aria-hidden="true"
                    className="absolute inset-0 pointer-events-none z-20"
                    style={{
                      backgroundColor: activeEffect === 'water' ? 'rgba(59,130,246,0.10)'
                        : activeEffect === 'prune' ? 'rgba(16,185,129,0.10)'
                        : 'rgba(245,158,11,0.10)',
                    }}
                  />
                )}
              </AnimatePresence>

              {/* Engraved Brass Barometer / Score Ring */}
              <motion.div
                title={`Health score from your latest check-in (${lastAnalyzed || 'recent'})`}
                className="absolute bottom-5 right-5 w-26 h-26 rounded-full brass-bezel flex flex-col items-center justify-center backdrop-blur-md text-center cursor-default z-20 p-1"
                animate={!shouldDisableAnimations ? {
                  boxShadow: [
                    '0 4px 14px rgba(184,149,82,0.3), inset 0 2px 4px rgba(255,255,255,0.9), inset 0 -2px 4px rgba(90,65,25,0.45)',
                    '0 6px 22px rgba(184,149,82,0.55), inset 0 2px 4px rgba(255,255,255,0.9), inset 0 -2px 4px rgba(90,65,25,0.45)',
                    '0 4px 14px rgba(184,149,82,0.3), inset 0 2px 4px rgba(255,255,255,0.9), inset 0 -2px 4px rgba(90,65,25,0.45)'
                  ]
                } : {}}
                transition={{ duration: 0.2, ease: 'easeOut' }}
              >
                <div className="text-[7px] font-black uppercase tracking-[0.22em] text-[#7a602f] dark:text-[#d4af37]/90 leading-tight">
                  BAROMETER
                </div>
                <div className="text-2xl font-serif font-black text-[#2c1d08] dark:text-[#f7edd6] leading-none my-0.5">
                  {healthScore}%
                </div>
                <div className="text-[8px] font-bold uppercase tracking-wider text-[#3d5a3d] dark:text-[#8fb58f]">
                  {healthLabel}
                </div>
                {latestMilestone && (
                  <div
                    className="text-[7px] font-mono font-bold tracking-wide text-[#3d5a3d] dark:text-[#8fb58f] mt-0.5 truncate max-w-[120px]"
                    title={`Recovery milestone earned ${new Date(latestMilestone.at).toLocaleDateString()}`}
                  >
                    🏅 {latestMilestone.kind.replace(/_/g, ' ')}
                  </div>
                )}
                <div className="text-[6px] font-mono tracking-widest text-[#7a602f]/70 dark:text-[#d4af37]/60 mt-0.5">
                  VITALITY GAUGE
                </div>
              </motion.div>

              {/* Analyzed Zinc Badge */}
              <motion.div
                className="absolute top-5 right-5 px-3 py-1.5 rounded-sm zinc-stake text-[11px] font-serif tracking-wider shadow-sm flex items-center gap-1.5"
                initial={{ opacity: 0, y: -20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.6, duration: 0.4 }}
              >
                <span>✨</span>
                <span>{lastAnalyzed}</span>
              </motion.div>
            </div>

            {/* Plant Info & Oiled Teak Potting Bench Actions */}
            <div className="p-8 bg-gradient-to-b from-transparent to-black/[0.02] dark:to-white/[0.02]">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.5, duration: 0.4 }}
              >
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-3 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-sm zinc-stake font-serif tracking-widest text-[10px] uppercase font-bold shadow-xs">
                      Specimen no. 0{plantIndex + 1}
                    </span>
                    {isDemo && (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 text-[10px] font-mono font-bold uppercase tracking-wider">
                        Demo sample
                      </span>
                    )}
                    {/* h1: with a garden, the featured specimen is what this
                        page is about. */}
                    <h1
                      className="text-3xl font-serif font-bold text-text-bark"
                    >
                      {plantName}
                    </h1>
                  </div>
                  <motion.button
                    whileHover={{ scale: 1.2 }}
                    whileTap={{ scale: 0.9 }}
                    onClick={() => {
                      triggerHaptic('light');
                      setIsEditModalOpen(true);
                    }}
                    aria-label={`Edit ${plantName} profile`}
                    className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-xl cursor-pointer p-2 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--moss)] focus-visible:ring-offset-1"
                  >
                    <Pencil size={17} className="text-text-stone" aria-hidden="true" />
                  </motion.button>
                </div>
                <p
                  className="text-xs font-serif italic mb-5 text-moss tracking-wide"
                >
                  Botanical Classification: {plantSpecies}
                </p>

                {/* Potting Bench Care Tools Tray */}
                <div className="pt-4 border-t border-border-light/60 flex flex-wrap items-center gap-3">
                  <span className="text-[9px] uppercase font-mono tracking-widest text-text-stone/70 mr-1">
                    Bench Tools:
                  </span>
                  <motion.button
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    onClick={() => handleTriggerAction('water')}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-blue-500/25 bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-600 hover:text-white transition-all text-xs font-bold font-serif focus:outline-none cursor-pointer"
                  >
                    <Droplets size={14} aria-hidden="true" /> Water
                  </motion.button>
                  <motion.button
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    onClick={() => handleTriggerAction('prune')}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white transition-all text-xs font-bold font-serif focus:outline-none cursor-pointer"
                  >
                    <Scissors size={14} aria-hidden="true" /> Prune
                  </motion.button>
                  <motion.button
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    onClick={() => handleTriggerAction('nourish')}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-600 hover:text-white transition-all text-xs font-bold font-serif focus:outline-none cursor-pointer"
                  >
                    <FlaskConical size={14} aria-hidden="true" /> Tonic
                  </motion.button>
                </div>
              </motion.div>
            </div>
          </div>
          )}
        </motion.div>


        {/* Right Panel - Garden Pulse */}
        <motion.div
          initial={{ opacity: 0, x: 50 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.4, duration: 0.6 }}
          className="flex flex-col gap-6"
        >
          <motion.section
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.5, duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            className="rounded-[var(--radius-md)] border border-border-light bg-bg-secondary p-6 shadow-[var(--shadow-sm)]"
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-muted">Garden status</p>
            {/* text-moss-dark, not text-moss: the pale moss span measures
                4.09:1 on the card ground — under the 4.5:1 text minimum. */}
            <h2 className="mt-2 text-xl font-serif font-semibold text-text-bark">
              {greeting.salutation}, <span className="text-moss-dark">{greeting.name}</span>
            </h2>
            <p className="mt-1 text-sm text-text-stone">{greeting.detail}</p>
            <dl className="mt-6 grid grid-cols-2 border-t border-border-light">
              {[
                { label: 'Temperature', value: weather?.temp != null ? `${Math.round(weather.temp)}°C` : 'Not set', hint: weather?.temp == null ? 'Set city above' : undefined },
                { label: 'Humidity', value: weather?.humidity != null ? `${Math.round(weather.humidity)}%` : 'Not set', hint: weather?.humidity == null ? 'Set city above' : undefined },
                { label: 'Plants', value: totalPlants.toString() },
                { label: 'Current streak', value: `${profile?.currentStreak || 0}d` }
              ].map((stat) => (
                <div key={stat.label} className="border-b border-border-light py-4 odd:pr-4 even:pl-4 even:border-l">
                  <dt className="text-xs text-text-stone">{stat.label}</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums text-text-bark">{stat.value}</dd>
                  {stat.hint && <dd className="text-[11px] text-text-muted mt-0.5">{stat.hint}</dd>}
                </div>
              ))}
            </dl>
          </motion.section>

          {/* Add Plant Button */}
          <motion.button
            onClick={onAddPlant}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            aria-label="Add plant"
            className="w-full min-h-11 py-3 rounded-[var(--radius-sm)] font-semibold text-white transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--moss)] focus-visible:ring-offset-2 active:scale-[0.99]"
            style={{
              background: 'var(--moss-deep)',
              boxShadow: 'var(--shadow-sm)'
            }}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.7, duration: 0.4 }}
          >
            <span>Add plant</span>
          </motion.button>
        </motion.div>
      </div>

      {/* Glassmorphic Nickname Edit Modal (Ensures Layout Stability) */}
      <AnimatePresence>
        {isEditModalOpen && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsEditModalOpen(false)}
              className="absolute inset-0 bg-black/40 backdrop-blur-md"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="relative w-full max-w-sm rounded-[2rem] border border-border-light bg-bg-secondary p-8 shadow-2xl backdrop-blur-2xl text-center"
            >
              <h3 className="text-2xl font-serif font-bold text-text-bark mb-2">Rename Specimen</h3>
              <p className="text-xs text-text-stone mb-6">Choose a new designation for {plantSpecies}</p>
              
              <input
                type="text"
                aria-label="New specimen nickname"
                value={editedName}
                onChange={(e) => setEditedName(e.target.value)}
                placeholder="Enter nickname..."
                className="w-full px-4 py-3 rounded-xl border border-border-light bg-bg-tertiary text-text-bark text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-moss mb-6"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveNickname();
                }}
              />

              <div className="flex flex-col gap-3">
                <div className="flex gap-3">
                  <button
                    onClick={() => setIsEditModalOpen(false)}
                    className="flex-1 py-3 rounded-full text-xs font-bold border border-border-light hover:bg-bg-tertiary text-text-stone transition-all"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveNickname}
                    className="flex-1 py-3 rounded-full text-xs font-bold text-white bg-moss hover:bg-moss-dark transition-all shadow-lg shadow-moss/20"
                  >
                    Save designation
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleDeletePlant}
                  className="w-full py-2.5 rounded-full text-[11px] font-mono font-bold uppercase tracking-wider text-red-600 dark:text-red-400 hover:bg-red-500/10 border border-red-500/20 transition-all"
                >
                  Delete Specimen from Cloud
                </button>
              </div>

            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}
