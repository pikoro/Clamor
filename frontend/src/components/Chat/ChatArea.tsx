import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, AtSign, CheckCheck, Hash, Megaphone, Menu, Pin, Search, Users } from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { isSnowflakeNewer, useChatStore } from '../../stores/chatStore';
import { useUIStore } from '../../stores/uiStore';
import { ChannelType, type Channel } from '../../types';
import { MessageInput } from './MessageInput';
import { MessageItem } from './MessageItem';

export function ChatArea({ channel }: { channel: Channel }) {
  const { user } = useAuthStore();
  const {
    messagesByChannel,
    hasMoreByChannel,
    hasMoreAfterByChannel,
    unreadAnchorByChannel,
    channelLoadSeq,
    typingByChannel,
    loadOlderMessages,
    loadNewerMessages,
    jumpToLatest,
    ackChannelUpTo,
  } = useChatStore();
  const { rightDrawer, toggleRightDrawer, setMobileNavOpen } = useUIStore();

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const unreadDividerRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const loadingNewerRef = useRef(false);
  const lastHandledLoadSeqRef = useRef<string>('');
  const [loadingNewer, setLoadingNewer] = useState(false);

  const messages = messagesByChannel[channel.id] || [];
  const hasMore = hasMoreByChannel[channel.id] || false;
  const hasMoreAfter = hasMoreAfterByChannel[channel.id] || false;
  const unreadAnchorId = unreadAnchorByChannel[channel.id] || null;
  const loadSeq = channelLoadSeq[channel.id] || 0;
  const typingUsers = typingByChannel[channel.id] || [];

  const firstUnreadIndex = unreadAnchorId
    ? messages.findIndex((m) => isSnowflakeNewer(m.id, unreadAnchorId))
    : -1;
  const hasUnreadBanner = firstUnreadIndex !== -1;
  const unreadCountInView = hasUnreadBanner ? messages.length - firstUnreadIndex : 0;

  // Initial scroll positioning when a channel finishes loading (or after Jump to Latest)
  useEffect(() => {
    const key = `${channel.id}:${loadSeq}`;
    if (loadSeq === 0 || lastHandledLoadSeqRef.current === key) return;
    lastHandledLoadSeqRef.current = key;

    requestAnimationFrame(() => {
      const container = scrollContainerRef.current;
      if (!container) return;

      if (firstUnreadIndex !== -1 && unreadDividerRef.current) {
        // Position the "Unread Messages" divider near the top so the last viewed message
        // is visible just above it and the user can scroll down through unread entries.
        const dividerTop = unreadDividerRef.current.offsetTop;
        container.scrollTop = Math.max(0, dividerTop - 120);
        isNearBottomRef.current =
          container.scrollHeight - container.scrollTop - container.clientHeight < 80;
      } else {
        container.scrollTop = container.scrollHeight;
        isNearBottomRef.current = true;
      }
    });
  }, [channel.id, loadSeq, firstUnreadIndex]);

  // Auto-scroll only when a new message arrives while the user is already near the bottom
  useEffect(() => {
    if (hasMoreAfter) return;
    if (isNearBottomRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, hasMoreAfter]);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 80;
    isNearBottomRef.current = nearBottom;

    if (nearBottom && hasMoreAfter && !loadingNewerRef.current) {
      loadingNewerRef.current = true;
      setLoadingNewer(true);
      void loadNewerMessages(channel.id).finally(() => {
        loadingNewerRef.current = false;
        setLoadingNewer(false);
      });
    } else if (nearBottom && !hasMoreAfter && messages.length > 0) {
      // Persist read state once the user has scrolled to the latest message
      ackChannelUpTo(channel.id, messages[messages.length - 1].id, false);
    }
  }, [channel.id, hasMoreAfter, loadNewerMessages, ackChannelUpTo, messages]);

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

      {/* Unread Messages Top Bar */}
      {hasUnreadBanner && (
        <div className="shrink-0 bg-[#5865f2] text-white px-4 py-1.5 flex items-center justify-between gap-2 text-xs font-medium shadow-xs">
          <span className="truncate">
            Unread messages{hasMoreAfter ? ` (${unreadCountInView}+ new)` : ` (${unreadCountInView} new)`}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => void jumpToLatest(channel.id)}
              className="px-2 py-0.5 rounded bg-white/15 hover:bg-white/25 flex items-center gap-1 cursor-pointer transition-colors"
            >
              <ArrowDown className="w-3.5 h-3.5" /> Jump to Latest
            </button>
            <button
              onClick={() => {
                const last = messages[messages.length - 1];
                if (hasMoreAfter) {
                  void jumpToLatest(channel.id);
                } else if (last) {
                  ackChannelUpTo(channel.id, last.id, true);
                }
              }}
              className="px-2 py-0.5 rounded bg-white/15 hover:bg-white/25 flex items-center gap-1 cursor-pointer transition-colors"
            >
              <CheckCheck className="w-3.5 h-3.5" /> Mark as Read
            </button>
          </div>
        </div>
      )}

      {/* Messages List */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto overflow-x-hidden py-4 relative"
      >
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
            const isFirstUnread = idx === firstUnreadIndex;
            const prev = idx > 0 ? messages[idx - 1] : null;
            const sameAuthor =
              !isFirstUnread &&
              prev &&
              prev.author_id &&
              prev.author_id === msg.author_id &&
              !msg.reply_to_id &&
              new Date(msg.created_at).getTime() - new Date(prev.created_at).getTime() < 5 * 60 * 1000;
            return (
              <div key={msg.id}>
                {isFirstUnread && (
                  <div
                    ref={unreadDividerRef}
                    className="flex items-center gap-2 px-4 my-3 select-none"
                  >
                    <div className="flex-1 h-px bg-[#f23f43]" />
                    <span className="px-2 py-0.5 rounded-full bg-[#f23f43] text-white text-[10px] font-bold uppercase tracking-wider">
                      Unread Messages
                    </span>
                    <div className="flex-1 h-px bg-[#f23f43]" />
                  </div>
                )}
                <MessageItem message={msg} compact={Boolean(sameAuthor)} />
              </div>
            );
          })}
        </div>

        {hasMoreAfter && (
          <div className="flex items-center justify-center gap-2 pt-4 pb-2">
            <button
              onClick={() => void loadNewerMessages(channel.id)}
              disabled={loadingNewer}
              className="px-4 py-1.5 rounded-full bg-[#2b2d31] hover:bg-[#35373c] text-xs font-medium text-[#dbdee1] cursor-pointer disabled:opacity-50"
            >
              {loadingNewer ? 'Loading newer messages...' : 'Load newer messages'}
            </button>
            <button
              onClick={() => void jumpToLatest(channel.id)}
              className="px-4 py-1.5 rounded-full bg-[#5865f2] hover:bg-[#4752c4] text-xs font-semibold text-white flex items-center gap-1 cursor-pointer"
            >
              <ArrowDown className="w-3.5 h-3.5" /> Jump to Latest
            </button>
          </div>
        )}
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
