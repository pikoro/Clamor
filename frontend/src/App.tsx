import { useEffect } from 'react';
import { Menu } from 'lucide-react';
import { AdminDashboardModal } from './components/Admin/AdminDashboardModal';
import { AuthScreen } from './components/Auth/AuthScreen';
import { ChatArea } from './components/Chat/ChatArea';
import { PinnedPanel } from './components/Chat/PinnedPanel';
import { SearchPanel } from './components/Chat/SearchPanel';
import { ThreadPanel } from './components/Chat/ThreadPanel';
import { ContextMenu } from './components/Common/ContextMenu';
import { FriendsView } from './components/Friends/FriendsView';
import { ChannelSidebar } from './components/Layout/ChannelSidebar';
import { DMSidebar } from './components/Layout/DMSidebar';
import { GuildRail } from './components/Layout/GuildRail';
import { MemberSidebar } from './components/Layout/MemberSidebar';
import { CreateChannelModal } from './components/Modals/CreateChannelModal';
import { CreateGuildModal } from './components/Modals/CreateGuildModal';
import { EditChannelModal } from './components/Modals/EditChannelModal';
import { GuildSettingsModal } from './components/Modals/GuildSettingsModal';
import { InviteModal } from './components/Modals/InviteModal';
import { QuickSwitcherModal } from './components/Modals/QuickSwitcherModal';
import { UserSettingsModal } from './components/Modals/UserSettingsModal';
import { VoiceStage } from './components/Voice/VoiceStage';
import { gateway } from './lib/ws';
import { useAuthStore } from './stores/authStore';
import { useChatStore } from './stores/chatStore';
import { useUIStore } from './stores/uiStore';
import { useVoiceStore } from './stores/voiceStore';
import { ChannelType } from './types';

export default function App() {
  const { user, loading, bootstrap } = useAuthStore();
  const {
    activeGuildId,
    activeChannelId,
    channelsByGuild,
    dms,
    loadInitialData,
    handleGatewayEvent,
  } = useChatStore();
  const { hydrateVoiceStates, handleVoiceStateEvent } = useVoiceStore();
  const { modal, rightDrawer, mobileNavOpen, openModal, closeModal, setMobileNavOpen, setRightDrawer } =
    useUIStore();

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    if (!user) return;
    void loadInitialData();

    const unsub = gateway.onDispatch((event, data) => {
      if (event === 'READY') {
        if (Array.isArray(data?.voice_states)) {
          hydrateVoiceStates(data.voice_states);
        }
        return;
      }
      if (event === 'VOICE_STATE_UPDATE') {
        handleVoiceStateEvent(data);
        return;
      }
      handleGatewayEvent(event, data, user.id);
    });

    return () => unsub();
  }, [user, loadInitialData, handleGatewayEvent, hydrateVoiceStates, handleVoiceStateEvent]);

  // Global keyboard shortcuts (Ctrl+K Quick Switcher, Escape to close modal)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openModal('quick_switcher');
      } else if (e.key === 'Escape' && modal) {
        closeModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modal, openModal, closeModal]);

  if (loading) {
    return (
      <div className="h-full w-full flex items-center justify-center bg-[#1e1f22] text-[#949ba4]">
        <div className="flex flex-col items-center gap-3">
          <img
            src="/clamor-icon.png"
            alt="Clamor"
            className="w-14 h-14 rounded-2xl animate-pulse shadow-lg"
          />
          <span className="text-sm font-medium">Connecting to Clamor...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  const activeChannel = activeGuildId
    ? (channelsByGuild[activeGuildId] || []).find((c) => c.id === activeChannelId) || null
    : dms.find((d) => d.id === activeChannelId) || null;

  const showRightDrawer = Boolean(
    activeChannel &&
      activeChannel.type !== ChannelType.VOICE &&
      ((rightDrawer === 'members' && activeGuildId) ||
        (rightDrawer === 'search' && activeGuildId) ||
        rightDrawer === 'pins' ||
        rightDrawer === 'thread')
  );

  return (
    <div className="h-[100dvh] w-full max-w-full flex overflow-hidden bg-[#313338] relative">
      {/* Mobile Left Navigation Backdrop */}
      {mobileNavOpen && (
        <div
          onClick={() => setMobileNavOpen(false)}
          className="fixed inset-0 z-30 bg-black/60 md:hidden"
        />
      )}

      {/* Left Navigation: static on md+, slide-out drawer on mobile */}
      <div
        className={`fixed inset-y-0 left-0 z-40 flex h-full w-[85vw] max-w-[312px] transition-transform duration-200 ease-out md:static md:w-auto md:max-w-none md:translate-x-0 md:z-auto ${
          mobileNavOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'
        }`}
      >
        <GuildRail />
        {activeGuildId ? <ChannelSidebar /> : <DMSidebar />}
      </div>

      {/* Main Stage (always 100% width on mobile) */}
      <main className="flex-1 flex min-w-0 w-full max-w-full overflow-hidden relative">
        {!activeChannel ? (
          activeGuildId ? (
            <div className="flex-1 flex flex-col bg-[#313338] min-w-0">
              <header className="h-12 px-3 flex items-center gap-2 border-b border-[#1e1f22] md:hidden">
                <button
                  onClick={() => setMobileNavOpen(true)}
                  aria-label="Open navigation"
                  className="p-1.5 rounded hover:bg-[#3f4147] text-[#b5bac1] hover:text-white cursor-pointer"
                >
                  <Menu className="w-5 h-5" />
                </button>
                <span className="font-semibold text-sm text-white">Channels</span>
              </header>
              <div className="flex-1 flex items-center justify-center text-[#949ba4] text-sm p-4 text-center">
                Select a channel to start chatting.
              </div>
            </div>
          ) : (
            <FriendsView />
          )
        ) : activeChannel.type === ChannelType.VOICE ? (
          <VoiceStage channel={activeChannel} />
        ) : (
          <ChatArea channel={activeChannel} />
        )}

        {/* Right Drawer: inline on lg+, slide-over overlay on mobile & tablets */}
        {showRightDrawer && (
          <>
            <div
              onClick={() => setRightDrawer(null)}
              className="fixed inset-0 z-30 bg-black/50 lg:hidden"
            />
            <div className="fixed inset-y-0 right-0 z-40 flex h-full max-w-[88vw] shadow-2xl lg:static lg:z-auto lg:shadow-none">
              {rightDrawer === 'members' && activeGuildId && <MemberSidebar />}
              {rightDrawer === 'search' && activeGuildId && <SearchPanel />}
              {rightDrawer === 'pins' && <PinnedPanel />}
              {rightDrawer === 'thread' && <ThreadPanel />}
            </div>
          </>
        )}
      </main>

      {/* Modals */}
      {modal === 'create_guild' && <CreateGuildModal />}
      {modal === 'create_channel' && <CreateChannelModal />}
      {modal === 'edit_channel' && <EditChannelModal />}
      {modal === 'invite' && <InviteModal />}
      {modal === 'guild_settings' && <GuildSettingsModal />}
      {modal === 'user_settings' && <UserSettingsModal />}
      {modal === 'quick_switcher' && <QuickSwitcherModal />}
      {modal === 'admin_dashboard' && <AdminDashboardModal />}

      {/* Global Right-Click Context Menu */}
      <ContextMenu />
    </div>
  );
}
