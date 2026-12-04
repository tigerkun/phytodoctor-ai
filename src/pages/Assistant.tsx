import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { motion } from 'framer-motion';
import { Send, User, Bot, Loader2, Mic, ArrowLeft, ShieldCheck, RefreshCw, BookmarkPlus, Check, Sparkles } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAppBack } from '../hooks/useAppBack';
import { chatWithBotanist, type Message } from '../services/chatService';
import { useHasCloudAuth } from '../hooks/useIsAuthenticated';
import { useToast } from '../components/Toast';
import { triggerHaptic, playAudio } from '../utils/hapticAudio';
import { db } from '../db/database';
import { useLiveQuery } from 'dexie-react-hooks';
import { buildPriorityQueue, summarizeGardenHealth } from '../services/gardenDashboardService';
import { gardenerProfile } from '../services/gardenDashboardService';
import {
  buildGardenContext,
  assistantContextEnabled,
  type GardenContext,
} from '../lib/assistantContext';
import GardenActionChips from '../components/assistant/GardenActionChips';
import { GameService } from '../services/gameService';
import PageWrapper from '../components/home/PageWrapper';

const STORAGE_KEY = 'phytodoctor_assistant_history';
const SAVED_NOTES_KEY = 'phytodoctor_assistant_saved_notes';

/** Per-turn ceiling enforced by /api/chat. Kept in step with the server. */
const MAX_MESSAGE_CHARS = 4000;

const safeDecode = (val: string | null | undefined): string => {
  if (!val) return '';
  try {
    return decodeURIComponent(val);
  } catch {
    return val;
  }
};

const DEFAULT_WELCOME_MESSAGE: Message = {
  role: 'model',
  content: "Greetings! I am PhytoDoctor AI's Chief Master Botanist and Plant Pathologist. How can I assist you with your botanical specimens, soil chemistry, or pathology today?"
};

const QUICK_TOPICS = [
  "🌿 Why are my plant's leaves turning yellow?",
  "💧 How do I tell if I am overwatering or underwatering?",
  "🪲 Best organic remedy for fungus gnats or spider mites",
  "🧪 How to balance soil pH for indoor tropicals",
  "🌱 Optimal humidity and light calibration"
];

export default function Assistant() {
  const { success, warning, info } = useToast();
  const [searchParams] = useSearchParams();
  const hasCloudAuth = useHasCloudAuth();
  // Resolved the same way the header does it. Reaching the gardener from a
  // shared plant link is the common cold-start case, and navigate(-1) had
  // nothing to walk back to there.
  const { target: backTarget, goBack } = useAppBack();

  // The ledger the Chief Botanist reads before answering: live plant records
  // feed the "For Your Garden" collective read below.
  const dbPlants = useLiveQuery(() => db.plants.toArray(), []);
  const gardenSummary = useMemo(
    () => (dbPlants?.length ? summarizeGardenHealth(dbPlants as any) : null),
    [dbPlants],
  );
  const gardenTasks = useMemo(
    () => (dbPlants?.length ? buildPriorityQueue(dbPlants as any) : []),
    [dbPlants],
  );

  const plantName = searchParams.get('plantName');
  const species = searchParams.get('species');
  const initialQuery = searchParams.get('query');

  /** Fresh garden briefing per send (see assistantContext.ts). Read at send
   *  time, not at mount, so a long-lived conversation answers from the
   *  garden as it is now. Gated by the Settings privacy toggle. */
  const gardenNow = async (): Promise<GardenContext | undefined> => {
    if (!assistantContextEnabled()) return undefined;
    try {
      const plants = await db.plants.toArray();
      if (!plants.length) return undefined;
      const garden = buildGardenContext({
        plants: plants as any,
        tasks: buildPriorityQueue(plants as any),
        skill: gardenerProfile().skill,
      }) ?? undefined;
      setBriefNote(garden?.truncated ? 'Garden brief truncated — only the most urgent plants are shared.' : null);
      return garden;
    } catch {
      setBriefNote(null);
      return undefined;
    }
  };
  // The real plant id, when the caller knows it. Without this the note-saving
  // path had to invent a slug, and every note it filed was orphaned: it was
  // written under e.g. "monstera-deliciosa" while the Field Notebook queries
  // `notes.where('plantId').equals(<uuid>)`, so nothing ever came back. The
  // toast said it was filed and it was not.
  const plantIdParam = searchParams.get('plantId');

  // Load persistent conversation history from localStorage
  const [messages, setMessages] = useState<Message[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Fall back to default
    }
    return [DEFAULT_WELCOME_MESSAGE];
  });

  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [savedNotes, setSavedNotes] = useState<Record<number, boolean>>(() => {
    try {
      const saved = localStorage.getItem(SAVED_NOTES_KEY);
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return {};
  });
  const scrollRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);
  const initialSentRef = useRef(false);
  // Live read: the Settings toggle applies without a reload.
  const contextOn = assistantContextEnabled();
  const [briefNote, setBriefNote] = useState<string | null>(null);

  // Sync messages to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
    } catch {
      // Storage quota or disabled
    }
  }, [messages]);

  // Sync saved dispatches state to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(SAVED_NOTES_KEY, JSON.stringify(savedNotes));
    } catch {
      // Storage quota or disabled
    }
  }, [savedNotes]);

  // Auto-send query if supplied via URL
  useEffect(() => {
    if (initialSentRef.current) return;
    if (plantName || initialQuery) {
      initialSentRef.current = true;
      const nameDecoded = safeDecode(plantName);
      const speciesDecoded = safeDecode(species);
      const queryPrompt = initialQuery
        ? safeDecode(initialQuery)
        : `Hello Master Botanist! I would love expert guidance on caring for my ${nameDecoded}${speciesDecoded ? ` (${speciesDecoded})` : ''}. What are the primary care rules and health risk indicators I should know?`;

      const userMessage: Message = { role: 'user', content: queryPrompt };
      setMessages(prev => [...prev, userMessage]);
      setLoading(true);
      triggerHaptic('medium');
      playAudio('chime');

      (async () => {
        try {
          const garden = await gardenNow();
          const response = await chatWithBotanist([DEFAULT_WELCOME_MESSAGE, userMessage], garden);
          setMessages(prev => [...prev, { role: 'model', content: response }]);
          playAudio('leaf-rustle');
          triggerHaptic('light');
        } catch (err: any) {
          const isSignIn = err?.code === 'SIGN_IN_REQUIRED' || /sign in with a sanctuary account/i.test(String(err?.message || ''));
          setMessages(prev => [...prev, {
            role: 'model',
            content: isSignIn
              ? err.message
              : "I am having a momentary connection delay with the Royal Botanical archives. Please verify your connection and transmit your inquiry again."
          }]);
        } finally {
          setLoading(false);
        }
      })();
    }
  }, [plantName, species, initialQuery]);

  // Speech Recognition setup with fallback handling and cleanup
  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      const rec = new SpeechRecognition();
      rec.continuous = false;
      rec.interimResults = false;
      rec.lang = 'en-US';

      rec.onstart = () => {
        setIsListening(true);
        triggerHaptic('light');
      };
      rec.onend = () => setIsListening(false);
      rec.onerror = () => {
        setIsListening(false);
        warning("Voice dictation encountered an audio capture issue. Please verify microphone permissions.");
      };
      rec.onresult = (e: any) => {
        const transcript = e.results[0]?.[0]?.transcript;
        if (transcript) {
          setInput(prev => (prev ? prev + ' ' + transcript : transcript));
          triggerHaptic('light');
        }
      };
      recognitionRef.current = rec;
    }

    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
      }
    };
  }, [warning]);

  const handleMicClick = () => {
    if (!recognitionRef.current) {
      warning("Telegraph voice dictation is not supported in this browser. Google Chrome or Edge is recommended.");
      return;
    }
    if (isListening) {
      recognitionRef.current.stop();
    } else {
      try {
        recognitionRef.current.start();
      } catch {
        recognitionRef.current.stop();
      }
    }
  };

  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const handleSend = async (textToSend?: string) => {
    const raw = (textToSend || input).trim();
    if (!raw || loading) return;

    // Matches the server's per-turn ceiling. Truncating here means the user
    // sees the trimmed text in their own transcript rather than discovering
    // mid-conversation that the server silently dropped it.
    const messageText = raw.length > MAX_MESSAGE_CHARS ? raw.slice(0, MAX_MESSAGE_CHARS) : raw;

    triggerHaptic('medium');
    playAudio('chime');
    setLastFailedPrompt(null);

    const userMessage: Message = { role: 'user', content: messageText };
    const updatedMessages = [...messages, userMessage];
    setMessages(updatedMessages);
    if (!textToSend) setInput('');
    setLoading(true);

    try {
      const response = await chatWithBotanist(updatedMessages, await gardenNow());
      setMessages(prev => [...prev, { role: 'model', content: response }]);
      playAudio('leaf-rustle');
      triggerHaptic('light');
    } catch (err: any) {
      // The generic reply the user sees stays as-is, but the underlying reason
      // goes to the console. Swallowing it entirely meant a real, permanent
      // failure (a poisoned history, a rejected payload) was indistinguishable
      // from a transient network blip.
      console.error('[Assistant] Botanist inquiry failed:', err);
      const isSignIn = err?.code === 'SIGN_IN_REQUIRED' || /sign in with a sanctuary account/i.test(String(err?.message || ''));
      setLastFailedPrompt(isSignIn ? null : messageText);
      setMessages(prev => [...prev, {
        role: 'model',
        content: isSignIn
          ? err.message
          : "Couldn't respond right now — please check your connection and retry."
      }]);
    } finally {
      setLoading(false);
    }
  };

  const handleClearChat = () => {
    if (messages.length > 1 && !window.confirm('Clear this chat history from this device? Any replies you saved to Field Notes will stay safe.')) {
      return;
    }
    triggerHaptic('medium');
    setLastFailedPrompt(null);
    setMessages([DEFAULT_WELCOME_MESSAGE]);
    setSavedNotes({});
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(SAVED_NOTES_KEY);
    } catch {
      // ignore
    }
    info("Chat cleared on this device. Saved Field Notes were kept.");
  };

  // File Chief Botanist directive into Dexie Plant Notes
  const handleSaveToNotes = async (content: string, index: number) => {
    try {
      triggerHaptic('light');
      const decodedPlant = safeDecode(plantName);

      // Prefer the caller's real plant id. A general consultation (someone
      // opened the Assistant from the nav with no plant in mind) is not a
      // plant's note at all, so it gets its own bucket rather than being
      // filed against a made-up plant that will never be opened again.
      const isGeneralConsult = !plantIdParam;
      const plantSlug = isGeneralConsult
        ? 'botanical-consultation'
        : plantIdParam;

      await db.notes.add({
        id: `dispatch-${Date.now()}-${index}`,
        plantId: plantSlug,
        userId: GameService.getUserId(),
        content: content.replace(/<[^>]*>?/gm, ''),
        category: 'observation',
        tags: [
          'botanist-dispatch',
          'kew-consultation',
          ...(isGeneralConsult ? ['general-consult'] : []),
          decodedPlant || 'botanical-advice',
        ],
        createdAt: new Date()
      });
      setSavedNotes(prev => ({ ...prev, [index]: true }));
      playAudio('leaf-rustle');
      success(
        isGeneralConsult
          ? 'Filed to your consultation log.'
          : `Saved to ${decodedPlant || 'this plant'}'s Field Notebook.`
      );
    } catch (e) {
      warning("Unable to file dispatch to local database.");
    }
  };

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading]);

  // Formatter for markdown, numbered directives and lists
  const formatMessage = useCallback((text: string) => {
    if (!text || typeof text !== 'string') return { __html: '' };
    const cleanText = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const escaped = cleanText.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    let html = escaped.replace(/\*\*(.*?)\*\*/g, '<strong class="font-bold text-moss-dark dark:text-[#a8d5a8]">$1</strong>');
    html = html.replace(/\*(.*?)\*/g, '<em class="italic opacity-90">$1</em>');
    html = html.replace(/`([^`]+)`/g, '<code class="px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10 font-mono text-[11px]">$1</code>');
    
    const lines = html.split('\n');
    const formattedLines = lines.map(line => {
      const trimmed = line.trim();
      // Numbered care directives
      const numMatch = trimmed.match(/^(\d+)\.\s+(.*)/);
      if (numMatch) {
        return `<div class="flex items-start gap-2 my-1.5 pl-1"><span class="inline-flex items-center justify-center w-5 h-5 rounded-full bg-moss/20 text-moss text-[10px] font-mono font-bold shrink-0 mt-0.5 border border-moss/30">${numMatch[1]}</span><span class="flex-1">${numMatch[2]}</span></div>`;
      }
      // Bullet lists
      if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
        return `<li class="ml-5 list-disc mb-1 leading-snug">${trimmed.substring(2)}</li>`;
      }
      return line;
    });

    const joined = formattedLines.join('<br />').replace(/(<\/div>|<\/li>)<br \/>/g, '$1');
    return { __html: joined };
  }, []);

  return (
    <PageWrapper className="min-h-screen skin-consult text-text-bark font-sans pb-16">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
        
        {/* Header Masthead */}
        <div className="flex items-center justify-between gap-4 mb-6 pb-5 border-b-2 border-[#3d5a3d]/25">
          <div className="flex items-center gap-3.5">
            <button
              onClick={goBack}
              aria-label={backTarget.label}
              className="min-h-[44px] min-w-[44px] p-2 rounded-md bg-[#2b3d2b] hover:bg-[#1f2d1f] text-[#f4ecd8] border border-[#4a634a]/40 shadow-sm transition-all active:scale-95 flex items-center justify-center"
              title="Return to Conservatory"
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <p className="text-[9px] font-black uppercase tracking-[0.28em] text-moss dark:text-[#8fb58f]">
                Plant Care Assistant
              </p>
              <h1 className="text-2xl sm:text-3xl font-serif font-bold text-[#1f2f21] dark:text-[#e4ede4] tracking-tight">
                Gardener AI
              </h1>
              <p className="text-xs text-text-stone font-medium">
                Ask about plant symptoms, watering, soil, light, or pests
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {plantName && (
              <div className="hidden md:flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-600/30 text-amber-800 dark:text-amber-300 text-xs font-semibold">
                <Sparkles size={13} /> Specimen: {safeDecode(plantName)}
              </div>
            )}
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-moss/10 border border-moss/20 text-moss text-xs font-bold">
              <ShieldCheck size={14} /> Botanical Guardrails Active
            </div>
          </div>
        </div>

        {/* For Your Garden — the Chief Botanist has read the ledger: the
            collective health read plus today's most urgent care items, from
            the same evaluators the Home dashboard uses. */}
        {gardenSummary && (
          <div className="mb-6 px-5 py-4 rounded-2xl border border-[#3d5a3d]/25 bg-[#f4f8f1] dark:bg-[#1d2a1e]">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="text-xs font-bold text-[#2e2117] dark:text-[#faebd7]">
                For Your Garden: {gardenSummary.headline}
              </p>
              {gardenTasks.length > 0 && (
                <ul className="w-full space-y-1 mt-1">
                  {gardenTasks.slice(0, 3).map(t => (
                    <li key={`${t.kind}-${t.plantId}`} className="text-[11px] text-text-stone">
                      · {t.plantName}: {t.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {!hasCloudAuth && (
          <div className="mb-5 px-4 py-3 rounded-2xl border border-[#c5a059]/40 bg-[#faf4e4] dark:bg-[#231d14] flex items-center justify-between gap-3 flex-wrap">
            <p className="text-xs text-[#5d4727] dark:text-[#ebd7b2]">
              Gardener AI chat requires a signed-in Sanctuary account. Guest and local-only sessions keep plant records and leaf scans on this device.
            </p>
            <Link
              to="/auth"
              className="min-h-[44px] inline-flex items-center px-3.5 py-2 rounded-lg bg-[#244b2f] text-[#f4eee1] text-xs font-bold hover:bg-[#2d5c3a] transition-colors"
            >
              Sign in
            </Link>
          </div>
        )}

        {/* Hunter-Green Leather Desk Blotter */}
        <div className="desk-blotter relative flex flex-col h-[670px] max-h-[78vh] overflow-hidden">
          
          {/* Four Ornate Brass Corner Brackets */}
          <div className="tactile-brass-corner tactile-brass-corner-tl" aria-hidden="true" />
          <div className="tactile-brass-corner tactile-brass-corner-tr" aria-hidden="true" />
          <div className="tactile-brass-corner tactile-brass-corner-bl" aria-hidden="true" />
          <div className="tactile-brass-corner tactile-brass-corner-br" aria-hidden="true" />

          {/* Blotter Chrome Header */}
          <div className="relative z-10 px-5 sm:px-7 py-3.5 bg-[#172b1d] border-b border-[#2d4d35] text-[#f4ecd8] flex items-center justify-between shrink-0 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-moss/30 border border-moss/50 flex items-center justify-center text-[#d4af37] shadow-inner">
                <Bot size={19} />
              </div>
              <div>
                <h3 className="font-serif font-bold text-sm sm:text-base leading-tight tracking-wide text-[#fdf8ed]">
                  Gardener AI
                </h3>
                <p className="text-[10px] uppercase font-mono font-bold tracking-widest text-[#9ec49e] opacity-90">
                  Plant care, diagnosis &amp; soil advice
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              {/* Decorative Postal Stamp */}
              <div 
                className="tactile-postal-stamp flex shrink-0" 
                aria-hidden="true"
              >
                <span className="leading-none text-[5.5px] tracking-wider opacity-85">GARDENER AI</span>
                <span className="font-mono text-[6.5px] font-black my-0.5 tracking-wider">BOTANIC DESK</span>
                <span className="text-[6px] tracking-tight font-extrabold leading-none">★ AI ADVICE ★</span>
                <span className="text-[5px] mt-0.5 opacity-75 font-mono">CARE GUIDE</span>
              </div>

              <button
                onClick={handleClearChat}
                className="min-h-[44px] px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[#f4ecd8] transition-all text-xs font-semibold flex items-center gap-1.5 border border-white/15 active:scale-95"
                title="Clear chat history on this device (keeps saved Field Notes)"
                aria-label="Clear chat"
              >
                <RefreshCw size={13} aria-hidden="true" /> Clear chat
              </button>
            </div>
          </div>

          {/* Messages Stream Area */}
          <div 
            ref={scrollRef} 
            className="relative z-10 flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 scroll-smooth"
            style={{ scrollbarWidth: 'thin' }}
          >
            {messages.map((m, idx) => (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2 }}
                className={`flex gap-3 ${m.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}
              >
                {/* Author Avatar Key */}
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 shadow-sm border ${
                  m.role === 'user' 
                    ? 'bg-[#c17f59] border-[#9c5f3b] text-[#fbf7ee]' 
                    : 'bg-[#2b4c34] border-[#4a7255] text-[#f4ecd8]'
                }`}>
                  {m.role === 'user' ? <User size={15} /> : <Bot size={15} />}
                </div>

                {/* Message Container */}
                <div className={`max-w-[88%] sm:max-w-[80%] ${
                  m.role === 'user' ? 'vellum-slip p-4 text-xs sm:text-sm leading-relaxed' : 'observatory-letter p-4 sm:p-5 text-xs sm:text-sm leading-relaxed'
                }`}>
                  {/* Observatory Letter Header for Model */}
                  {m.role === 'model' && (
                    <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-[#a89476]/30 dark:border-[#4a634d]/40 text-[10px] uppercase font-mono tracking-wider text-moss dark:text-[#88c988] font-bold">
                      <span>Botanical Observatory Communiqué</span>
                      <span>No. {idx + 1}</span>
                    </div>
                  )}

                  {/* User folded slip stamp header */}
                  {m.role === 'user' && (
                    <div className="pb-1.5 mb-2 border-b border-[#c2aa82]/30 dark:border-[#b89535]/30 text-[9px] uppercase font-mono tracking-wider text-[#8a6845] dark:text-[#d4af37] font-bold">
                      Inquirer Telegram Dispatch
                    </div>
                  )}

                  <div 
                    className="font-serif leading-relaxed" 
                    dangerouslySetInnerHTML={formatMessage(m.content)} 
                  />

                  {/* Model Action: File to Field Notes */}
                  {m.role === 'model' && m.content !== DEFAULT_WELCOME_MESSAGE.content && (
                    <div className="mt-3 pt-2.5 border-t border-[#a89476]/25 dark:border-[#4a634d]/30 flex items-center justify-end">
                      <button
                        onClick={() => handleSaveToNotes(m.content, idx)}
                        disabled={savedNotes[idx]}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-mono transition-all ${
                          savedNotes[idx]
                            ? 'bg-moss/20 text-moss font-bold cursor-default'
                            : 'bg-[#a89476]/15 hover:bg-[#a89476]/25 text-[#55402c] dark:text-[#d0c2ad] active:scale-95'
                        }`}
                        title="File into Specimen Notes in Dexie"
                      >
                        {savedNotes[idx] ? (
                          <>
                            <Check size={12} /> Filed to Field Notes
                          </>
                        ) : (
                          <>
                            <BookmarkPlus size={12} /> File Dispatch to Field Notes
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </motion.div>
            ))}

            {/* Transmitting / Thinking State */}
            {loading && (
              <motion.div 
                initial={{ opacity: 0, y: 6 }} 
                animate={{ opacity: 1, y: 0 }} 
                className="flex gap-3"
                role="status"
                aria-live="polite"
              >
                <div className="w-8 h-8 rounded-lg bg-[#2b4c34] border border-[#4a7255] text-[#f4ecd8] flex items-center justify-center shrink-0 shadow-sm">
                  <Loader2 className="animate-spin" size={15} aria-hidden="true" />
                </div>
                <div className="observatory-letter p-4 rounded-md flex items-center gap-3">
                  <div className="flex gap-1.5 items-center" aria-hidden="true">
                    <span className="w-2 h-2 bg-moss rounded-full animate-bounce [animation-delay:-0.3s]" />
                    <span className="w-2 h-2 bg-moss rounded-full animate-bounce [animation-delay:-0.15s]" />
                    <span className="w-2 h-2 bg-moss rounded-full animate-bounce" />
                  </div>
                  <span className="text-xs text-[#55402c] dark:text-[#c7dac7] font-mono">
                    Thinking… checking plant care notes
                  </span>
                </div>
              </motion.div>
            )}

            {lastFailedPrompt && !loading && (
              <div className="flex justify-start pl-11">
                <button
                  type="button"
                  onClick={() => handleSend(lastFailedPrompt)}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#c17f59]/15 hover:bg-[#c17f59]/25 border border-[#c17f59]/40 text-xs font-semibold text-[#fdf8ed]"
                >
                  <RefreshCw size={13} aria-hidden="true" /> Couldn&apos;t respond — Retry
                </button>
              </div>
            )}
          </div>

          {/* Quick Inquiry Telegraph Slips */}
          {messages.length <= 2 && (
            <div className="relative z-10 px-4 sm:px-6 py-2.5 bg-[#142419] border-t border-[#26402d] flex gap-2 overflow-x-auto scrollbar-none shrink-0">
              {/* min-h-[44px], not taller padding: these suggested questions
                  measured 32px tall at 390px, and they are how most
                  conversations start. The row scrolls horizontally, so the
                  taller chips do not crowd the composer. */}
              {QUICK_TOPICS.map((topic, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => handleSend(topic)}
                  className="min-h-[44px] px-3 py-1.5 shrink-0 bg-[#1c3324] hover:bg-[#254230] border border-[#3b5e43] rounded-md text-[11px] font-serif text-[#d8e6d8] hover:text-[#fff6df] transition-all shadow-xs active:scale-95"
                >
                  {topic}
                </button>
              ))}
            </div>
          )}

          {/* One-click garden acts — same queue the dashboard shows. */}
          <div className="relative z-10 px-4 sm:px-6 py-2 bg-[#142419] border-t border-[#26402d] shrink-0">
            {contextOn && (
              <p
                className="text-[9px] font-mono text-[#8fb8d4] mb-1.5"
                title="Plant names, health scores and care schedules are shared with the AI to personalize advice. Turn this off in Settings → Assistant Garden Context."
              >
                🌿 Personalized with your garden · off in Settings
              </p>
            )}
            {briefNote && (
              <p className="text-[9px] font-mono text-[#8fb8d4] mb-1.5">{briefNote}</p>
            )}
            <GardenActionChips variant="telegraph" />
          </div>

          {/* Telegraph Dispatch Input Area */}
          <div className="relative z-10 p-3.5 sm:p-5 bg-[#172b1d] border-t border-[#284832] shrink-0">
            <form onSubmit={(e) => { e.preventDefault(); handleSend(); }} className="relative flex items-center gap-2">
              <input
                type="text"
                aria-label="Message Gardener AI"
                value={input}
                onChange={(e) => setInput(e.target.value.slice(0, MAX_MESSAGE_CHARS))}
                placeholder={isListening ? 'Listening… speak now or tap mic to stop' : 'Ask about plant symptoms, watering, soil, light, or pests…'}
                className="flex-grow min-h-[44px] pl-4 pr-24 py-2.5 bg-[#fbf8f1] dark:bg-[#1c241e] border border-[#a89476]/50 dark:border-[#38533e] rounded-xl text-xs sm:text-sm text-text-bark dark:text-[#f0f6f0] placeholder:text-text-muted focus:outline-none focus:border-[#d4af37] focus:ring-2 focus:ring-[#d4af37]/20 transition-all shadow-inner"
              />
              
              {/* Voice Input Toggle */}
              <button
                type="button"
                onClick={handleMicClick}
                aria-pressed={isListening}
                aria-label={isListening ? 'Stop voice recording' : 'Start voice recording'}
                className={`absolute right-[54px] top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center telegraph-key-mic ${
                  isListening ? 'is-listening' : ''
                }`}
                title={isListening ? 'Listening… tap to stop recording' : 'Start voice recording'}
              >
                <Mic size={15} aria-hidden="true" />
              </button>

              {/* Send Message Button */}
              <button
                type="submit"
                disabled={loading || !input.trim()}
                aria-label="Send message"
                className="w-11 h-11 shrink-0 telegraph-key-send flex items-center justify-center disabled:opacity-40 disabled:pointer-events-none active:scale-95"
                title="Send message"
              >
                <Send size={16} aria-hidden="true" />
              </button>
            </form>
          </div>

        </div>

      </div>
    </PageWrapper>
  );
}
