import { useEffect, useRef } from 'react';
import { AtSign, Hash, Megaphone, Menu, Pin, Search, Users } from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { useChatStore } from '../../stores/chatStore';
import { useUIStore } from '../../stores/uiStore';
import { ChannelType, type Channel } from '../../types';
import { MessageInput } from './MessageInput';
import { MessageItem } from './MessageItem';

export function ChatArea({ channel }: { channel: Channel }) {
  const { user } = useAuthStore();
  const { messagesByChannel, hasMoreByChannel, typingByChannel, loadOlderMessages } = useChatStore();
  const { rightDrawer, toggleRightDrawer, setMobileNavOpen } = useUIStore();
  const bottomRef = useRef<HTMLDivElement>(null);

  const messages = messagesByChannel[channel.id] || [];
  const hasMore = hasMoreByChannel[channel.id] || false;
  const typingUsers = typingByChannel[channel.id] || [];

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [channel.id, messages.length]);

  const isDM = channel.type === ChannelType.DM || channel.type === ChannelType.GROUP_DM;
  const dmTitle = isDM
    ? channel.name ||
      (channel.recipients || [])
        .filter((r) => r.id !== user?.id)
        .map((r) => r.display_name || r.username)
        .join(', ') ||
      'Direct Message'
    : channel.name;

  const HeaderIcon = isDM ? AtSign : channel.type === ChannelType.ANNOUNCEMENT ? Megaphone : Hash;

  return (
    <div className="flex-1 flex flex-col bg-[#313338] min-w-0 max-w-full overflow-hidden">
      {/* Top Bar */}
      <header className="h-12 shrink-0 px-3 md:px-4 flex items-center justify-between border-b border-[#1e1f22] shadow-xs gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open navigation"
            className="md:hidden p-1.5 -ml-1 rounded hover:bg-[#3f4147] text-[#b5bac1] hover:text-white shrink-0 cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>
          <HeaderIcon className="w-5 h-5 text-[#80848e] shrink-0" />
          <h2 className="font-bold text-[15px] text-white truncate">{dmTitle}</h2>
          {channel.topic && (
            <>
              <div className="hidden sm:block w-px h-5 bg-[#3f4147] mx-1 shrink-0" />
              <p className="hidden sm:block text-xs text-[#949ba4] truncate">{channel.topic}</p>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => toggleRightDrawer('pins')}
            title="Pinned Messages"
            className={`p-1.5 rounded hover:bg-[#3f4147] transition-colors cursor-pointer ${
              rightDrawer === 'pins' ? 'text-white' : 'text-[#b5bac1]'
            }`}
          >
            <Pin className="w-5 h-5" />
          </button>

          {!isDM && (
            <>
              <button
                onClick={() => toggleRightDrawer('search')}
                title="Search Server Messages"
                className={`p-1.5 rounded hover:bg-[#3f4147] transition-colors cursor-pointer ${
                  rightDrawer === 'search' ? 'text-white' : 'text-[#b5bac1]'
                }`}
              >
                <Search className="w-5 h-5" />
              </button>
              <button
                onClick={() => toggleRightDrawer('members')}
                title="Toggle Member List"
                className={`p-1.5 rounded hover:bg-[#3f4147] transition-colors cursor-pointer ${
                  rightDrawer === 'members' ? 'text-white' : 'text-[#b5bac1]'
                }`}
              >
                <Users className="w-5 h-5" />
              </button>
            </>
          )}
        </div>
      </header>

      {/* Messages List */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden py-4">
        {hasMore ? (
          <div className="flex justify-center pb-4">
            <button
              onClick={() => void loadOlderMessages(channel.id)}
              className="px-4 py-1.5 rounded-full bg-[#2b2d31] hover:bg-[#35373c] text-xs font-medium text-[#b5bac1] cursor-pointer"
            >
              Load older messages
            </button>
          </div>
        ) : (
          <div className="px-4 pb-6 pt-4 border-b border-[#3f4147]/50 mb-2">
            <div className="w-16 h-16 rounded-full bg-[#41434a] flex items-center justify-center mb-3">
              <HeaderIcon className="w-9 h-9 text-white" />
            </div>
            <h3 className="text-2xl font-bold text-white mb-1">
              {isDM ? dmTitle : `Welcome to #${channel.name}!`}
            </h3>
            <p className="text-sm text-[#949ba4]">
              {isDM
                ? `This is the beginning of your direct message history with ${dmTitle}.`
                : `This is the start of the #${channel.name} channel.`}
            </p>
          </div>
        )}

        <div>
          {messages.map((msg, idx) => {
            const prev = idx > 0 ? messages[idx - 1] : null;
            const sameAuthor =
              prev &&
              prev.author_id &&
              prev.author_id === msg.author_id &&
              !msg.reply_to_id &&
              new Date(msg.created_at).getTime() - new Date(prev.created_at).getTime() < 5 * 60 * 1000;
            return <MessageItem key={msg.id} message={msg} compact={Boolean(sameAuthor)} />;
          })}
        </div>
        <div ref={bottomRef} />
      </div>

      {/* Typing Indicator */}
      <div className="h-5 px-5 text-xs text-[#b5bac1] flex items-center">
        {typingUsers.length > 0 && (
          <span>
            <strong className="text-white">{typingUsers.map((t) => t.username).join(', ')}</strong>{' '}
            {typingUsers.length === 1 ? 'is' : 'are'} typing...
          </span>
        )}
      </div>

      <MessageInput
        channelId={channel.id}
        guildId={channel.guild_id}
        placeholder={isDM ? `Message @${dmTitle}` : `Message #${channel.name}`}
      />
    </div>
  );
}
