export const Permissions = {
  CREATE_INSTANT_INVITE: 1n << 0n,
  KICK_MEMBERS: 1n << 1n,
  BAN_MEMBERS: 1n << 2n,
  ADMINISTRATOR: 1n << 3n,
  MANAGE_CHANNELS: 1n << 4n,
  MANAGE_GUILD: 1n << 5n,
  ADD_REACTIONS: 1n << 6n,
  VIEW_AUDIT_LOG: 1n << 7n,
  VIEW_CHANNEL: 1n << 10n,
  SEND_MESSAGES: 1n << 11n,
  MANAGE_MESSAGES: 1n << 13n,
  EMBED_LINKS: 1n << 14n,
  ATTACH_FILES: 1n << 15n,
  READ_MESSAGE_HISTORY: 1n << 16n,
  MENTION_EVERYONE: 1n << 17n,
  CONNECT: 1n << 20n,
  SPEAK: 1n << 21n,
  MUTE_MEMBERS: 1n << 22n,
  DEAFEN_MEMBERS: 1n << 23n,
  MOVE_MEMBERS: 1n << 24n,
  CHANGE_NICKNAME: 1n << 26n,
  MANAGE_NICKNAMES: 1n << 27n,
  MANAGE_ROLES: 1n << 28n,
  MANAGE_WEBHOOKS: 1n << 29n,
  VIDEO: 1n << 30n,
  MANAGE_THREADS: 1n << 34n,
  CREATE_PUBLIC_THREADS: 1n << 35n,
  SEND_MESSAGES_IN_THREADS: 1n << 38n,
} as const;

export const PermissionLabels: { key: keyof typeof Permissions; label: string; description: string }[] = [
  { key: 'ADMINISTRATOR', label: 'Administrator', description: 'Grants all permissions and bypasses channel overrides.' },
  { key: 'MANAGE_GUILD', label: 'Manage Server', description: 'Edit server name, description, icon, and invites.' },
  { key: 'MANAGE_ROLES', label: 'Manage Roles', description: 'Create, edit, delete, and assign roles.' },
  { key: 'MANAGE_CHANNELS', label: 'Manage Channels', description: 'Create, edit, and delete channels and categories.' },
  { key: 'KICK_MEMBERS', label: 'Kick Members', description: 'Remove members from the server.' },
  { key: 'BAN_MEMBERS', label: 'Ban Members', description: 'Permanently ban members from the server.' },
  { key: 'VIEW_AUDIT_LOG', label: 'View Audit Log', description: 'Inspect server moderation and configuration changes.' },
  { key: 'MANAGE_WEBHOOKS', label: 'Manage Webhooks', description: 'Create and delete channel webhooks.' },
  { key: 'CREATE_INSTANT_INVITE', label: 'Create Invite', description: 'Generate invite links to this server.' },
  { key: 'VIEW_CHANNEL', label: 'View Channels', description: 'See text and voice channels.' },
  { key: 'SEND_MESSAGES', label: 'Send Messages', description: 'Send messages in text channels.' },
  { key: 'MANAGE_MESSAGES', label: 'Manage Messages', description: 'Delete or pin messages from other members.' },
  { key: 'ADD_REACTIONS', label: 'Add Reactions', description: 'React to messages with emoji.' },
  { key: 'ATTACH_FILES', label: 'Attach Files', description: 'Upload images and files in chat.' },
  { key: 'CREATE_PUBLIC_THREADS', label: 'Create Public Threads', description: 'Start discussion threads from messages.' },
  { key: 'CONNECT', label: 'Connect (Voice)', description: 'Join voice and video channels.' },
  { key: 'SPEAK', label: 'Speak (Voice)', description: 'Transmit audio in voice channels.' },
  { key: 'VIDEO', label: 'Video & Screen Share', description: 'Stream camera and screen in voice channels.' },
];

export function hasPerm(bitsStr: string, flag: bigint): boolean {
  try {
    const bits = BigInt(bitsStr || '0');
    if ((bits & Permissions.ADMINISTRATOR) === Permissions.ADMINISTRATOR) return true;
    return (bits & flag) === flag;
  } catch {
    return false;
  }
}

export function togglePerm(bitsStr: string, flag: bigint): string {
  const bits = BigInt(bitsStr || '0');
  return (bits ^ flag).toString();
}

export function intToHexColor(color: number): string {
  if (!color) return '#99aab5';
  return '#' + color.toString(16).padStart(6, '0');
}

export function hexToIntColor(hex: string): number {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return Number.isNaN(n) ? 0 : n;
}
