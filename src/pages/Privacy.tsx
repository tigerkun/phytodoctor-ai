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
        <p className="text-xs uppercase tracking-widest text-text-stone mb-8">Last updated: December 2026 · PhytoDoctor AI</p>

        <div className="space-y-6 text-sm leading-relaxed text-text-stone font-sans">
          <section>
            <h2 className="font-serif text-xl font-bold text-text-bark mb-2">What we store, and where</h2>
            <p className="mb-3">
              PhytoDoctor AI stores data across three distinct layers depending on whether you use Guest/Local mode
              or sign in with a Sanctuary account:
            </p>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <strong>On your device (local storage &amp; IndexedDB):</strong> Plant records, offline check-in
                photos (<code className="text-xs">local://photos/...</code>), collector cards, streaks, reminders,
                and preferences remain in your browser. Routine check-in health-drift comparisons run locally on
                your device canvas without uploading images.
              </li>
              <li>
                <strong>Supabase Postgres database (signed-in cloud accounts):</strong> When Supabase is configured and
                you sign in under{' '}
                <a href="https://supabase.com/privacy" target="_blank" rel="noreferrer" className="-my-3 inline-flex items-center min-h-[44px] py-3 text-moss underline">Supabase&apos;s privacy policy</a>
                , your account email, synced plant records, Seed/Pro wallet profile and transaction ledger,
                structured <code className="text-xs">scan_reports</code> diagnosis JSON, and optional Web Push
                subscriptions are stored in Supabase Postgres.
              </li>
              <li>
                <strong>Private cloud photo storage (<code className="text-xs">plant-photos</code>):</strong> Signed-in
                uploads of plant and check-in photographs are stored in user-scoped paths inside the
                <code className="text-xs"> plant-photos</code> Supabase Storage bucket and accessed via short-lived
                signed URLs rather than unrestricted public links. Guest and local-only sessions cannot upload to cloud storage.
              </li>
            </ul>
          </section>

          <section>
            <h2 className="font-serif text-xl font-bold text-text-bark mb-2">AI scans &amp; scan report retention</h2>
            <p className="mb-2">
              When you run an AI diagnosis via <code className="text-xs">/api/identify</code>, the compressed photograph
              is sent transiently through our server to Google Gemini (and to Imagga when configured) to generate your
              diagnosis. Uploaded scan image bytes are not written to our Postgres database or application logs.
            </p>
            <p>
              However, for signed-in accounts when Supabase is configured, structured diagnosis summary records
              (<code className="text-xs">scan_reports</code> JSON) are persisted in Postgres so your scan history syncs
              across sessions. Opportunistic cleanup trims older <code className="text-xs">scan_reports</code> rows
              beyond roughly 90 days during scan activity, which is best-effort maintenance rather than a guaranteed
              scheduled deletion deadline. On Botanical Lab and Clinic scans, saved city or coordinates are sent to
              tailor climate advice; the Landing guest scan sends no location data.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl font-bold text-text-bark mb-2">Abuse prevention, lookups &amp; third parties</h2>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong>IP rate limiting &amp; persisted digests:</strong> Requests pass transient IP checks for
                rate limiting. For guest AI scans (<code className="text-xs">/api/identify</code>), a hashed IP digest
                (<code className="text-xs">guest_ip_hash</code>) and daily scan count are persisted in our guest quota
                table (<code className="text-xs">guest_scan_quotas</code>) to enforce the daily guest limit across server instances.
              </li>
              <li>
                <strong>Server logs:</strong> Structured server logs redact authorization tokens and personal fields
                and omit image payloads; our hosting provider still maintains standard operational HTTP access logs.
              </li>
              <li>
                <strong>Location, weather &amp; search lookups:</strong> Typed city lookups go from your browser to{' '}
                <strong>OpenStreetMap Nominatim</strong>, weather forecasts go to <strong>Open-Meteo</strong>, and
                Field Library, Clinic, or Market nursery lookups go through our server to <strong>SerpApi</strong>.
              </li>
              <li>
                <strong>Payments:</strong> Optional Pro upgrades are processed by <strong>Razorpay</strong>; card or
                UPI details are never seen or stored by our server.
              </li>
              <li>
                <strong>Third-party retention limits:</strong> Data sent to Google Gemini, Imagga, Supabase,
                OpenStreetMap Nominatim, Open-Meteo, SerpApi, and Razorpay is subject to each provider&apos;s own
                retention rules and privacy policy outside PhytoDoctor AI&apos;s direct control.
              </li>
            </ul>
          </section>

          <section>
            <h2 className="font-serif text-xl font-bold text-text-bark mb-2">The Garden Market</h2>
            <p>
              Market purchases happen on Amazon. We are a participant in the Amazon Associates programme and earn a
              commission from qualifying purchases made through stall links. Seed discounts are in-app records only —
              seeds are not cash and never leave the app. We receive no payment data; Amazon&apos;s own privacy policy
              governs checkout.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl font-bold text-text-bark mb-2">Sign out, local clearing &amp; account deletion</h2>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong>Sign out (Settings):</strong> Ends your session on this browser and clears active auth tokens,
                while preserving local device data and keeping your synced cloud records in Supabase.
              </li>
              <li>
                <strong>Start Fresh / clear browser data (Settings):</strong> Clears your garden data stored on this
                device (IndexedDB and localStorage). Cloud-synced plants remain in Supabase and re-sync if you sign back in.
              </li>
              <li>
                <strong>Delete plants or request manual account deletion:</strong> Deleting an individual plant removes
                its local and synced Postgres rows and attempts removal of unshared private photos from{' '}
                <code className="text-xs">plant-photos</code> (retrying failed storage deletions automatically).
                Full cloud account deletion is not currently a self-service button in the app; to request manual
                removal of your Supabase account and cloud records, email{' '}
                <span className="text-text-bark font-bold">privacy@phytodoctor.app</span>.
              </li>
            </ul>
          </section>
        </div>
      </div>
    </PageWrapper>
  );
}
