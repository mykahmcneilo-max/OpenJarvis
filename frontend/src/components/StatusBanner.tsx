export const DEFAULT_STATUS_MESSAGE =
  "You're offline. Check your internet connection, then reload the app to try again.";

interface StatusBannerProps {
  /** Custom status text. Falls back to the default offline message. */
  message?: string;
}

/**
 * High-contrast banner pinned to the top of the window. With no message,
 * it tells the user they're offline and what to do next.
 */
export function StatusBanner({ message }: StatusBannerProps) {
  const text = message && message.trim() ? message : DEFAULT_STATUS_MESSAGE;
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="status-banner"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 1000,
        padding: '8px 16px',
        background: '#b45309',
        color: '#ffffff',
        fontSize: '14px',
        fontWeight: 600,
        textAlign: 'center',
      }}
    >
      {text}
    </div>
  );
}

export default StatusBanner;
