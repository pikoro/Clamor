import { MessageSquare, X } from 'lucide-react';
import { useChatStore } from '../../stores/chatStore';
import { useUIStore } from '../../stores/uiStore';
import { MessageInput } from './MessageInput';
import { MessageItem } from './MessageItem';

export function ThreadPanel() {
  const { activeThread, openThread, messagesByChannel } = useChatStore();
  const { setRightDrawer } = useUIStore();

  if (!activeThread) return null;
  const messages = messagesByChannel[activeThread.id] || [];

  return (
    <aside className="w-[88vw] sm:w-96 shrink-0 bg-[#313338] border-l border-[#1e1f22] flex flex-col">
      <div className="h-12 px-4 flex items-center justify-between border-b border-[#1e1f22]">
        <div className="flex items-center gap-2 min-w-0">
          <MessageSquare className="w-4 h-4 text-[#949ba4] shrink-0" />
          <span className="font-semibold text-sm text-white truncate">{activeThread.name}</span>
        </div>
        <button
          onClick={() => {
            void openThread(null);
            setRightDrawer('members');
          }}
          className="p-1 rounded hover:bg-[#3f4147] text-[#b5bac1] hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto py-3">
        {messages.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-[#949ba4]">
            No replies in this thread yet. Start the conversation below!
          </div>
        ) : (
          messages.map((m) => <MessageItem key={m.id} message={m} isThread />)
        )}
      </div>

      <MessageInput channelId={activeThread.id} placeholder={`Reply in ${activeThread.name}`} />
    </aside>
  );
}
