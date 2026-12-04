import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Send, User, Bot, Loader2, MessageCircle, X, Mic } from 'lucide-react';
import { Link, useSearchParams, useLocation } from 'react-router-dom';
import { chatWithGardener, type Message } from '../services/chatService';
import { useHasCloudAuth } from '../hooks/useIsAuthenticated';
import { useToast } from '../components/Toast';
import { db } from '../db/database';
import {
  buildGardenContext,
  assistantContextEnabled,
  type GardenContext,
} from '../lib/assistantContext';
import { buildPriorityQueue } from '../services/gardenDashboardService';
import { gardenerProfile } from '../services/gardenDashboardService';
import { GameService } from '../services/gameService';
import GardenActionChips from './assistant/GardenActionChips';

export default function FloatingAssistant() {
  const { warning, success, info } = useToast();
  const hasCloudAuth = useHasCloudAuth();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const plantName = searchParams.get('plantName');
  const species = searchParams.get('species');
  // The real plant id when the caller knows it (PlantProfileDrawer passes
  // it) — filing notes under a made-up slug orphans them, the same lesson
  // the full Assistant page recorded.
  const plantIdParam = searchParams.get('plantId');
  // Live read, not mount-time: a toggle in Settings applies without a reload.
  const contextOn = assistantContextEnabled();
  const [briefNote, setBriefNote] = useState<string | null>(null);

  /** Fresh garden briefing per send — one cheap Dexie read, so the model
   *  always answers from the garden as it is right now, not as it was when
   *  the drawer opened. Weather alerts are deliberately absent: there is no
   *  consented location here to read a forecast for. Gated by the Settings
   *  privacy toggle: off means nothing about the garden leaves the device. */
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
      return undefined; // private-mode Dexie — answer without the briefing
    }
  };

  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([
    { role: 'model', content: "Greetings. I am PhytoDoctor's Master Gardener. How can I assist you?" }
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);

  // If a plant query is passed in the URL, automatically open and send
  useEffect(() => {
    const queryParam = searchParams.get('query');
    if (plantName || queryParam) {
      setIsOpen(true);
      const nameDecoded = plantName ? decodeURIComponent(plantName) : '';
      const speciesDecoded = species ? decodeURIComponent(species) : '';
      const initialPrompt = queryParam 
        ? decodeURIComponent(queryParam)
        : `Hello Master Gardener! I would love some specific advice on caring for my plant, ${nameDecoded}${speciesDecoded ? ` (${speciesDecoded})` : ''}. Can you check its status and suggest any premium care recipes?`;
      
      const userMessage: Message = { role: 'user', content: initialPrompt };
      setMessages(prev => [...prev, userMessage]);
      setLoading(true);

      (async () => {
        try {
          const garden = await gardenNow();
          const response = await chatWithGardener([
            { role: 'model', content: "Greetings. I am PhytoDoctor's Master Gardener. How can I assist you with your botanical specimens today?" },
            userMessage
          ], garden);
          setMessages(prev => [...prev, { role: 'model', content: response }]);
        } catch (err: any) {
          const isSignIn = err?.code === 'SIGN_IN_REQUIRED' || /sign in with a sanctuary account/i.test(String(err?.message || ''));
          setMessages(prev => [...prev, {
            role: 'model',
            content: isSignIn ? err.message : "I'm having trouble connecting to my botanical knowledge base right now. Please try again later."
          }]);
        } finally {
          setLoading(false);
        }
      })();
    }
  }, [plantName, species, searchParams]);

  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      const rec = new SpeechRecognition();
      rec.continuous = false;
      rec.interimResults = false;
      rec.lang = 'en-US';

      rec.onstart = () => setIsListening(true);
      rec.onend = () => setIsListening(false);
      rec.onresult = (e: any) => {
        const transcript = e.results[0][0].transcript;
        setInput(prev => (prev ? prev + ' ' + transcript : transcript));
      };
      recognitionRef.current = rec;
    }
  }, []);

  const handleMicClick = () => {
    if (!recognitionRef.current) {
      warning("Speech recognition is not supported in this browser. Please use Google Chrome.");
      return;
    }
    if (isListening) recognitionRef.current.stop();
    else recognitionRef.current.start();
  };

  const handleSuggestionClick = async (suggestion: string) => {
    if (loading) return;
    const userMessage: Message = { role: 'user', content: suggestion };
    setMessages(prev => [...prev, userMessage]);
    setLoading(true);
    try {
      const response = await chatWithGardener([...messages, userMessage], await gardenNow());
      setMessages(prev => [...prev, { role: 'model', content: response }]);
    } catch (err: any) {
      const isSignIn = err?.code === 'SIGN_IN_REQUIRED' || /sign in with a sanctuary account/i.test(String(err?.message || ''));
      setMessages(prev => [...prev, { role: 'model', content: isSignIn ? err.message : "I'm having trouble connecting right now." }]);
    } finally {
      setLoading(false);
    }
  };

  // File the last reply into the Field Notebook — the drawer's conversation
  // had no notes path at all; the full Assistant page's per-message button
  // set the pattern (real plant id, honest general-consult bucket).
  const saveLastReply = async () => {
    const lastModel = [...messages].reverse().find(m => m.role === 'model');
    if (!lastModel) {
      info('Nothing to save yet.');
      return;
    }
    try {
      await db.notes.add({
        id: `dispatch-${Date.now()}`,
        plantId: plantIdParam || 'botanical-consultation',
        userId: GameService.getUserId(),
        content: lastModel.content.replace(/<[^>]*>?/gm, ''),
        category: 'observation',
        tags: ['botanist-dispatch', plantName || 'botanical-advice'],
        createdAt: new Date(),
      });
      success('Saved the last reply to your Field Notebook. 📝');
    } catch (err) {
      console.error('[floating-assistant] save to notes failed:', err);
      info('Could not save the note.');
    }
  };

  const formatMessage = (text: string) => {
    const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    let html = escaped.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*(.*?)\*/g, '<em>$1</em>');
    html = html.split('\n').map(line => {
      const trimmed = line.trim();
      if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
        return `<li class="ml-4 list-disc mb-1">${trimmed.substring(2)}</li>`;
      }
      return line;
    }).join('<br />');
    return { __html: html };
  };

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading, isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || loading) return;

    const userMessage: Message = { role: 'user', content: input };
    setMessages(prev => [...prev, userMessage]);
    setInput('');
    setLoading(true);

    try {
      const response = await chatWithGardener([...messages, userMessage], await gardenNow());
      setMessages(prev => [...prev, { role: 'model', content: response }]);
    } catch (err: any) {
      const isSignIn = err?.code === 'SIGN_IN_REQUIRED' || /sign in with a sanctuary account/i.test(String(err?.message || ''));
      setMessages(prev => [...prev, { role: 'model', content: isSignIn ? err.message : "I'm having trouble connecting right now." }]);
    } finally {
      setLoading(false);
    }
  };

  // Only show on home page if requested specifically, but typical convention is global.
  // We'll show it globally unless explicitly asked to hide.
  if (location.pathname === '/auth') return null;

  return (
    <div className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-4 md:bottom-6 md:right-6 z-[9999]">
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            transition={{ duration: 0.2 }}
            className="absolute bottom-16 right-0 w-[380px] max-w-[90vw] h-[500px] max-h-[calc(100dvh-11rem)] md:max-h-[70vh] bg-bg-glass backdrop-blur-xl rounded-[2rem] border border-border-light shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="px-6 py-4 bg-moss text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center">
                  <Bot size={18} />
                </div>
                <div>
                  <h3 className="font-bold text-sm leading-tight">Master Gardener</h3>
                  <p className="text-[10px] font-medium opacity-80 uppercase tracking-widest">AI Assistant</p>
                </div>
              </div>
              <button 
                onClick={() => setIsOpen(false)}
                aria-label="Close assistant"
                className="w-8 h-8 rounded-full hover:bg-white/20 flex items-center justify-center transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Navigation hops live on the Quick Actions FAB now — this
                drawer's job is the conversation. */}

            {/* Chat Body */}
            <div ref={scrollRef} className="flex-grow overflow-y-auto p-4 space-y-4 scroll-smooth">
              {!hasCloudAuth && (
                <div className="p-3 rounded-xl border border-[#c5a059]/40 bg-[#faf4e4] dark:bg-[#231d14] text-[11px] text-[#5d4727] dark:text-[#ebd7b2] flex items-center justify-between gap-2">
                  <span>Sign in with a Sanctuary account to use Gardener AI chat.</span>
                  <Link
                    to="/auth"
                    onClick={() => setIsOpen(false)}
                    className="min-h-[44px] inline-flex items-center shrink-0 px-3 py-1.5 rounded-md bg-moss text-white font-bold"
                  >
                    Sign in
                  </Link>
                </div>
              )}
              {messages.map((m, i) => (
                <div key={i} className={`flex gap-2 ${m.role === 'user' ? 'flex-row-reverse' : ''}`}>
                  <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 shadow-sm ${
                    m.role === 'user' ? 'bg-terracotta text-white' : 'bg-moss text-white'
                  }`}>
                    {m.role === 'user' ? <User size={14} /> : <Bot size={14} />}
                  </div>
                  
                  <div 
                    className={`max-w-[75%] p-3 rounded-2xl text-xs leading-relaxed ${
                      m.role === 'user' 
                      ? 'bg-bg-tertiary text-text-bark rounded-tr-none' 
                      : 'bg-bg-secondary border border-border-light shadow-sm rounded-tl-none font-medium text-text-stone'
                    }`}
                    dangerouslySetInnerHTML={formatMessage(m.content)}
                  />
                </div>
              ))}
              
              {loading && (
                <div className="flex gap-2">
                  <div className="w-8 h-8 rounded-xl bg-moss text-white flex items-center justify-center shrink-0">
                    <Loader2 className="animate-spin" size={14} />
                  </div>
                  <div className="bg-moss/10 px-4 py-3 rounded-2xl rounded-tl-none flex items-center gap-2">
                    <div className="flex gap-1">
                        <span className="w-1 h-1 bg-moss rounded-full animate-bounce [animation-delay:-0.3s]" />
                        <span className="w-1 h-1 bg-moss rounded-full animate-bounce [animation-delay:-0.15s]" />
                        <span className="w-1 h-1 bg-moss rounded-full animate-bounce" />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Footer Input */}
            <div className="p-4 bg-bg-secondary/50 border-t border-border-light shrink-0">
              {contextOn && (
                <p
                  className="text-[9px] font-mono text-text-muted mb-1.5"
                  title="Plant names, health scores and care schedules are shared with the AI to personalize advice. Turn this off in Settings → Assistant Garden Context."
                >
                  🌿 Personalized with your garden · off in Settings
                </p>
              )}
              {briefNote && (
                <p className="text-[9px] font-mono text-text-muted mb-1.5">{briefNote}</p>
              )}
              <div className="mb-2 flex gap-2 items-start">
                <div className="flex-1 min-w-0">
                  <GardenActionChips variant="glass" />
                </div>
                {messages.length > 1 && (
                  <button
                    type="button"
                    onClick={saveLastReply}
                    className="px-3 py-1 min-h-[32px] shrink-0 bg-bg-primary border border-border-medium rounded-full text-[10px] font-bold uppercase tracking-wider text-text-muted hover:text-moss hover:border-moss transition-all"
                  >
                    📝 Save last reply
                  </button>
                )}
              </div>
              {messages.length < 3 && (
                <div className="mb-3 flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
                  {["Monstera Care", "Repotting", "Pest Control"].map((suggestion, i) => (
                    <button 
                      key={i}
                      type="button"
                      onClick={() => handleSuggestionClick(suggestion)}
                      className="px-3 py-1 shrink-0 bg-bg-primary border border-border-medium rounded-full text-[10px] font-bold uppercase tracking-wider text-text-muted hover:text-moss hover:border-moss transition-all"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              )}
              <form onSubmit={handleSubmit} className="relative flex items-center gap-2">
                <input 
                  type="text" 
                  aria-label="Ask the gardener"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask the gardener..."
                  className="flex-grow pl-4 pr-10 py-3 bg-bg-glass border border-border-medium rounded-xl text-xs text-text-bark placeholder:text-text-muted focus:outline-none focus:border-moss focus:ring-2 focus:ring-moss/20 transition-all"
                />
                <button 
                  type="button"
                  onClick={handleMicClick}
                  aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
                  className={`absolute right-[3.25rem] w-8 h-8 flex items-center justify-center rounded-lg transition-colors ${
                    isListening ? 'text-rose-500 bg-rose-500/10 animate-pulse' : 'text-text-muted hover:text-moss'
                  }`}
                >
                  <Mic size={14} />
                </button>
                <button 
                  type="submit"
                  disabled={loading || !input.trim()}
                  aria-label="Send message"
                  className="w-10 h-10 shrink-0 bg-moss text-white rounded-xl flex items-center justify-center hover:bg-moss-dark transition-all disabled:opacity-30 active:scale-95"
                >
                  <Send size={14} />
                </button>
              </form>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <motion.button
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        onClick={() => setIsOpen(!isOpen)}
        aria-label={isOpen ? 'Close Gardener AI chat' : 'Open Gardener AI chat'}
        title={isOpen ? 'Close Gardener AI' : 'Ask Gardener AI'}
        className="w-14 h-14 bg-moss text-white rounded-full shadow-2xl flex items-center justify-center relative border-2 border-white/20"
      >
        <AnimatePresence mode="wait">
          {isOpen ? (
            <motion.div key="close" initial={{ rotate: -90, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: 90, opacity: 0 }}>
              <X size={24} />
            </motion.div>
          ) : (
            <motion.div key="chat" initial={{ rotate: 90, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: -90, opacity: 0 }}>
              <MessageCircle size={24} />
            </motion.div>
          )}
        </AnimatePresence>
      </motion.button>
    </div>
  );
}
