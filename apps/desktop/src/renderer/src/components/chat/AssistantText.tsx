import { useT } from '@open-codesign/i18n';
import type { AnchorHTMLAttributes, MouseEvent as ReactMouseEvent } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useCodesignStore } from '../../store';

export type AssistantMarkdownHref =
  | { kind: 'anchor'; href: string }
  | { kind: 'external'; url: string }
  | { kind: 'blocked' };

export function classifyAssistantMarkdownHref(rawHref: string | undefined): AssistantMarkdownHref {
  const href = rawHref?.trim();
  if (!href) return { kind: 'blocked' };

  if (href.startsWith('#')) {
    return { kind: 'anchor', href };
  }

  let parsed: URL;
  try {
    parsed = new URL(href);
  } catch {
    return { kind: 'blocked' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { kind: 'blocked' };
  }
  if (parsed.username || parsed.password || !parsed.hostname) {
    return { kind: 'blocked' };
  }

  return { kind: 'external', url: parsed.href };
}

function AssistantMarkdownLink({
  href,
  children,
  node: _node,
  target: _target,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { node?: unknown }) {
  const t = useT();
  const action = classifyAssistantMarkdownHref(href);

  if (action.kind === 'anchor') {
    return (
      <a {...props} href={action.href}>
        {children}
      </a>
    );
  }

  if (action.kind === 'external') {
    const openExternal = (event: ReactMouseEvent<HTMLAnchorElement>) => {
      event.preventDefault();
      if (!window.codesign?.openExternal) return;
      void window.codesign.openExternal(action.url).catch((err: unknown) => {
        useCodesignStore.getState().pushToast({
          variant: 'error',
          title: t('diagnostics.report.openFailedTitle'),
          description: err instanceof Error ? err.message : t('errors.unknown'),
        });
      });
    };

    const handleAuxClick = (event: ReactMouseEvent<HTMLAnchorElement>) => {
      if (event.button !== 1) return;
      openExternal(event);
    };

    return (
      <a
        {...props}
        href={action.url}
        rel={props.rel ?? 'noopener noreferrer'}
        onClick={openExternal}
        onAuxClick={handleAuxClick}
      >
        {children}
      </a>
    );
  }

  return <span>{children}</span>;
}

const MARKDOWN_COMPONENTS = {
  a: AssistantMarkdownLink,
};

interface AssistantTextProps {
  text: string;
  /** When true, append three animated dots after the text to signal streaming. */
  streaming?: boolean;
}

export function AssistantText({ text, streaming }: AssistantTextProps) {
  const t = useT();
  return (
    <div className="space-y-[var(--space-1_5)]">
      <div className="max-w-[90%] rounded-2xl rounded-bl-md bg-[var(--color-surface)] shadow-[0_1px_3px_rgba(0,0,0,0.06)] border border-[var(--color-border-muted)] px-[var(--space-3)] py-[var(--space-2)] text-[14px] leading-relaxed text-[var(--color-text-primary)] break-words codesign-prose">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
          {text}
        </ReactMarkdown>
      </div>
      {streaming ? (
        <div
          className="flex items-center gap-[5px] pl-[var(--space-2)] h-[16px]"
          aria-label={t('sidebar.chat.streamingLabel')}
        >
          <span className="codesign-stream-dot" />
          <span className="codesign-stream-dot" style={{ animationDelay: '150ms' }} />
          <span className="codesign-stream-dot" style={{ animationDelay: '300ms' }} />
        </div>
      ) : null}
    </div>
  );
}
