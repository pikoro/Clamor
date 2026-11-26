import { avatarColor, getInitials } from '../../lib/format';
import { resolveMediaUrl } from '../../lib/server';
import type { UserStatus } from '../../types';

interface AvatarProps {
  name: string;
  url?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  status?: UserStatus;
  showStatus?: boolean;
  className?: string;
}

const sizeMap = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-14 h-14 text-lg',
  xl: 'w-20 h-20 text-2xl',
};

const statusColorMap: Record<UserStatus, string> = {
  online: 'bg-[#23a55a]',
  idle: 'bg-[#f0b232]',
  dnd: 'bg-[#f23f43]',
  offline: 'bg-[#80848e]',
};

export function Avatar({ name, url, size = 'md', status, showStatus = false, className = '' }: AvatarProps) {
  const resolvedUrl = resolveMediaUrl(url);
  return (
    <div className={`relative inline-flex shrink-0 ${className}`}>
      {resolvedUrl ? (
        <img
          src={resolvedUrl}
          alt={name}
          className={`${sizeMap[size]} rounded-full object-cover bg-[#1e1f22]`}
        />
      ) : (
        <div
          style={{ backgroundColor: avatarColor(name || '?') }}
          className={`${sizeMap[size]} rounded-full flex items-center justify-center font-semibold text-white select-none`}
        >
          {getInitials(name || '?')}
        </div>
      )}
      {showStatus && status && (
        <span
          className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-[3px] border-[#2b2d31] ${statusColorMap[status]}`}
        />
      )}
    </div>
  );
}
