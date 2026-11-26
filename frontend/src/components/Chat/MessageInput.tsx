import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, PlusCircle, Send, Smile, Sparkles, Terminal, X } from 'lucide-react';
import { api } from '../../lib/api';
import { resolveMediaUrl } from '../../lib/server';
import { useAuthStore } from '../../stores/authStore';
import { useChatStore } from '../../stores/chatStore';
import { useUIStore } from '../../stores/uiStore';
import type { ApplicationCommand, Attachment } from '../../types';
import { EmojiPicker } from '../Common/EmojiPicker';

interface MessageInputProps {
  channelId: string;
  guildId?: string;
  placeholder: string;
}

interface PaletteCommand {
  id: string;
  name: string;
  description: string;
  usageArgs?: string;
  requiresArg?: boolean;
  sourceLabel: string;
  isBuiltIn: boolean;
  botCommand?: ApplicationCommand;
}

const BUILTIN_COMMANDS: Omit<PaletteCommand, 'id' | 'sourceLabel' | 'isBuiltIn'>[] = [
  { name: 'shrug', description: 'Append ¯\\_(ツ)_/¯ to your message', usageArgs: '[message]' },
  { name: 'tableflip', description: 'Append (╯°□°)╯︵ ┻━┻ to your message', usageArgs: '[message]' },
  { name: 'unflip', description: 'Append ┬─┬ノ( º _ ºノ) to your message', usageArgs: '[message]' },
  { name: 'me', description: 'Display text with emphasis as an action', usageArgs: '<action>', requiresArg: true },
  { name: 'spoiler', description: 'Marks your message as a spoiler', usageArgs: '<message>', requiresArg: true },
  { name: 'nick', description: 'Change your nickname on this server', usageArgs: '<nickname>', requiresArg: true },
  { name: 'invite', description: 'Open the invite modal for this server' },
  { name: 'search', description: 'Open server message search' },
];

export function MessageInput({ channelId, guildId, placeholder }: MessageInputProps) {
  const { user } = useAuthStore();
  const { replyingTo, setReplyingTo } = useChatStore();
  const { openModal, setRightDrawer } = useUIStore();

  const [content, setContent] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [botCommands, setBotCommands] = useState<ApplicationCommand[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [dismissedPopup, setDismissedPopup] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lastTypingRef = useRef<number>(0);

  useEffect(() => {
    if (!guildId) {
      setBotCommands([]);
      return;
    }
    api.listGuildCommands(guildId).then(setBotCommands).catch(() => setBotCommands([]));
  }, [guildId]);

  // Combine built-in commands + guild bot slash commands
  const allCommands = useMemo<PaletteCommand[]>(() => {
    const builtins: PaletteCommand[] = BUILTIN_COMMANDS.filter((c) => {
      if (!guildId && (c.name === 'nick' || c.name === 'invite' || c.name === 'search')) {
        return false;
      }
      return true;
    }).map((c) => ({
      ...c,
      id: `builtin-${c.name}`,
      sourceLabel: 'Built-in',
      isBuiltIn: true,
    }));

    const bots: PaletteCommand[] = botCommands.map((cmd) => ({
      id: cmd.id,
      name: cmd.name,
      description: cmd.description || 'Bot slash command',
      usageArgs: cmd.options?.length ? cmd.options.map((o) => `<${o.name}>`).join(' ') : undefined,
      requiresArg: Boolean(cmd.options?.some((o) => o.required)),
      sourceLabel: cmd.bot_name || 'Bot',
      isBuiltIn: false,
      botCommand: cmd,
    }));

    return [...bots, ...builtins];
  }, [botCommands, guildId]);

  const isTypingSlashCommand = content.startsWith('/') && !content.includes('\n');
  const firstSpaceIdx = content.indexOf(' ');
  const typedCommandToken = isTypingSlashCommand
    ? (firstSpaceIdx === -1 ? content.slice(1) : content.slice(1, firstSpaceIdx)).toLowerCase()
    : '';

  const matchingCommands = useMemo(() => {
    if (!isTypingSlashCommand || dismissedPopup) return [];
    // Once the user has typed a space after an exact command name, hide the picker so they can type args cleanly
    if (firstSpaceIdx !== -1) {
      const exact = allCommands.some((c) => c.name.toLowerCase() === typedCommandToken);
      if (exact) return [];
    }
    if (!typedCommandToken) return allCommands;

    const prefixMatches = allCommands.filter((c) => c.name.toLowerCase().startsWith(typedCommandToken));
    const substringMatches = allCommands.filter(
      (c) =>
        !c.name.toLowerCase().startsWith(typedCommandToken) &&
        (c.name.toLowerCase().includes(typedCommandToken) ||
          c.description.toLowerCase().includes(typedCommandToken))
    );
    return [...prefixMatches, ...substringMatches];
  }, [isTypingSlashCommand, dismissedPopup, firstSpaceIdx, typedCommandToken, allCommands]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [typedCommandToken, matchingCommands.length]);

  const handleTyping = () => {
    const now = Date.now();
    if (now - lastTypingRef.current > 3500) {
      lastTypingRef.current = now;
      api.sendTyping(channelId).catch(() => {});
    }
  };

  const handleFileChange = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        const uploaded = await api.uploadFile(file);
        setAttachments((prev) => [...prev, uploaded]);
      }
    } catch (e: any) {
      alert(e.message || 'Upload failed');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const runBuiltInCommand = async (name: string, rawArgs: string): Promise<boolean> => {
    const args = rawArgs.trim();
    switch (name) {
      case 'shrug': {
        const text = args ? `${args} ¯\\_(ツ)_/¯` : '¯\\_(ツ)_/¯';
        await api.sendMessage(channelId, { content: text });
        return true;
      }
      case 'tableflip': {
        const text = args ? `${args} (╯°□°)╯︵ ┻━┻` : '(╯°□°)╯︵ ┻━┻';
        await api.sendMessage(channelId, { content: text });
        return true;
      }
      case 'unflip': {
        const text = args ? `${args} ┬─┬ノ( º _ ºノ)` : '┬─┬ノ( º _ ºノ)';
        await api.sendMessage(channelId, { content: text });
        return true;
      }
      case 'me': {
        if (!args) return false;
        await api.sendMessage(channelId, { content: `*${args}*` });
        return true;
      }
      case 'spoiler': {
        if (!args) return false;
        await api.sendMessage(channelId, { content: `||${args}||` });
        return true;
      }
      case 'nick': {
        if (!guildId || !user) return false;
        await api.updateMember(guildId, user.id, args);
        return true;
      }
      case 'invite': {
        if (!guildId) return false;
        openModal('invite', { guildId });
        return true;
      }
      case 'search': {
        if (!guildId) return false;
        setRightDrawer('search');
        return true;
      }
      default:
        return false;
    }
  };

  const executeBotCommand = async (cmd: ApplicationCommand, rawArgs: string) => {
    const options: { name: string; type: number; value: string }[] = [];
    const trimmedArgs = rawArgs.trim();
    if (trimmedArgs && cmd.options && cmd.options.length > 0) {
      options.push({
        name: cmd.options[0].name,
        type: cmd.options[0].type || 3,
        value: trimmedArgs,
      });
    }
    await api.triggerInteraction({
      type: 2,
      application_id: cmd.application_id,
      channel_id: channelId,
      guild_id: guildId ?? null,
      data: {
        id: cmd.id,
        name: cmd.name,
        type: cmd.type || 1,
        options,
      },
    });
  };

  const selectPaletteCommand = (cmd: PaletteCommand) => {
    if (cmd.requiresArg || cmd.usageArgs) {
      setContent(`/${cmd.name} `);
      setDismissedPopup(false);
      textareaRef.current?.focus();
    } else {
      setContent('');
      if (cmd.isBuiltIn) {
        void runBuiltInCommand(cmd.name, '').catch((e: any) => alert(e.message || 'Command failed'));
      } else if (cmd.botCommand) {
        void executeBotCommand(cmd.botCommand, '').catch((e: any) => alert(e.message || 'Command failed'));
      }
    }
  };

  const handleSend = async () => {
    const trimmed = content.trim();
    if (!trimmed && attachments.length === 0) return;

    // Intercept registered built-in or bot /slash commands
    if (trimmed.startsWith('/')) {
      const spaceIdx = trimmed.indexOf(' ');
      const cmdName = (spaceIdx === -1 ? trimmed.slice(1) : trimmed.slice(1, spaceIdx)).toLowerCase();
      const rawArgs = spaceIdx === -1 ? '' : trimmed.slice(spaceIdx + 1);
      const matched = allCommands.find((c) => c.name.toLowerCase() === cmdName);
      if (matched) {
        setContent('');
        try {
          if (matched.isBuiltIn) {
            await runBuiltInCommand(matched.name, rawArgs);
          } else if (matched.botCommand) {
            await executeBotCommand(matched.botCommand, rawArgs);
          }
        } catch (e: any) {
          alert(e.message || 'Command failed');
        }
        return;
      }
    }

    const toSend = trimmed;
    const attToSend = attachments;
    const replyId = replyingTo?.channel_id === channelId ? replyingTo.id : null;

    setContent('');
    setAttachments([]);
    if (replyId) setReplyingTo(null);

    try {
      await api.sendMessage(channelId, {
        content: toSend,
        reply_to_id: replyId,
        attachments: attToSend,
      });
    } catch (e: any) {
      alert(e.message || 'Failed to send message');
      setContent(toSend);
      setAttachments(attToSend);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (matchingCommands.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIdx((i) => (i + 1) % matchingCommands.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIdx((i) => (i - 1 + matchingCommands.length) % matchingCommands.length);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setDismissedPopup(true);
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        const chosen = matchingCommands[selectedIdx] || matchingCommands[0];
        if (chosen) {
          setContent(`/${chosen.name} `);
        }
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const chosen = matchingCommands[selectedIdx] || matchingCommands[0];
        if (chosen) {
          // If user already typed exact command with no required args, execute directly; otherwise select/fill
          if (chosen.name.toLowerCase() === typedCommandToken && !chosen.requiresArg) {
            void handleSend();
          } else {
            selectPaletteCommand(chosen);
          }
        }
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  return (
    <div className="px-4 pb-4 pt-1 shrink-0 relative">
      {/* Slash Command Autocomplete Popup */}
      {matchingCommands.length > 0 && (
        <div className="absolute bottom-full left-4 right-4 mb-1.5 rounded-lg bg-[#2b2d31] border border-[#1e1f22] shadow-2xl p-1.5 z-30 max-h-72 overflow-y-auto thin-scrollbar">
          <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#949ba4] flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Terminal className="w-3 h-3" />
              Slash Commands
            </span>
            <span className="text-[10px] font-normal normal-case opacity-75">
              ↑↓ navigate • Tab / Enter select • Esc dismiss
            </span>
          </div>
          {matchingCommands.map((cmd, idx) => {
            const active = idx === selectedIdx;
            return (
              <button
                key={cmd.id}
                type="button"
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={() => selectPaletteCommand(cmd)}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded text-left transition-colors cursor-pointer ${
                  active ? 'bg-[#404249] text-white' : 'hover:bg-[#35373c] text-[#dbdee1]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white flex items-center gap-1.5">
                    <span>/{cmd.name}</span>
                    {cmd.usageArgs && (
                      <span className="text-xs font-normal text-[#949ba4]">{cmd.usageArgs}</span>
                    )}
                  </div>
                  <div className="text-xs text-[#949ba4] truncate">{cmd.description}</div>
                </div>
                <span className="text-[11px] px-2 py-0.5 rounded bg-[#1e1f22] text-[#b5bac1] shrink-0 flex items-center gap-1">
                  {cmd.isBuiltIn && <Sparkles className="w-3 h-3 text-[#5865f2]" />}
                  {cmd.sourceLabel}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Reply Banner */}
      {replyingTo && replyingTo.channel_id === channelId && (
        <div className="flex items-center justify-between px-3 py-1.5 rounded-t-lg bg-[#2b2d31] border-b border-[#1e1f22] text-xs text-[#b5bac1]">
          <span>
            Replying to{' '}
            <strong className="text-white">
              {replyingTo.author?.display_name || replyingTo.author?.username}
            </strong>
          </span>
          <button
            onClick={() => setReplyingTo(null)}
            className="text-[#949ba4] hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Pending Attachments */}
      {attachments.length > 0 && (
        <div className="flex flex-wrap gap-2 p-3 bg-[#2b2d31] border-b border-[#1e1f22] rounded-t-lg">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="relative flex items-center gap-2 px-2.5 py-2 rounded-md bg-[#1e1f22] text-xs text-[#dbdee1]"
            >
              {att.content_type.startsWith('image/') ? (
                <img src={resolveMediaUrl(att.url)} alt={att.filename} className="w-10 h-10 rounded object-cover" />
              ) : (
                <FileText className="w-5 h-5 text-[#5865f2]" />
              )}
              <span className="max-w-[140px] truncate">{att.filename}</span>
              <button
                onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                className="p-0.5 rounded hover:bg-[#35373c] text-[#949ba4] hover:text-[#f23f43] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Input Box */}
      <div
        className={`relative flex items-end gap-2 bg-[#383a40] px-3 py-2.5 ${
          (replyingTo && replyingTo.channel_id === channelId) || attachments.length > 0
            ? 'rounded-b-lg'
            : 'rounded-lg'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => void handleFileChange(e.target.files)}
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          title="Upload a file"
          className="p-1 text-[#b5bac1] hover:text-white transition-colors cursor-pointer shrink-0"
        >
          <PlusCircle className={`w-5 h-5 ${uploading ? 'animate-pulse text-[#5865f2]' : ''}`} />
        </button>

        <textarea
          ref={textareaRef}
          rows={1}
          value={content}
          onChange={(e) => {
            setContent(e.target.value);
            setDismissedPopup(false);
            handleTyping();
          }}
          onKeyDown={handleKeyDown}
          onPaste={(e) => {
            if (e.clipboardData.files.length > 0) {
              void handleFileChange(e.clipboardData.files);
            }
          }}
          placeholder={`${placeholder} (type / for commands)`}
          className="flex-1 bg-transparent text-sm text-[#dbdee1] placeholder-[#80848e] outline-none resize-none max-h-40 py-0.5"
        />

        <div className="relative flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setShowEmoji((v) => !v)}
            className="p-1 text-[#b5bac1] hover:text-white transition-colors cursor-pointer"
          >
            <Smile className="w-5 h-5" />
          </button>
          {showEmoji && (
            <div className="absolute bottom-10 right-0">
              <EmojiPicker
                onSelect={(emoji) => setContent((c) => c + emoji)}
                onClose={() => setShowEmoji(false)}
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleSend()}
            disabled={!content.trim() && attachments.length === 0}
            className="p-1.5 rounded bg-[#5865f2] hover:bg-[#4752c4] disabled:opacity-40 text-white transition-colors cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
