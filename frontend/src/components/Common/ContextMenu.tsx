import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { useUIStore } from '../../stores/uiStore';

export function ContextMenu() {
  const { contextMenu, closeContextMenu } = useUIStore();
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!contextMenu) return;
    const el = menuRef.current;
    const width = el?.offsetWidth || 210;
    const height = el?.offsetHeight || 260;
    const pad = 8;
    const left = Math.min(contextMenu.x, Math.max(pad, window.innerWidth - width - pad));
    const top = Math.min(contextMenu.y, Math.max(pad, window.innerHeight - height - pad));
    setPos({ left, top });
  }, [contextMenu]);

  useEffect(() => {
    if (!contextMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        closeContextMenu();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeContextMenu();
    };
    const onScroll = () => closeContextMenu();

    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [contextMenu, closeContextMenu]);

  if (!contextMenu) return null;

  return (
    <div
      ref={menuRef}
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-[100] min-w-[200px] max-w-[260px] rounded-md bg-[#111214] border border-[#1e1f22] shadow-2xl p-1.5 select-none animate-in fade-in duration-75"
    >
      {contextMenu.quickReactions && (
        <>
          <div className="flex items-center justify-between gap-1 px-1 py-1">
            {contextMenu.quickReactions.emojis.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  const fn = contextMenu.quickReactions?.onSelect;
                  closeContextMenu();
                  if (fn) void fn(emoji);
                }}
                className="w-8 h-8 rounded bg-[#2b2d31] hover:bg-[#404249] flex items-center justify-center text-base transition-colors cursor-pointer"
              >
                {emoji}
              </button>
            ))}
          </div>
          <div className="my-1 border-t border-[#2b2d31]" />
        </>
      )}

      {contextMenu.items.map((item) => {
        if (item.divider) {
          return <div key={item.id} className="my-1 border-t border-[#2b2d31]" />;
        }
        return (
          <button
            key={item.id}
            type="button"
            disabled={item.disabled}
            onClick={() => {
              closeContextMenu();
              if (item.onClick) void item.onClick();
            }}
            className={`w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded text-[13px] font-medium text-left transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              item.danger
                ? 'text-[#f23f43] hover:bg-[#da373c] hover:text-white'
                : 'text-[#dbdee1] hover:bg-[#5865f2] hover:text-white'
            }`}
          >
            <span className="truncate flex items-center gap-2">
              {item.checked !== undefined && (
                <span className="w-3.5 h-3.5 inline-flex items-center justify-center">
                  {item.checked && <Check className="w-3.5 h-3.5" />}
                </span>
              )}
              {item.label}
            </span>
            {item.icon && <span className="shrink-0 opacity-85">{item.icon}</span>}
          </button>
        );
      })}
    </div>
  );
}
