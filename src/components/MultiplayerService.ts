import { createClient, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';

export type GuestStatus = 'available' | 'busy';

export interface OnlineGuest {
  id: string;
  name: string;
  status: GuestStatus;
  joinedAt: number;
}

export interface DuelChallenge {
  id: string;
  challenger: OnlineGuest;
  targetId: string;
}

export interface ChallengeResponse {
  challengeId: string;
  targetId: string;
  challengerId: string;
  accepted: boolean;
  guest: OnlineGuest;
}

export type MatchEventType =
  | 'peer_ready'
  | 'character_selected'
  | 'cast_spell'
  | 'cast_result'
  | 'state_snapshot'
  | 'leave_match';

export interface MatchEvent {
  type: MatchEventType;
  senderId: string;
  data?: unknown;
}

export interface MultiplayerHandlers {
  onPlayersChanged?: (players: OnlineGuest[]) => void;
  onChallenge?: (challenge: DuelChallenge) => void;
  onChallengeResponse?: (response: ChallengeResponse) => void;
  onMatchEvent?: (event: MatchEvent) => void;
  onOpponentLeft?: () => void;
  onError?: (message: string) => void;
}

const LOBBY_CHANNEL = 'spell-duel:lobby:v1';
const GUEST_KEY = 'spell_duel_guest';

function randomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function createGuestName(id: string): string {
  const first = ['Arcane', 'Cinder', 'Frost', 'Moon', 'Rune', 'Shadow', 'Storm', 'Wisp'];
  const second = ['Badger', 'Crow', 'Fox', 'Moth', 'Owl', 'Toad', 'Wolf', 'Wyrm'];
  let hash = 0;
  for (const character of id) hash = ((hash << 5) - hash + character.charCodeAt(0)) | 0;
  const value = Math.abs(hash);
  return `${first[value % first.length]}${second[Math.floor(value / first.length) % second.length]}`;
}

export function createTemporaryGuest(): OnlineGuest {
  try {
    const saved = sessionStorage.getItem(GUEST_KEY);
    if (saved) return JSON.parse(saved) as OnlineGuest;
  } catch {
    // A blocked session store should not block online play.
  }

  const id = randomId();
  const guest: OnlineGuest = {
    id,
    name: createGuestName(id),
    status: 'available',
    joinedAt: Date.now()
  };

  try {
    sessionStorage.setItem(GUEST_KEY, JSON.stringify(guest));
  } catch {
    // The in-memory identity remains valid for this page.
  }
  return guest;
}

export class MultiplayerService {
  private readonly client: SupabaseClient;
  private readonly handlers: MultiplayerHandlers;
  private lobbyChannel: RealtimeChannel | null = null;
  private matchChannel: RealtimeChannel | null = null;
  private matchOpponentId: string | null = null;
  private opponentLeaveTimer: number | null = null;
  private status: GuestStatus = 'available';
  public readonly guest: OnlineGuest;

  constructor(url: string, publishableKey: string, handlers: MultiplayerHandlers = {}) {
    this.client = createClient(url, publishableKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false
      },
      realtime: { params: { eventsPerSecond: 12 } }
    });
    this.handlers = handlers;
    this.guest = createTemporaryGuest();
  }

  public async connectLobby(): Promise<void> {
    if (this.lobbyChannel) return;

    const channel = this.client.channel(LOBBY_CHANNEL, {
      config: {
        broadcast: { self: false },
        presence: { key: this.guest.id }
      }
    });

    channel
      .on('presence', { event: 'sync' }, () => this.emitPlayers(channel))
      .on('broadcast', { event: 'challenge' }, ({ payload }) => {
        const challenge = payload as DuelChallenge;
        if (challenge.targetId === this.guest.id) this.handlers.onChallenge?.(challenge);
      })
      .on('broadcast', { event: 'challenge_response' }, ({ payload }) => {
        const response = payload as ChallengeResponse;
        if (response.challengerId === this.guest.id) {
          this.handlers.onChallengeResponse?.(response);
        }
      });

    this.lobbyChannel = channel;
    await new Promise<void>((resolve, reject) => {
      channel.subscribe(async status => {
        if (status === 'SUBSCRIBED') {
          await this.trackLobby();
          resolve();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          reject(new Error('Could not connect to the online lobby.'));
        }
      });
    });
  }

  public async setStatus(status: GuestStatus): Promise<void> {
    this.status = status;
    await this.trackLobby();
  }

  public async sendChallenge(target: OnlineGuest): Promise<DuelChallenge> {
    const challenge: DuelChallenge = {
      id: randomId(),
      challenger: { ...this.guest, status: this.status },
      targetId: target.id
    };
    await this.sendLobby('challenge', challenge);
    return challenge;
  }

  public async respondToChallenge(
    challenge: DuelChallenge,
    accepted: boolean
  ): Promise<void> {
    const response: ChallengeResponse = {
      challengeId: challenge.id,
      targetId: this.guest.id,
      challengerId: challenge.challenger.id,
      accepted,
      guest: { ...this.guest, status: accepted ? 'busy' : this.status }
    };
    await this.sendLobby('challenge_response', response);
  }

  public async joinMatch(matchId: string, opponentId: string): Promise<void> {
    await this.leaveMatch(false);
    this.matchOpponentId = opponentId;
    const channel = this.client.channel(`spell-duel:match:${matchId}`, {
      config: {
        broadcast: { self: false },
        presence: { key: this.guest.id }
      }
    });

    channel
      .on('broadcast', { event: 'match_event' }, ({ payload }) => {
        const event = payload as MatchEvent;
        if (event.senderId !== this.guest.id) this.handlers.onMatchEvent?.(event);
      })
      .on('presence', { event: 'join' }, ({ key }) => {
        if (key === this.matchOpponentId && this.opponentLeaveTimer !== null) {
          window.clearTimeout(this.opponentLeaveTimer);
          this.opponentLeaveTimer = null;
        }
      })
      .on('presence', { event: 'leave' }, ({ key }) => {
        if (key !== this.matchOpponentId) return;
        if (this.opponentLeaveTimer !== null) window.clearTimeout(this.opponentLeaveTimer);
        this.opponentLeaveTimer = window.setTimeout(() => {
          this.opponentLeaveTimer = null;
          this.handlers.onOpponentLeft?.();
        }, 2500);
      });

    this.matchChannel = channel;
    await new Promise<void>((resolve, reject) => {
      channel.subscribe(async status => {
        if (status === 'SUBSCRIBED') {
          await channel.track({ id: this.guest.id, name: this.guest.name });
          resolve();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          reject(new Error('Could not connect to the duel room.'));
        }
      });
    });
  }

  public async sendMatchEvent(type: MatchEventType, data?: unknown): Promise<void> {
    if (!this.matchChannel) throw new Error('The duel room is not connected.');
    const result = await this.matchChannel.send({
      type: 'broadcast',
      event: 'match_event',
      payload: { type, senderId: this.guest.id, data } satisfies MatchEvent
    });
    if (result !== 'ok') throw new Error('The duel message did not send.');
  }

  public async leaveMatch(notify: boolean = true): Promise<void> {
    if (this.opponentLeaveTimer !== null) {
      window.clearTimeout(this.opponentLeaveTimer);
      this.opponentLeaveTimer = null;
    }
    if (!this.matchChannel) return;
    if (notify) {
      await this.sendMatchEvent('leave_match').catch(() => undefined);
    }
    await this.matchChannel.untrack().catch(() => undefined);
    await this.client.removeChannel(this.matchChannel);
    this.matchChannel = null;
    this.matchOpponentId = null;
  }

  public async disconnect(): Promise<void> {
    await this.leaveMatch();
    if (this.lobbyChannel) {
      await this.lobbyChannel.untrack().catch(() => undefined);
      await this.client.removeChannel(this.lobbyChannel);
      this.lobbyChannel = null;
    }
  }

  private async trackLobby(): Promise<void> {
    if (!this.lobbyChannel) return;
    await this.lobbyChannel.track({
      ...this.guest,
      status: this.status
    });
  }

  private emitPlayers(channel: RealtimeChannel): void {
    const players = Object.values(channel.presenceState<OnlineGuest>())
      .flat()
      .filter(player => player.id !== this.guest.id)
      .sort((a, b) => a.joinedAt - b.joinedAt);
    this.handlers.onPlayersChanged?.(players);
  }

  private async sendLobby(event: string, payload: unknown): Promise<void> {
    if (!this.lobbyChannel) throw new Error('The online lobby is not connected.');
    const result = await this.lobbyChannel.send({ type: 'broadcast', event, payload });
    if (result !== 'ok') throw new Error('The lobby message did not send.');
  }
}
