import { useState } from 'react';
import {
  Copy,
  FileText,
  MessageCircle,
  MessageSquare,
  Pencil,
  Pin,
  Reply,
  SmilePlus,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { api } from '../../lib/api';
import { formatFileSize, formatShortTime, formatTimestamp } from '../../lib/format';
import { renderMarkdown } from '../../lib/markdown';
import { resolveMediaUrl } from '../../lib/server';
import { useAuthStore } from '../../stores/authStore';
import { useChatStore } from '../../stores/chatStore';
import { useUIStore, type ContextMenuItem } from '../../stores/uiStore';
import type { Message } from '../../types';
import { Avatar } from '../Common/Avatar';
import { EmojiPicker } from '../Common/EmojiPicker';

interface MessageItemProps {
  message: Message;
  compact?: boolean;
  isThread?: boolean;
}

function safeHttpUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  return null;
}

export function MessageItem({ message, compact = false, isThread = false }: MessageItemProps) {
  const { user } = useAuthStore();
  const { setReplyingTo, openThread, refreshDMs, selectGuild, selectChannel, refreshRelationships } =
    useChatStore();
  const { setRightDrawer, openContextMenu } = useUIStore();

  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState(message.content);
  const [showEmoji, setShowEmoji] = useState(false);

  const isAuthor = Boolean(user && message.author_id === user.id);
  const authorName =
    message.author?.display_name || message.author?.username || message.webhook_name || 'Unknown User';

  const handleMessageContextMenu = (e: React.MouseEvent) => {
    const items: ContextMenuItem[] = [
      {
        id: 'reply',
        label: 'Reply',
        icon: <Reply className="w-4 h-4" />,
        onClick: () => setReplyingTo(message),
      },
    ];

    if (isAuthor) {
      items.push({
        id: 'edit',
        label: 'Edit Message',
        icon: <Pencil className="w-4 h-4" />,
        onClick: () => {
          setEditValue(message.content);
          setEditing(true);
        },
      });
    }

    items.push({
      id: 'pin',
      label: message.pinned ? 'Unpin Message' : 'Pin Message',
      icon: <Pin className="w-4 h-4" />,
      onClick: () =>
        message.pinned
          ? api.unpinMessage(message.channel_id, message.id)
          : api.pinMessage(message.channel_id, message.id),
    });

    if (!isThread && message.guild_id) {
      items.push({
        id: 'thread',
        label: message.thread_id ? 'View Thread' : 'Create Thread',
        icon: <MessageSquare className="w-4 h-4" />,
        onClick: () => void handleStartThread(),
      });
    }

    items.push(
      { id: 'div-1', divider: true },
      {
        id: 'copy-text',
        label: 'Copy Text',
        icon: <Copy className="w-4 h-4" />,
        disabled: !message.content,
        onClick: () => void navigator.clipboard.writeText(message.content),
      },
      {
        id: 'copy-id',
        label: 'Copy Message ID',
        icon: <Copy className="w-4 h-4" />,
        onClick: () => void navigator.clipboard.writeText(message.id),
      }
    );

    if (message.author && !isAuthor && !message.webhook_id) {
      const targetUser = message.author;
      items.push(
        { id: 'div-author', divider: true },
        {
          id: 'dm-author',
          label: `Message @${targetUser.username}`,
          icon: <MessageCircle className="w-4 h-4" />,
          onClick: async () => {
            const dm = await api.createDM([targetUser.id]);
            await refreshDMs();
            await selectGuild(null);
            await selectChannel(dm.id);
          },
        },
        {
          id: 'add-friend',
          label: `Add ${targetUser.username} as Friend`,
          icon: <UserPlus className="w-4 h-4" />,
          onClick: async () => {
            await api.sendFriendRequest(targetUser.username).catch(() => {});
            await refreshRelationships();
          },
        }
      );
    }

    items.push(
      { id: 'div-2', divider: true },
      {
        id: 'delete',
        label: 'Delete Message',
        icon: <Trash2 className="w-4 h-4" />,
        danger: true,
        onClick: () => api.deleteMessage(message.channel_id, message.id).catch(() => {}),
      }
    );

    openContextMenu(e, items, {
      emojis: ['👍', '❤️', '😂', '🔥', '👀', '🎉'],
      onSelect: (emoji) => {
        const existing = message.reactions?.find((r) => r.emoji === emoji);
        void handleToggleReaction(emoji, Boolean(existing?.me));
      },
    });
  };

  const handleSaveEdit = async () => {
    const trimmed = editValue.trim();
    if (!trimmed || trimmed === message.content) {
      setEditing(false);
      return;
    }
    try {
      await api.editMessage(message.channel_id, message.id, trimmed);
    } finally {
      setEditing(false);
    }
  };

  const handleToggleReaction = async (emoji: string, alreadyMe: boolean) => {
    try {
      if (alreadyMe) {
        await api.removeReaction(message.channel_id, message.id, emoji);
      } else {
        await api.addReaction(message.channel_id, message.id, emoji);
      }
    } catch {
      // ignore
    }
  };

  const handleStartThread = async () => {
    const name = message.content.slice(0, 48).trim() || `Thread by ${authorName}`;
    try {
      const thread = await api.createThread(message.channel_id, message.id, name);
      await openThread(thread);
      setRightDrawer('thread');
    } catch {
      // ignore
    }
  };

  return (
    <div
      onContextMenu={handleMessageContextMenu}
      className={`group relative px-4 hover:bg-[#2e3035]/70 transition-colors ${
        compact ? 'py-0.5' : 'pt-3.5 pb-1'
      }`}
    >
      {/* Reply Preview */}
      {message.reply_to && (
        <div className="flex items-center gap-2 ml-8 sm:ml-12 mb-1 text-xs text-[#949ba4] min-w-0 max-w-full overflow-hidden">
          <Reply className="w-3.5 h-3.5 rotate-180 text-[#80848e] shrink-0" />
          <span className="font-semibold text-[#dbdee1] shrink-0">
            @{message.reply_to.author?.display_name || message.reply_to.author?.username || 'User'}
          </span>
          <span className="truncate min-w-0 flex-1 opacity-80">{message.reply_to.content}</span>
        </div>
      )}

      <div className="flex items-start gap-2.5 sm:gap-4 min-w-0">
        {compact ? (
          <div className="w-10 shrink-0 text-[10px] text-[#949ba4] text-right pt-1 opacity-0 group-hover:opacity-100 select-none">
            {formatShortTime(message.created_at)}
          </div>
        ) : (
          <Avatar
            name={authorName}
            url={message.author?.avatar_url}
            size="md"
            className="mt-0.5"
          />
        )}

        <div className="min-w-0 flex-1">
          {!compact && (
            <div className="flex items-baseline gap-2 mb-0.5">
              <span className="font-semibold text-[15px] text-white hover:underline cursor-pointer">
                {authorName}
              </span>
              {message.webhook_id ? (
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#5865f2] text-white font-bold uppercase">
                  WEBHOOK
                </span>
              ) : message.author?.bot ? (
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#5865f2] text-white font-bold uppercase">
                  BOT
                </span>
              ) : null}
              <span className="text-[11px] text-[#949ba4]">{formatTimestamp(message.created_at)}</span>
              {message.pinned && (
                <span className="inline-flex items-center gap-0.5 text-[10px] text-[#f0b232]">
                  <Pin className="w-3 h-3" /> Pinned
                </span>
              )}
            </div>
          )}

          {editing ? (
            <div className="mt-1">
              <input
                autoFocus
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleSaveEdit();
                  if (e.key === 'Escape') setEditing(false);
                }}
                className="w-full rounded bg-[#383a40] px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-[#5865f2]"
              />
              <div className="text-[11px] text-[#949ba4] mt-1">
                escape to{' '}
                <button onClick={() => setEditing(false)} className="text-[#00a8fc] hover:underline cursor-pointer">
                  cancel
                </button>{' '}
                • enter to{' '}
                <button onClick={() => void handleSaveEdit()} className="text-[#00a8fc] hover:underline cursor-pointer">
                  save
                </button>
              </div>
            </div>
          ) : (
            <div className="text-[15px] leading-[1.375rem] text-[#dbdee1] break-words [overflow-wrap:anywhere] min-w-0">
              {renderMarkdown(message.content)}
              {message.edited_at && (
                <span className="ml-1.5 text-[10px] text-[#949ba4] select-none">(edited)</span>
              )}
            </div>
          )}

          {/* Attachments */}
          {message.attachments && message.attachments.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {message.attachments.map((att) => {
                const isImage = att.content_type?.startsWith('image/');
                const mediaHref = resolveMediaUrl(att.url);
                if (isImage) {
                  return (
                    <a
                      key={att.id}
                      href={mediaHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block max-w-full sm:max-w-md rounded-lg overflow-hidden border border-[#1e1f22] bg-[#2b2d31]"
                    >
                      <img src={mediaHref} alt={att.filename} className="max-w-full max-h-80 h-auto object-contain" />
                    </a>
                  );
                }
                return (
                  <a
                    key={att.id}
                    href={mediaHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 px-3.5 py-2.5 rounded-lg bg-[#2b2d31] border border-[#1e1f22] hover:border-[#4e5058] max-w-full sm:max-w-sm min-w-0"
                  >
                    <FileText className="w-7 h-7 text-[#5865f2] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm text-[#00a8fc] hover:underline truncate">{att.filename}</div>
                      <div className="text-xs text-[#949ba4]">{formatFileSize(att.size)}</div>
                    </div>
                  </a>
                );
              })}
            </div>
          )}

          {/* Rich Embeds (Discord v10 compatible) */}
          {message.embeds && message.embeds.length > 0 && (
            <div className="mt-2 space-y-2 max-w-lg">
              {message.embeds.map((emb, idx) => {
                const barColor = emb.color
                  ? '#' + emb.color.toString(16).padStart(6, '0')
                  : 'var(--accent)';
                return (
                  <div
                    key={idx}
                    style={{ borderLeftColor: barColor }}
                    className="rounded-md bg-[#2b2d31] border-l-4 p-3.5 text-sm shadow-sm space-y-2"
                  >
                    <div className="flex gap-3">
                      <div className="flex-1 min-w-0 space-y-1.5">
                        {emb.author?.name && (
                          <div className="flex items-center gap-2 text-xs font-semibold text-white">
                            {safeHttpUrl(emb.author.icon_url) && (
                              <img src={safeHttpUrl(emb.author.icon_url)!} alt="" className="w-5 h-5 rounded-full" />
                            )}
                            {safeHttpUrl(emb.author.url) ? (
                              <a href={safeHttpUrl(emb.author.url)!} target="_blank" rel="noopener noreferrer" className="hover:underline">
                                {emb.author.name}
                              </a>
                            ) : (
                              <span>{emb.author.name}</span>
                            )}
                          </div>
                        )}
                        {emb.title && (
                          <div className="font-bold text-[15px] text-white">
                            {safeHttpUrl(emb.url) ? (
                              <a
                                href={safeHttpUrl(emb.url)!}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[#00a8fc] hover:underline"
                              >
                                {emb.title}
                              </a>
                            ) : (
                              emb.title
                            )}
                          </div>
                        )}
                        {emb.description && (
                          <div className="text-[13px] text-[#dbdee1] leading-relaxed">
                            {renderMarkdown(emb.description)}
                          </div>
                        )}
                        {emb.fields && emb.fields.length > 0 && (
                          <div className="grid grid-cols-12 gap-2 pt-1">
                            {emb.fields.map((f, fi) => (
                              <div key={fi} className={f.inline ? 'col-span-4' : 'col-span-12'}>
                                <div className="text-xs font-bold text-white mb-0.5">{f.name}</div>
                                <div className="text-xs text-[#dbdee1]">{renderMarkdown(f.value)}</div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                      {emb.thumbnail?.url && (
                        <img
                          src={resolveMediaUrl(emb.thumbnail.url)}
                          alt=""
                          className="w-20 h-20 rounded object-cover shrink-0"
                        />
                      )}
                    </div>
                    {emb.image?.url && (
                      <img
                        src={resolveMediaUrl(emb.image.url)}
                        alt=""
                        className="rounded max-h-72 object-contain"
                      />
                    )}
                    {(emb.footer?.text || emb.timestamp) && (
                      <div className="flex items-center gap-2 text-[11px] text-[#949ba4] pt-0.5">
                        {emb.footer?.icon_url && (
                          <img src={resolveMediaUrl(emb.footer.icon_url)} alt="" className="w-4 h-4 rounded-full" />
                        )}
                        <span>
                          {emb.footer?.text}
                          {emb.footer?.text && emb.timestamp ? ' • ' : ''}
                          {emb.timestamp ? formatTimestamp(emb.timestamp) : ''}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Interactive Message Components (Buttons & Select Menus) */}
          {message.components && message.components.length > 0 && (
            <div className="mt-2 space-y-2 max-w-lg">
              {message.components.map((row, rIdx) => (
                <div key={rIdx} className="flex flex-wrap items-center gap-2">
                  {(row.components || []).map((comp, cIdx) => {
                    // Button (type 2)
                    if (comp.type === 2) {
                      const linkHref = comp.style === 5 ? safeHttpUrl(comp.url) : null;
                      if (comp.style === 5 && linkHref) {
                        return (
                          <a
                            key={cIdx}
                            href={linkHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3.5 py-1.5 rounded text-xs font-semibold bg-[#404249] hover:bg-[#4e5058] text-white transition-colors"
                          >
                            {comp.emoji?.name ? `${comp.emoji.name} ` : ''}
                            {comp.label}
                          </a>
                        );
                      }
                      const styleClass =
                        comp.style === 3
                          ? 'bg-[#23a55a] hover:bg-[#1a8245] text-white'
                          : comp.style === 4
                          ? 'bg-[#f23f43] hover:bg-[#da373c] text-white'
                          : comp.style === 2
                          ? 'bg-[#404249] hover:bg-[#4e5058] text-white'
                          : 'bg-[#5865f2] hover:bg-[#4752c4] text-white';
                      return (
                        <button
                          key={cIdx}
                          type="button"
                          disabled={comp.disabled}
                          onClick={() => {
                            if (!message.author_id || !comp.custom_id) return;
                            void api.triggerInteraction({
                              type: 3,
                              application_id: message.author_id,
                              channel_id: message.channel_id,
                              guild_id: message.guild_id,
                              message_id: message.id,
                              data: {
                                component_type: 2,
                                custom_id: comp.custom_id,
                              },
                            });
                          }}
                          className={`px-3.5 py-1.5 rounded text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer ${styleClass}`}
                        >
                          {comp.emoji?.name ? `${comp.emoji.name} ` : ''}
                          {comp.label}
                        </button>
                      );
                    }
                    // String Select Menu (type 3)
                    if (comp.type === 3 && comp.options) {
                      return (
                        <select
                          key={cIdx}
                          disabled={comp.disabled}
                          defaultValue=""
                          onChange={(e) => {
                            if (!message.author_id || !comp.custom_id || !e.target.value) return;
                            void api.triggerInteraction({
                              type: 3,
                              application_id: message.author_id,
                              channel_id: message.channel_id,
                              guild_id: message.guild_id,
                              message_id: message.id,
                              data: {
                                component_type: 3,
                                custom_id: comp.custom_id,
                                values: [e.target.value],
                              },
                            });
                          }}
                          className="w-full max-w-xs rounded bg-[#1e1f22] border border-[#3f4147] px-3 py-1.5 text-xs text-white outline-none"
                        >
                          <option value="" disabled>
                            {comp.placeholder || 'Select an option...'}
                          </option>
                          {comp.options.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      );
                    }
                    return null;
                  })}
                </div>
              ))}
            </div>
          )}

          {/* Reactions */}
          {message.reactions && message.reactions.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {message.reactions.map((rx) => (
                <button
                  key={rx.emoji}
                  onClick={() => void handleToggleReaction(rx.emoji, rx.me)}
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                    rx.me
                      ? 'bg-[#5865f2]/20 border-[#5865f2] text-[#dee0fc]'
                      : 'bg-[#2b2d31] border-transparent hover:border-[#4e5058] text-[#b5bac1]'
                  }`}
                >
                  <span>{rx.emoji}</span>
                  <span>{rx.count}</span>
                </button>
              ))}
            </div>
          )}

          {/* Thread Pill */}
          {!isThread && message.thread_id && (
            <button
              onClick={() => void handleStartThread()}
              className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-[#00a8fc] hover:underline cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>View Thread</span>
            </button>
          )}
        </div>
      </div>

      {/* Hover Action Bar */}
      <div className="hidden group-hover:flex items-center gap-0.5 absolute -top-3 right-4 bg-[#313338] border border-[#1e1f22] rounded-md shadow-md p-0.5 z-20">
        <div className="relative">
          <button
            onClick={() => setShowEmoji((v) => !v)}
            title="Add Reaction"
            className="p-1.5 rounded hover:bg-[#404249] text-[#b5bac1] hover:text-white cursor-pointer"
          >
            <SmilePlus className="w-4 h-4" />
          </button>
          {showEmoji && (
            <div className="absolute right-0 top-9">
              <EmojiPicker
                onSelect={(emoji) => void handleToggleReaction(emoji, false)}
                onClose={() => setShowEmoji(false)}
              />
            </div>
          )}
        </div>

        <button
          onClick={() => setReplyingTo(message)}
          title="Reply"
          className="p-1.5 rounded hover:bg-[#404249] text-[#b5bac1] hover:text-white cursor-pointer"
        >
          <Reply className="w-4 h-4" />
        </button>

        {!isThread && message.guild_id && (
          <button
            onClick={() => void handleStartThread()}
            title="Create Thread"
            className="p-1.5 rounded hover:bg-[#404249] text-[#b5bac1] hover:text-white cursor-pointer"
          >
            <MessageSquare className="w-4 h-4" />
          </button>
        )}

        <button
          onClick={() =>
            void (message.pinned
              ? api.unpinMessage(message.channel_id, message.id)
              : api.pinMessage(message.channel_id, message.id))
          }
          title={message.pinned ? 'Unpin Message' : 'Pin Message'}
          className="p-1.5 rounded hover:bg-[#404249] text-[#b5bac1] hover:text-white cursor-pointer"
        >
          <Pin className="w-4 h-4" />
        </button>

        {isAuthor && (
          <button
            onClick={() => {
              setEditValue(message.content);
              setEditing(true);
            }}
            title="Edit"
            className="p-1.5 rounded hover:bg-[#404249] text-[#b5bac1] hover:text-white cursor-pointer"
          >
            <Pencil className="w-4 h-4" />
          </button>
        )}

        <button
          onClick={() => void api.deleteMessage(message.channel_id, message.id).catch(() => {})}
          title="Delete"
          className="p-1.5 rounded hover:bg-[#f23f43] text-[#b5bac1] hover:text-white cursor-pointer"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
