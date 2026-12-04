import { ShieldCheck } from 'lucide-react';
import PageWrapper from '../components/home/PageWrapper';

export default function Privacy() {
  return (
    <PageWrapper className="min-h-screen px-4 sm:px-6 md:px-10 py-12">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center gap-3 mb-2">
          <ShieldCheck size={28} className="text-moss" />
          <h1 className="font-serif text-4xl font-bold text-text-bark">Privacy Policy</h1>
        </div>
        <p className="text-xs uppercase tracking-widest text-text-stone mb-8">Last updated: September 2026 · PhytoDoctor AI</p>

        <div className="space-y-6 text-sm leading-relaxed text-text-stone font-sans">
          <section>
            <h2 className="font-serif text-xl font-bold text-text-bark mb-2">What we store, and where</h2>
            <p>
              PhytoDoctor AI is local-first. Your plant records, check-in photos, diagnosis history, seeds, streaks,
              and market activity are stored <strong>on your device</strong> (IndexedDB and localStorage in your browser).
              If you sign in with Supabase (when enabled), your account email and authentication are handled by Supabase
              under{' '}
              <a href="https://supabase.com/privacy" target="_blank" rel="noreferrer" className="-my-3 inline-flex items-center min-h-[44px] py-3 text-moss underline">Supabase&apos;s privacy policy</a>
              , and Supabase stores your synced Seed/Pro wallet profile, text-only scan report summaries (never uploaded
              photographs), and optional Web Push notification subscriptions.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl font-bold text-text-bark mb-2">Plant photos and AI analysis</h2>
            <p>
              When you run an AI scan, the compressed photo is sent through our server to the Google Gemini API (and to
              the Imagga image-tagging API when configured on the server) solely to produce your diagnosis. Our
              application does not write uploaded scan photographs to its database or application logs. On Botanical Lab
              and Clinic scans, any city or coordinates you chose to save are included with the request to personalise
              climate advice (the Landing instant scan sends no location data). Routine check-in health-drift comparisons
              run on-device in your browser canvas without uploading images.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl font-bold text-text-bark mb-2">External lookups, logging &amp; retention</h2>
            <ul className="list-disc pl-5 space-y-1">
              <li>Approximate IP address, used transiently by our server for rate limiting and abuse prevention.</li>
              <li>Structured server logs redact sensitive tokens and personal fields (email/name) and do not store uploaded images, though our hosting infrastructure maintains standard operational HTTP logs.</li>
              <li>City lookups sent from your browser to <strong>OpenStreetMap Nominatim</strong> (to convert a typed city name into coordinates), and coordinate weather requests sent to <strong>Open-Meteo</strong> for local forecasts.</li>
              <li>Species, pest, seasonal, and nursery search queries sent via our server to <strong>SerpApi</strong> (Google/YouTube search) when you open Field Library research, Clinic advice, or Market nursery sections.</li>
              <li>Optional paid Pro checkout handled directly by <strong>Razorpay</strong>; card or UPI payment details are never seen or stored by our server.</li>
              <li>Retention and processing inside third-party services (Google Gemini, Imagga, Supabase, OpenStreetMap Nominatim, Open-Meteo, SerpApi, and Razorpay) are governed by each provider&apos;s own privacy policy outside our application&apos;s direct control.</li>
            </ul>
          </section>

          <section>
            <h2 className="font-serif text-xl font-bold text-text-bark mb-2">The Garden Market</h2>
            <p>
              Market purchases happen on Amazon. We are a participant in the Amazon Associates programme and earn a
              commission from qualifying purchases made through stall links. Seed discounts are in-app records only —
              seeds are not cash and never leave the app. We receive no payment data; Amazon's own privacy policy
              governs checkout.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl font-bold text-text-bark mb-2">Your controls</h2>
            <p>
              Because your data lives on your device, you can erase everything at any time by signing out and clearing
              the site's browser data (or uninstalling the installed PWA). Email us at
              <span className="text-text-bark font-bold"> privacy@phytodoctor.app </span>
              for any privacy question.
            </p>
          </section>
        </div>
      </div>
    </PageWrapper>
  );
}
