import React from 'react';
import { Link } from 'react-router-dom';

export const LegalPage: React.FC<{ kind: 'privacy' | 'terms' }> = ({ kind }) => {
  const isPrivacy = kind === 'privacy';
  return (
    <div className="min-h-screen bg-[#FAFAFA] dark:bg-[#09090B] text-zinc-900 dark:text-zinc-100">
      <main className="max-w-3xl mx-auto px-6 py-12 space-y-6">
        <header className="flex items-center justify-between pb-5 border-b border-zinc-200 dark:border-zinc-800">
          <Link to="/" className="font-bold text-base tracking-tight">QuestO (HeyQuesto)</Link>
          <nav className="flex items-center gap-4 text-sm text-indigo-600 dark:text-indigo-400">
            <Link to="/">Home</Link>
            <Link to={isPrivacy ? '/terms' : '/privacy'}>
              {isPrivacy ? 'Terms of Service' : 'Privacy Policy'}
            </Link>
          </nav>
        </header>

        {isPrivacy ? (
          <article className="space-y-4 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
            <h1 className="text-2xl font-bold text-zinc-950 dark:text-white">Privacy Policy</h1>
            <p className="text-xs text-zinc-500">Last updated: December 6, 2026 · https://www.questo.sbs</p>
            <p>
              QuestO (&ldquo;HeyQuesto&rdquo;) operates the engineering team operations platform at https://www.questo.sbs.
              We collect only your workspace profile (name, email, role) and operational records (tasks, standups, leaves, meetings, and mail drafts) needed to run your workspace.
            </p>
            <h2 className="text-base font-semibold text-zinc-950 dark:text-white pt-2">Google User Data &amp; Limited Use</h2>
            <p>
              QuestO&apos;s use and transfer of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements.
              When you connect Google Sheets (<code>drive.file</code>), QuestO creates and updates only the QuestO operational spreadsheet in your Google Drive and never accesses unrelated Drive files, sells user data, or uses Google data for advertising or generalized AI model training.
            </p>
            <h2 className="text-base font-semibold text-zinc-950 dark:text-white pt-2">Revocation &amp; Deletion</h2>
            <p>
              You can disconnect integrations anytime in Settings or revoke access in your Google Account Permissions. For full deletion requests, contact{' '}
              <a href="mailto:team@questo.sbs" className="text-indigo-600 dark:text-indigo-400 underline">team@questo.sbs</a>.
            </p>
          </article>
        ) : (
          <article className="space-y-4 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
            <h1 className="text-2xl font-bold text-zinc-950 dark:text-white">Terms of Service</h1>
            <p className="text-xs text-zinc-500">Last updated: December 6, 2026 · https://www.questo.sbs</p>
            <p>
              By using QuestO (&ldquo;HeyQuesto&rdquo;) at https://www.questo.sbs, you agree to keep your workspace credentials secure, use QuestO only for authorized team collaboration, and comply with the terms of any connected third-party services (Google Workspace, GitHub, Slack).
            </p>
            <p>
              You retain full ownership of all workspace records, tasks, standups, emails, and spreadsheets created in QuestO. QuestO is provided &ldquo;as is&rdquo; without warranties to the fullest extent permitted by law.
            </p>
            <p>
              Contact: <a href="mailto:team@questo.sbs" className="text-indigo-600 dark:text-indigo-400 underline">team@questo.sbs</a>.
            </p>
          </article>
        )}
      </main>
    </div>
  );
};
