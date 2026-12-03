import { beforeEach, describe, expect, it, vi } from 'vitest';

const callbacks = new Map<string, (payload: any) => void>();
let presence: Record<string, any[]> = {};

const channel = {
  on: vi.fn((type: string, filter: { event: string }, callback: (payload: any) => void) => {
    callbacks.set(`${type}:${filter.event}`, callback);
    return channel;
  }),
  subscribe: vi.fn((callback: (status: string) => void) => {
    void callback('SUBSCRIBED');
    return channel;
  }),
  track: vi.fn(async () => 'ok'),
  untrack: vi.fn(async () => 'ok'),
  send: vi.fn(async () => 'ok'),
  presenceState: vi.fn(() => presence)
};

const client = {
  channel: vi.fn(() => channel),
  removeChannel: vi.fn(async () => 'ok')
};

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => client)
}));

import { MultiplayerService, OnlineGuest } from './MultiplayerService';

describe('MultiplayerService', () => {
  beforeEach(() => {
    callbacks.clear();
    presence = {};
    sessionStorage.clear();
    vi.clearAllMocks();
  });

  it('tracks a temporary guest and reports online players', async () => {
    const updates: OnlineGuest[][] = [];
    const service = new MultiplayerService('https://example.supabase.co', 'public-key', {
      onPlayersChanged: players => updates.push(players)
    });

    await service.connectLobby();
    const rival: OnlineGuest = {
      id: 'rival', name: 'MoonOwl', status: 'available', joinedAt: 2
    };
    presence = {
      [service.guest.id]: [service.guest],
      rival: [rival]
    };
    callbacks.get('presence:sync')?.({});

    expect(channel.track).toHaveBeenCalledWith(expect.objectContaining({ id: service.guest.id }));
    expect(updates[updates.length - 1]).toEqual([rival]);
  });

  it('broadcasts a targeted challenge without accounts', async () => {
    const service = new MultiplayerService('https://example.supabase.co', 'public-key');
    await service.connectLobby();
    const rival: OnlineGuest = {
      id: 'rival', name: 'MoonOwl', status: 'available', joinedAt: 2
    };

    const challenge = await service.sendChallenge(rival);

    expect(challenge.targetId).toBe('rival');
    expect(channel.send).toHaveBeenCalledWith(expect.objectContaining({
      type: 'broadcast',
      event: 'challenge'
    }));
  });

  it('passes duel-room events from the other player', async () => {
    const events: string[] = [];
    const service = new MultiplayerService('https://example.supabase.co', 'public-key', {
      onMatchEvent: event => events.push(event.type)
    });
    await service.connectLobby();
    await service.joinMatch('match-one', 'rival');

    callbacks.get('broadcast:match_event')?.({
      payload: { type: 'cast_spell', senderId: 'rival', data: { spell: 'fireball' } }
    });

    expect(events).toEqual(['cast_spell']);
  });
});
