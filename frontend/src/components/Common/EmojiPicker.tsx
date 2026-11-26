const QUICK_EMOJIS = [
  '👍', '❤️', '😂', '🔥', '🎉', '😮', '😢', '😡',
  '👀', '🚀', '💯', '🙏', '✅', '❌', '🤔', '👏',
  '✨', '💀', '🤯', '🥳', '😎', '🫡', '🤝', '⚡',
];

interface EmojiPickerProps {
  onSelect: (emoji: string) => void;
  onClose?: () => void;
}

export function EmojiPicker({ onSelect, onClose }: EmojiPickerProps) {
  return (
    <div className="bg-[#2b2d31] border border-[#1e1f22] rounded-lg shadow-xl p-2 w-60 z-50">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-[#949ba4] px-1 mb-1.5">
        Reactions
      </div>
      <div className="grid grid-cols-6 gap-1">
        {QUICK_EMOJIS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            onClick={() => {
              onSelect(emoji);
              onClose?.();
            }}
            className="w-8 h-8 flex items-center justify-center text-lg rounded hover:bg-[#404249] transition-colors cursor-pointer"
          >
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
}
