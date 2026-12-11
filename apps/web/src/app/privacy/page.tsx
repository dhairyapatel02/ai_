import Link from 'next/link';

import { Wordmark } from '@/components/brand';
import { MarkdownLite } from '@/components/markdown-lite';
import { PRIVACY_NOTICE_MARKDOWN } from '@/content/privacy-notice';
import { APP_VERSION } from '@/lib/app-info';

export const metadata = { title: 'Privacy notice' };

/** Public privacy notice (P15): docs/PRIVACY.md, readable signed in or out. */
export default function PrivacyPage() {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-8 px-4 py-8">
      <header className="flex items-center justify-between gap-4">
        <Wordmark />
        <Link href="/" className="text-base text-muted-foreground underline underline-offset-2">
          Back to DevImpact
        </Link>
      </header>
      <main id="main" className="flex flex-col gap-4 leading-relaxed">
        <MarkdownLite source={PRIVACY_NOTICE_MARKDOWN} />
      </main>
      <footer className="text-caption text-subtle-foreground">DevImpact v{APP_VERSION}</footer>
    </div>
  );
}
