import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import AppRoutes from '../../src/openjarvis/rudy/AppRoutes';

// Mock invoke before importing components that use it
vi.mock('@tauri-apps/api/core', async () => {
  const actual = await vi.importActual('@tauri-apps/api/core');
  return {
    ...actual,
    invoke: vi.fn().mockResolvedValue({ status: 'reachable' }),
  };
});

describe('ConnectionStatusIndicator', () => {
  it('renders online status when backend is reachable', async () => {
    render(<AppRoutes />);

    // Wait for the effect to run
    await new Promise(resolve => setTimeout(resolve, 100));

    expect(screen.getByText('Online')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /online icon/i })).toBeInTheDocument();
  });

  it('renders offline status when backend is unreachable', async () => {
    vi.mocked(vi.importActual('@tauri-apps/api/core').invoke).mockResolvedValue({ status: 'unreachable' });

    render(<AppRoutes />);

    await new Promise(resolve => setTimeout(resolve, 100));

    expect(screen.getByText('Offline')).toBeInTheDocument();
  });
});